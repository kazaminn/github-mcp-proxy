import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { McpAgent } from 'agents/mcp';
import { Octokit } from 'octokit';
import * as z from 'zod';
import type { McpConfig, PermissionLevel } from './config';
import { loadConfig, resolveRepoConfig } from './config';
import { GitHubHandler } from './github-handler';
import {
	appendCommitTrailers,
	buildCommitTrailers,
	buildFooter,
	getCommitAuthor,
	resolveIdentity,
	type ClientInfo,
	type TemplateVars,
} from './identity';
import { checkFileAccess, getBranchLevel, getRepoLevel, hasPermission } from './permissions';
import { validateBranchForPush, validateCommitMessage, validateFilePath, validateIssueTitle, validateNewBranchName } from './validators';
import { ensureLabel } from './label';
import { VARIABLES } from './variables';

// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type Props = {
	login: string;
	name: string;
	email: string;
	accessToken: string;
};

function deny(msg: string) {
	return { content: [{ text: `❌ ${msg}`, type: 'text' as const }] };
}

function ok(data: unknown) {
	return { content: [{ text: JSON.stringify(data, null, 2), type: 'text' as const }] };
}

function errorResponse(err: unknown, op: string) {
	const msg = err instanceof Error ? err.message : String(err);
	return deny(`${op} failed: ${msg}`);
}

function requireRepoLevel(owner: string, repo: string, login: string, config: McpConfig, required: PermissionLevel): string | undefined {
	const actual = getRepoLevel(owner, repo, login, config);
	if (!hasPermission(actual, required)) {
		return `Permission denied: ${owner}/${repo} is "${actual}", operation requires "${required}".`;
	}
	return undefined;
}

export class MyMCP extends McpAgent<Env, Record<string, never>, Props> {
	server = new McpServer({
		name: 'GitHub MCP Server',
		version: '1.0.0',
	});

	private getClientInfo(): ClientInfo {
		try {
			const inner = (this.server as unknown as { server?: { getClientVersion?: () => unknown } }).server;
			const info = inner?.getClientVersion?.();
			if (info && typeof info === 'object') {
				const obj = info as { name?: unknown; version?: unknown };
				const agent = typeof obj.name === 'string' ? obj.name : VARIABLES.fallbackClientInfo.agent;
				const version = typeof obj.version === 'string' ? obj.version : VARIABLES.fallbackClientInfo.version;
				return { agent, version };
			}
		} catch {
			/* ignore */
		}
		return { ...VARIABLES.fallbackClientInfo };
	}

