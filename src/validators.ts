import type { FileAccess } from './config';
import { CONVENTIONAL_COMMIT_TYPES, VARIABLES } from './variables';

export interface ValidationResult {
	valid: boolean;
	error?: string;
}

export function validateBranchForPush(branch: string): ValidationResult {
	if (VARIABLES.protectedBranches.includes(branch)) {
		return {
			valid: false,
			error: `Cannot push to protected branch "${branch}". Create a branch with "${VARIABLES.branchPrefix}" prefix and open a PR instead.`,
		};
	}
	return { valid: true };
}

function escapeRegex(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTypePattern(types: readonly string[]): string {
	return types.map(escapeRegex).join('|');
}

export function validateIssueTitle(title: string, allowedTypes: readonly string[] = CONVENTIONAL_COMMIT_TYPES): ValidationResult {
	const trimmed = title.trim();

	if (/^\[[^\]]+\]/.test(trimmed)) {
		return {
			valid: false,
			error:
				'Issue/PR title must not start with a [bracketed] tag. Use Conventional-Commits style ("feat: ...") or a plain descriptive title.',
		};
	}

	const looksLikeCC = /^\S+(?:\([^)]+\))?\s*:/.test(trimmed);
	if (!looksLikeCC) return { valid: true };

	const typePattern = buildTypePattern(allowedTypes);
	const strict = new RegExp(`^(${typePattern})(?:\\(([a-z0-9][a-z0-9-]*)\\))?: (\\S.*)$`).exec(trimmed);
	if (!strict) {
		return {
			valid: false,
			error:
				`Conventional-Commits style title must match "<type>(<scope>)?: <subject>" exactly — type from the allowed list, lowercase scope (optional), single space after ": ", non-empty subject. ` +
				`Allowed types: ${allowedTypes.join(', ')}.`,
		};
	}

	return { valid: true };
}

export function validateCommitMessage(message: string, allowedTypes: readonly string[] = CONVENTIONAL_COMMIT_TYPES): ValidationResult {
	const header = message.split(/\r?\n/, 1)[0] ?? '';
	const trimmed = header.trim();

	if (trimmed.length === 0) {
		return { valid: false, error: 'Commit message header must not be empty.' };
	}

	if (trimmed.length > VARIABLES.maxCommitSubjectLength) {
		return {
			valid: false,
			error: `Commit message header must be ≤ ${VARIABLES.maxCommitSubjectLength} chars (got ${trimmed.length}).`,
		};
	}

	const typePattern = buildTypePattern(allowedTypes);
	const match = new RegExp(`^(${typePattern})(?:\\(([a-z0-9][a-z0-9-]*)\\))?!?: (\\S.*)$`).exec(trimmed);
	if (!match) {
		return {
			valid: false,
			error:
				`Commit message header must match "<type>(<scope>)?!?: <subject>" — type from the allowed list, optional lowercase scope, single space after ": ", non-empty subject. ` +
				`Allowed types: ${allowedTypes.join(', ')}.`,
		};
	}

	return { valid: true };
}

export function validateNewBranchName(branch: string): ValidationResult {
	if (!branch.startsWith(VARIABLES.branchPrefix)) {
		return {
			valid: false,
			error: `Branch name must start with "${VARIABLES.branchPrefix}". Example: ${VARIABLES.branchPrefix}feat/my-feature`,
		};
	}
	return { valid: true };
}

const GLOB_PLACEHOLDER = '\u0001';

function globToRegex(pattern: string): RegExp {
	const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
	const withPlaceholders = escaped
		.replace(/\*\*/g, GLOB_PLACEHOLDER)
		.replace(/\*/g, '[^/]*')
		.replace(new RegExp(GLOB_PLACEHOLDER, 'g'), '.*');
	return new RegExp(`^${withPlaceholders}$`);
}

function matchGlob(pattern: string, value: string): boolean {
	if (pattern === value) return true;
	if (pattern === '*') return !value.includes('/');
	if (pattern === '**') return true;
	return globToRegex(pattern).test(value);
}

export function validateFilePath(
	path: string,
	fileAccess: FileAccess | undefined,
	globalForbiddenPaths: readonly string[] = VARIABLES.globalForbiddenPaths,
): ValidationResult {
	for (const forbidden of globalForbiddenPaths) {
		if (path === forbidden || path.startsWith(forbidden) || path.includes(`/${forbidden}`)) {
			return { valid: false, error: `Path "${path}" is globally forbidden (matches "${forbidden}")` };
		}
	}

	if (fileAccess?.deny) {
		for (const pattern of fileAccess.deny) {
			if (matchGlob(pattern, path)) {
				return { valid: false, error: `Path "${path}" matches deny pattern "${pattern}"` };
			}
		}
	}

	if (fileAccess?.allow && fileAccess.allow.length > 0) {
		const matched = fileAccess.allow.some((pattern) => matchGlob(pattern, path));
		if (!matched) {
			return { valid: false, error: `Path "${path}" does not match any allow pattern` };
		}
	}

	return { valid: true };
}
