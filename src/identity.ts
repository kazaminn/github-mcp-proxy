import type { CommitIdentity, Identity, RepoConfig, TemplateValue } from './config';
import { VARIABLES } from './variables';

export interface ClientInfo {
	agent: string;
	version: string;
}

export interface UserInfo {
	user: string;
	email: string;
}

export interface TemplateVars extends ClientInfo, UserInfo {
	model?: string;
}

export type Operation = 'commit' | 'issue' | 'comment' | 'pr';

export function resolveTemplate(template: string, vars: Partial<TemplateVars>): string {
	return template
		.replace(/\{agent\}/g, vars.agent ?? '{agent}')
		.replace(/\{version\}/g, vars.version ?? '{version}')
		.replace(/\{user\}/g, vars.user ?? '{user}')
		.replace(/\{email\}/g, vars.email ?? '{email}')
		.replace(/\{model\}/g, vars.model ?? 'unknown-model');
}

function resolveValue(value: TemplateValue | undefined, defaultTemplate: string, vars: TemplateVars): string | undefined {
	if (value === undefined || value === false) return undefined;
	if (value === true) return resolveTemplate(defaultTemplate, vars);
	if (typeof value === 'string') return resolveTemplate(value, vars);
	return undefined;
}

export interface ResolvedIssueIdentity {
	label?: string;
	footer?: string;
}

export interface ResolvedCommentIdentity {
	footer?: string;
}

export interface ResolvedPrIdentity {
	label?: string;
	footer?: string;
}

export interface ResolvedCommitIdentity {
	author: 'user' | 'agent';
	signedOffBy?: string;
	assistedBy?: string;
}

export function resolveIdentity(operation: 'issue', repoConfig: RepoConfig, vars: TemplateVars): ResolvedIssueIdentity;
export function resolveIdentity(operation: 'comment', repoConfig: RepoConfig, vars: TemplateVars): ResolvedCommentIdentity;
export function resolveIdentity(operation: 'pr', repoConfig: RepoConfig, vars: TemplateVars): ResolvedPrIdentity;
export function resolveIdentity(operation: 'commit', repoConfig: RepoConfig, vars: TemplateVars): ResolvedCommitIdentity;
export function resolveIdentity(
	operation: Operation,
	repoConfig: RepoConfig,
	vars: TemplateVars,
): ResolvedIssueIdentity | ResolvedCommentIdentity | ResolvedPrIdentity | ResolvedCommitIdentity {
	const identity: Identity = repoConfig.identity ?? {};

	if (operation === 'commit') {
		const c: CommitIdentity = identity.commit ?? {};
		const author = c.author ?? 'user';
		let signedOffBy: string | undefined;
		if (c.signedOffBy === 'user') {
			signedOffBy = resolveTemplate(VARIABLES.defaultSignedOffByUserTemplate, vars);
		} else if (c.signedOffBy === 'agent') {
			signedOffBy = resolveTemplate(VARIABLES.defaultSignedOffByAgentTemplate, vars);
		}
		const assistedBy = resolveValue(c.assistedBy, VARIABLES.defaultAssistedByTemplate, vars);
		return { author, signedOffBy, assistedBy };
	}

	if (operation === 'issue') {
		const i = identity.issue ?? {};
		return {
			label: resolveValue(i.label, VARIABLES.defaultLabelTemplate, vars),
			footer: resolveValue(i.footer, VARIABLES.defaultFooterTemplate, vars),
		};
	}

	if (operation === 'pr') {
		const p = identity.pr ?? {};
		return {
			label: resolveValue(p.label, VARIABLES.defaultLabelTemplate, vars),
			footer: resolveValue(p.footer, VARIABLES.defaultFooterTemplate, vars),
		};
	}

	const cm = identity.comment ?? {};
	return {
		footer: resolveValue(cm.footer, VARIABLES.defaultFooterTemplate, vars),
	};
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function buildCommitTrailers(identity: ResolvedCommitIdentity, _vars: TemplateVars): string {
	const lines: string[] = [];
	if (identity.signedOffBy) lines.push(identity.signedOffBy);
	if (identity.assistedBy) lines.push(identity.assistedBy);
	return lines.join('\n');
}

export function buildFooter(footer: string | undefined): string {
	return footer ? `\n\n${footer}` : '';
}

export function getCommitAuthor(identity: ResolvedCommitIdentity, vars: TemplateVars): { name: string; email: string } {
	if (identity.author === 'agent') {
		return { name: vars.agent, email: `${vars.agent}@noreply.mcp` };
	}
	const userEmail = vars.email || `${vars.user}@users.noreply.github.com`;
	return { name: vars.user, email: userEmail };
}

export function appendCommitTrailers(message: string, trailers: string): string {
	if (!trailers) return message;
	const trimmed = message.trimEnd();
	if (trimmed.includes(trailers)) return trimmed;
	return `${trimmed}\n\n${trailers}`;
}