	async init() {
		const octokit = new Octokit({ auth: this.props!.accessToken });
		const login = this.props!.login;
		let email = this.props!.email ?? '';
		if (!email) {
			try {
				const { data } = await octokit.rest.users.getAuthenticated();
				email = data.email ?? `${data.id}+${data.login}@users.noreply.github.com`;
			} catch {
				email = `${login}@users.noreply.github.com`;
			}
		}
		const config = loadConfig();

		const getVars = (modelHint?: string): TemplateVars => {
			const client = this.getClientInfo();
			return {
				agent: client.agent,
				version: client.version,
				user: login,
				email,
				model: modelHint,
			};
		};

		const disabledTools = new Set<string>(config.disabledTools ?? []);
		const tool = <S extends z.ZodRawShape>(
			name: string,
			description: string,
			schema: S,
			handler: (args: z.infer<z.ZodObject<S>>) => unknown,
		): void => {
			if (disabledTools.has(name)) {
				console.log(`[tool] skipped (disabled in config): ${name}`);
				return;
			}
			// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call -- wrapping SDK overloads
			(this.server.tool as any)(name, description, schema, handler);
		};

		// ─── User ───────────────────────────────────────────

		tool('ghmcp_get_me', 'Get authenticated user info', {}, async () => {
			try {
				const { data } = await octokit.rest.users.getAuthenticated();
				return ok({ login: data.login, name: data.name, email: data.email, bio: data.bio });
			} catch (err) {
				return errorResponse(err, 'get_me');
			}
		});

		// ─── Repositories (read) ─────────────────────────────

		tool(
			'ghmcp_list_repos',
			'List repositories for the authenticated user',
			{
				sort: z.enum(['created', 'updated', 'pushed', 'full_name']).default('updated'),
				per_page: z.number().min(1).max(100).default(30),
			},
			async ({ sort, per_page }) => {
				try {
					const { data } = await octokit.rest.repos.listForAuthenticatedUser({ sort, per_page });
					return ok(
						data.map((r) => ({
							full_name: r.full_name,
							description: r.description,
							private: r.private,
							language: r.language,
							updated_at: r.updated_at,
						})),
					);
				} catch (err) {
					return errorResponse(err, 'list_repos');
				}
			},
		);

		tool(
			'ghmcp_get_file_content',
			'Get file content from a repository',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				path: z.string().trim(),
				ref: z.string().trim().optional(),
			},
			async ({ owner, repo, path, ref }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.repos.getContent({ owner, repo, path, ref });
					if (Array.isArray(data)) {
						return ok(data.map((i) => ({ name: i.name, type: i.type, path: i.path, sha: i.sha })));
					}
					if (data.type === 'file' && 'content' in data) {
						const content = Buffer.from(data.content, 'base64').toString('utf-8');
						return ok({ path: data.path, size: data.size, sha: data.sha,content });
					}
					return ok(data);
				} catch (e) {
					return errorResponse(e, 'get_file_content');
				}
			},
		);

		tool(
			'ghmcp_search_code',
			'Search code across GitHub repositories',
			{ q: z.string().trim(), per_page: z.number().min(1).max(100).default(10) },
			async ({ q, per_page }) => {
				try {
					const { data } = await octokit.rest.search.code({ q, per_page });
					return ok(
						data.items.map((i) => ({
							repository: i.repository.full_name,
							path: i.path,
							url: i.html_url,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'search_code');
				}
			},
		);

		// ─── Issues ──────────────────────────────────────────

		tool(
			'ghmcp_list_issues',
			'List issues in a repository',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				state: z.enum(['open', 'closed', 'all']).default('open'),
				labels: z.string().trim().optional(),
				per_page: z.number().min(1).max(100).default(30),
			},
			async ({ owner, repo, state, labels, per_page }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.issues.listForRepo({ owner, repo, state, labels, per_page });
					const issues = data.filter((i) => !i.pull_request);
					return ok(
						issues.map((i) => ({
							number: i.number,
							title: i.title,
							state: i.state,
							labels: i.labels.map((l) => (typeof l === 'string' ? l : l.name)),
							created_at: i.created_at,
							updated_at: i.updated_at,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'list_issues');
				}
			},
		);

		tool(
			'ghmcp_get_issue',
			'Get issue details',
			{ owner: z.string().trim(), repo: z.string().trim(), issue_number: z.number() },
			async ({ owner, repo, issue_number }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.issues.get({ owner, repo, issue_number });
					return ok({
						number: data.number,
						title: data.title,
						body: data.body,
						state: data.state,
						labels: data.labels.map((l) => (typeof l === 'string' ? l : l.name)),
						assignees: data.assignees?.map((a) => a.login),
						created_at: data.created_at,
						updated_at: data.updated_at,
					});
				} catch (e) {
					return errorResponse(e, 'get_issue');
				}
			},
		);

		tool(
			'ghmcp_create_issue',
			"Create a new issue (footer and label auto-applied per config). Pass modelHint with your model id (e.g. 'claude-opus-4-7') for audit trail.",
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				title: z.string().trim().min(1).max(VARIABLES.maxTitleLength),
				body: z.string().trim().optional(),
				labels: z.array(z.string().trim()).optional(),
				modelHint: z.string().trim().optional(),
			},
			async ({ owner, repo, title, body, labels, modelHint }) => {
				const permErr = requireRepoLevel(owner, repo, login, config, 'issues');
				if (permErr) return deny(permErr);

				const repoConfig = resolveRepoConfig(config, owner, repo);

				const titleCheck = validateIssueTitle(title, repoConfig.commitTypes);
				if (!titleCheck.valid) return deny(titleCheck.error!);
				const vars = getVars(modelHint);
				const identity = resolveIdentity('issue', repoConfig, vars);
				const finalBody = (body ?? '') + buildFooter(identity.footer);

				try {
					const filteredLabels = repoConfig.allowedLabels ? labels?.filter((l) => repoConfig.allowedLabels!.includes(l)) : labels;
					const { data } = await octokit.rest.issues.create({
						owner,
						repo,
						title,
						body: finalBody,
						labels: filteredLabels,
					});
					if (identity.label) {
						await ensureLabel(octokit, owner, repo, data.number, identity.label, repoConfig.allowedLabels);
					}
					return ok({ number: data.number, title: data.title, url: data.html_url });
				} catch (e) {
					return errorResponse(e, 'create_issue');
				}
			},
		);

		tool(
			'ghmcp_update_issue',
			'Update an issue (title, body, state, labels)',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				issue_number: z.number(),
				title: z.string().trim().min(1).max(VARIABLES.maxTitleLength).optional(),
				body: z.string().trim().optional(),
				state: z.enum(['open', 'closed']).optional(),
				labels: z.array(z.string().trim()).optional(),
			},
			async ({ owner, repo, issue_number, title, body, state, labels }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'issues');
				if (err) return deny(err);

				const repoConfig = resolveRepoConfig(config, owner, repo);
				if (title !== undefined) {
					const titleCheck = validateIssueTitle(title, repoConfig.commitTypes);
					if (!titleCheck.valid) return deny(titleCheck.error!);
				}

				const filteredLabels = repoConfig.allowedLabels ? labels?.filter((l) => repoConfig.allowedLabels!.includes(l)) : labels;

				try {
					const { data } = await octokit.rest.issues.update({
						owner,
						repo,
						issue_number,
						title,
						body,
						state,
						labels: filteredLabels,
					});
					return ok({ number: data.number, title: data.title, state: data.state, url: data.html_url });
				} catch (e) {
					return errorResponse(e, 'update_issue');
				}
			},
		);

		tool(
			'ghmcp_search_issues',
			'Search issues across GitHub',
			{ q: z.string().trim(), per_page: z.number().min(1).max(100).default(10) },
			async ({ q, per_page }) => {
				try {
					const { data } = await octokit.rest.search.issuesAndPullRequests({ q, per_page });
					return ok(
						data.items.map((i) => ({
							repository: i.repository_url.split('/').slice(-2).join('/'),
							number: i.number,
							title: i.title,
							state: i.state,
							url: i.html_url,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'search_issues');
				}
			},
		);

		tool(
			'ghmcp_list_issue_comments',
			'List comments on an issue',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				issue_number: z.number(),
				per_page: z.number().min(1).max(100).default(30),
			},
			async ({ owner, repo, issue_number, per_page }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.issues.listComments({
						owner,
						repo,
						issue_number,
						per_page,
					});
					return ok(
						data.map((c) => ({
							id: c.id,
							user: c.user?.login,
							body: c.body,
							created_at: c.created_at,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'list_issue_comments');
				}
			},
		);

		tool(
			'ghmcp_add_issue_comment',
			'Add a comment to an issue (footer auto-applied per config). Pass modelHint with your model id for audit trail.',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				issue_number: z.number(),
				body: z.string().trim(),
				modelHint: z.string().trim().optional(),
			},
			async ({ owner, repo, issue_number, body, modelHint }) => {
				const permErr = requireRepoLevel(owner, repo, login, config, 'issues');
				if (permErr) return deny(permErr);

				const repoConfig = resolveRepoConfig(config, owner, repo);
				const vars = getVars(modelHint);
				const identity = resolveIdentity('comment', repoConfig, vars);
				const finalBody = body + buildFooter(identity.footer);

				try {
					const { data } = await octokit.rest.issues.createComment({
						owner,
						repo,
						issue_number,
						body: finalBody,
					});
					return ok({ id: data.id, url: data.html_url });
				} catch (e) {
					return errorResponse(e, 'add_issue_comment');
				}
			},
		);

		// ─── Pull Requests ───────────────────────────────────

		tool(
			'ghmcp_list_pull_requests',
			'List pull requests',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				state: z.enum(['open', 'closed', 'all']).default('open'),
				per_page: z.number().min(1).max(100).default(30),
			},
			async ({ owner, repo, state, per_page }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.pulls.list({ owner, repo, state, per_page });
					return ok(
						data.map((pr) => ({
							number: pr.number,
							title: pr.title,
							state: pr.state,
							head: pr.head.ref,
							base: pr.base.ref,
							created_at: pr.created_at,
							url: pr.html_url,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'list_pull_requests');
				}
			},
		);

		tool(
			'ghmcp_get_pull_request',
			'Get pull request details',
			{ owner: z.string().trim(), repo: z.string().trim(), pull_number: z.number() },
			async ({ owner, repo, pull_number }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.pulls.get({ owner, repo, pull_number });
					return ok({
						number: data.number,
						title: data.title,
						body: data.body,
						state: data.state,
						head: data.head.ref,
						base: data.base.ref,
						mergeable: data.mergeable,
						changed_files: data.changed_files,
						additions: data.additions,
						deletions: data.deletions,
						url: data.html_url,
					});
				} catch (e) {
					return errorResponse(e, 'get_pull_request');
				}
			},
		);

		tool(
			'ghmcp_create_pull_request',
			'Create a pull request (footer and label auto-applied per config). Pass modelHint with your model id for audit trail.',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				title: z.string().trim().min(1).max(VARIABLES.maxTitleLength),
				body: z.string().trim().optional(),
				head: z.string().trim(),
				base: z.string().trim(),
				modelHint: z.string().trim().optional(),
			},
			async ({ owner, repo, title, body, head, base, modelHint }) => {
				const permErr = requireRepoLevel(owner, repo, login, config, 'issues');
				if (permErr) return deny(permErr);

				const repoConfig = resolveRepoConfig(config, owner, repo);
				const titleCheck = validateIssueTitle(title, repoConfig.commitTypes);
				if (!titleCheck.valid) return deny(titleCheck.error!);

				const vars = getVars(modelHint);
				const identity = resolveIdentity('pr', repoConfig, vars);
				const finalBody = (body ?? '') + buildFooter(identity.footer);

				try {
					const { data } = await octokit.rest.pulls.create({
						owner,
						repo,
						title,
						body: finalBody,
						head,
						base,
					});
					if (identity.label) {
						await ensureLabel(octokit, owner, repo, data.number, identity.label, repoConfig.allowedLabels);
					}
					return ok({ number: data.number, title: data.title, url: data.html_url });
				} catch (e) {
					return errorResponse(e, 'create_pull_request');
				}
			},
		);

		// ─── File operations (full) ─────────────────────────

		tool(
			'ghmcp_create_branch',
			"Create a new branch (must use 'claude/' prefix)",
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				branch: z.string().trim(),
				from_branch: z.string().trim().optional(),
			},
			async ({ owner, repo, branch, from_branch }) => {
				const permErr = requireRepoLevel(owner, repo, login, config, 'full');
				if (permErr) return deny(permErr);

				const nameCheck = validateNewBranchName(branch);
				if (!nameCheck.valid) return deny(nameCheck.error!);

				try {
					const source = from_branch ?? (await octokit.rest.repos.get({ owner, repo })).data.default_branch;
					const { data: ref } = await octokit.rest.git.getRef({
						owner,
						repo,
						ref: `heads/${source}`,
					});
					const { data } = await octokit.rest.git.createRef({
						owner,
						repo,
						ref: `refs/heads/${branch}`,
						sha: ref.object.sha,
					});
					return ok({ ref: data.ref, sha: data.object.sha });
				} catch (e) {
					return errorResponse(e, 'create_branch');
				}
			},
		);

		tool(
			'ghmcp_create_or_update_file',
			'Create or update a file with a commit (enforces branch/file guardrails and appends identity trailers). Pass modelHint with your model id for audit trail.',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				path: z.string().trim(),
				content: z.string().trim(),
				message: z.string().trim().min(1).max(VARIABLES.maxCommitMessageLength),
				branch: z.string().trim(),
				sha: z.string().trim().optional(),
				modelHint: z.string().trim().optional(),
			},
			async ({ owner, repo, path, content, message, branch, sha, modelHint }) => {
				const branchLevel = getBranchLevel(owner, repo, branch, login, config);
				if (!hasPermission(branchLevel, 'full')) {
					return deny(`Permission denied: branch "${branch}" of ${owner}/${repo} is "${branchLevel}", push requires "full".`);
				}

				const branchCheck = validateBranchForPush(branch);
				if (!branchCheck.valid) return deny(branchCheck.error!);

				const repoConfig = resolveRepoConfig(config, owner, repo);

				const commitCheck = validateCommitMessage(message, repoConfig.commitTypes);
				if (!commitCheck.valid) return deny(commitCheck.error!);

				const fileCheck = validateFilePath(path, repoConfig.files);
				if (!fileCheck.valid) return deny(fileCheck.error!);

				const fileAccess = checkFileAccess(owner, repo, path, login, config);
				if (!fileAccess.allowed) return deny(fileAccess.reason ?? 'file access denied');

				const vars = getVars(modelHint);
				const identity = resolveIdentity('commit', repoConfig, vars);
				const trailers = buildCommitTrailers(identity, vars);
				const finalMessage = appendCommitTrailers(message, trailers);
				const author = getCommitAuthor(identity, vars);

				try {
					const { data } = await octokit.rest.repos.createOrUpdateFileContents({
						owner,
						repo,
						path,
						message: finalMessage,
						content: Buffer.from(content).toString('base64'),
						branch,
						sha,
						author,
						committer: author,
					});
					return ok({
						path: data.content?.path,
						sha: data.content?.sha,
						commit_sha: data.commit.sha,
						commit_message: finalMessage,
					});
				} catch (e) {
					return errorResponse(e, 'create_or_update_file');
				}
			},
		);

		// ─── Actions ─────────────────────────────────────────

		tool(
			'ghmcp_list_workflow_runs',
			'List recent workflow runs',
			{
				owner: z.string().trim(),
				repo: z.string().trim(),
				branch: z.string().trim().optional(),
				status: z
					.enum([
						'completed',
						'action_required',
						'cancelled',
						'failure',
						'neutral',
						'skipped',
						'stale',
						'success',
						'timed_out',
						'in_progress',
						'queued',
						'requested',
						'waiting',
						'pending',
					])
					.optional(),
				per_page: z.number().min(1).max(100).default(10),
			},
			async ({ owner, repo, branch, status, per_page }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { data } = await octokit.rest.actions.listWorkflowRunsForRepo({
						owner,
						repo,
						branch,
						status,
						per_page,
					});
					return ok(
						data.workflow_runs.map((run) => ({
							id: run.id,
							name: run.name,
							status: run.status,
							conclusion: run.conclusion,
							branch: run.head_branch,
							event: run.event,
							created_at: run.created_at,
							url: run.html_url,
						})),
					);
				} catch (e) {
					return errorResponse(e, 'list_workflow_runs');
				}
			},
		);

		tool(
			'ghmcp_get_workflow_run_logs',
			'Get logs URL for a workflow run',
			{ owner: z.string().trim(), repo: z.string().trim(), run_id: z.number() },
			async ({ owner, repo, run_id }) => {
				const err = requireRepoLevel(owner, repo, login, config, 'read');
				if (err) return deny(err);
				try {
					const { url } = await octokit.rest.actions.downloadWorkflowRunLogs({
						owner,
						repo,
						run_id,
					});
					return ok({ run_id, logs_url: url });
				} catch (e) {
					return errorResponse(e, 'get_workflow_run_logs');
				}
			},
		);
	}
}

export default new OAuthProvider({
	apiHandler: MyMCP.serve('/mcp'),
	apiRoute: '/mcp',
	authorizeEndpoint: '/authorize',
	clientRegistrationEndpoint: '/register',
	// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
	defaultHandler: GitHubHandler as any,
	tokenEndpoint: '/token',
});
