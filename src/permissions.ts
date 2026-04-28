import type { BranchLevel, FileAccess, McpConfig, PermissionLevel, RepoConfig } from './config';
import { resolveRepoConfig } from './config';
import { VARIABLES } from './variables';

const LEVEL_RANK: Record<PermissionLevel, number> = {
	read: 1,
	issues: 2,
	full: 3,
};

export function hasPermission(actual: PermissionLevel, required: PermissionLevel): boolean {
	return LEVEL_RANK[actual] >= LEVEL_RANK[required];
}

export function getRepoLevel(owner: string, repo: string, _login: string, config: McpConfig): PermissionLevel {
	const resolved = resolveRepoConfig(config, owner, repo);
	return resolved.level;
}

const GLOB_PLACEHOLDER = '\u0001';

function fileGlobToRegex(pattern: string): RegExp {
	const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	const withPlaceholders = escaped
		.replace(/\*\*/g, GLOB_PLACEHOLDER)
		.replace(/\*/g, '[^/]*')
		.replace(new RegExp(GLOB_PLACEHOLDER, 'g'), '.*');
	return new RegExp(`^${withPlaceholders}$`);
}

function matchFileGlob(pattern: string, value: string): boolean {
	if (pattern === value) return true;
	if (pattern === '*') return !value.includes('/');
	if (pattern === '**') return true;
	return fileGlobToRegex(pattern).test(value);
}

function matchBranchGlob(pattern: string, value: string): boolean {
	if (pattern === value) return true;
	if (pattern === '*') return true;
	const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
	return new RegExp(`^${escaped}$`).test(value);
}

function pickBranchPattern(branches: Record<string, BranchLevel>, branch: string): BranchLevel | undefined {
	if (branches[branch] !== undefined) return branches[branch];

	let bestPattern: string | undefined;
	let bestLen = -1;
	for (const [pattern] of Object.entries(branches)) {
		if (pattern === '*' || pattern === branch) continue;
		if (matchBranchGlob(pattern, branch)) {
			const len = pattern.replace(/\*/g, '').length;
			if (len > bestLen) {
				bestLen = len;
				bestPattern = pattern;
			}
		}
	}
	if (bestPattern !== undefined) return branches[bestPattern];
	if (branches['*'] !== undefined) return branches['*'];
	return undefined;
}

export function getBranchLevel(owner: string, repo: string, branch: string, _login: string, config: McpConfig): PermissionLevel {
	const resolved = resolveRepoConfig(config, owner, repo);
	const branches = resolved.branches ?? {};
	const matched = pickBranchPattern(branches, branch);
	if (matched === undefined || matched === 'inherit') return resolved.level;
	return matched;
}

export interface FileAccessResult {
	allowed: boolean;
	reason?: string;
}

export function checkFileAccess(owner: string, repo: string, filePath: string, _login: string, config: McpConfig): FileAccessResult {
	for (const forbidden of VARIABLES.globalForbiddenPaths) {
		if (filePath === forbidden || filePath.startsWith(forbidden) || filePath.includes(`/${forbidden}`)) {
			return { allowed: false, reason: `Path "${filePath}" is globally forbidden (matches "${forbidden}")` };
		}
	}

	const resolved = resolveRepoConfig(config, owner, repo);
	const files: FileAccess = resolved.files ?? {};

	if (files.deny) {
		for (const pattern of files.deny) {
			if (matchFileGlob(pattern, filePath)) {
				return { allowed: false, reason: `Path "${filePath}" matches deny pattern "${pattern}"` };
			}
		}
	}

	if (files.allow && files.allow.length > 0) {
		const matched = files.allow.some((pattern) => matchFileGlob(pattern, filePath));
		if (!matched) {
			return { allowed: false, reason: `Path "${filePath}" does not match any allow pattern` };
		}
	}

	return { allowed: true };
}

export type { PermissionLevel, RepoConfig };
