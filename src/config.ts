import config from '../ghmcp.config';
import { VARIABLES } from './variables';

export type PermissionLevel = 'read' | 'issues' | 'full';
export type BranchLevel = PermissionLevel | 'inherit';

export type TemplateValue = boolean | string;

export interface CommitIdentity {
	author?: 'user' | 'agent';
	signedOffBy?: 'user' | 'agent' | false;
	assistedBy?: TemplateValue;
}

export interface IssueIdentity {
	label?: TemplateValue;
	footer?: TemplateValue;
}

export interface CommentIdentity {
	footer?: TemplateValue;
}

export interface PrIdentity {
	label?: TemplateValue;
	footer?: TemplateValue;
}

export interface Identity {
	commit?: CommitIdentity;
	issue?: IssueIdentity;
	comment?: CommentIdentity;
	pr?: PrIdentity;
}

export interface FileAccess {
	allow?: string[];
	deny?: string[];
}

export interface RepoConfig {
	level: PermissionLevel;
	branches?: Record<string, BranchLevel>;
	files?: FileAccess;
	identity?: Identity;
	commitTypes?: readonly string[];
	allowedLabels?: string[];
}

export interface McpConfig {
	ownerUsername: string;
	defaults: RepoConfig;
	repos: Record<string, Partial<RepoConfig>>;
	disabledTools?: readonly string[];
}

export function loadConfig(): McpConfig {
	return config;
}

function mergeIdentity(base: Identity | undefined, override: Identity | undefined): Identity {
	if (!base && !override) return {};
	return {
		commit: { ...base?.commit, ...override?.commit },
		issue: { ...base?.issue, ...override?.issue },
		comment: { ...base?.comment, ...override?.comment },
		pr: { ...base?.pr, ...override?.pr },
	};
}

function mergeRepoConfig(base: RepoConfig, override: Partial<RepoConfig> | undefined): RepoConfig {
	if (!override) return base;
	return {
		level: override.level ?? base.level,
		branches: { ...base.branches, ...override.branches },
		files: override.files ?? base.files,
		identity: mergeIdentity(base.identity, override.identity),
		commitTypes: override.commitTypes ?? base.commitTypes,
		allowedLabels: override.allowedLabels ?? base.allowedLabels,
	};
}

export function resolveRepoConfig(config: McpConfig, owner: string, repo: string): RepoConfig {
	const fullName = `${owner}/${repo}`;
	const withVars = mergeRepoConfig(VARIABLES.defaults, config.defaults);
	const repoOverride = config.repos?.[fullName];
	return mergeRepoConfig(withVars, repoOverride);
}
