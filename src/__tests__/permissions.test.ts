import { describe, expect, it } from 'vitest';
import type { McpConfig } from '../config';
import { checkFileAccess, getBranchLevel, getRepoLevel, hasPermission } from '../permissions';

const cfg: McpConfig = {
	ownerUsername: 'alice',
	defaults: {
		level: 'read',
		branches: { main: 'read', master: 'read', '*': 'inherit' },
		identity: {},
	},
	repos: {
		'alice/issues-repo': { level: 'issues' },
		'alice/full-repo': {
			level: 'full',
			branches: { main: 'read', 'claude/*': 'full', '*': 'issues' },
			files: { deny: ['secret/**'], allow: ['src/**', 'README.md'] },
		},
	},
};

describe('hasPermission', () => {
	it('orders read < issues < full', () => {
		expect(hasPermission('read', 'read')).toBe(true);
		expect(hasPermission('issues', 'read')).toBe(true);
		expect(hasPermission('full', 'issues')).toBe(true);
		expect(hasPermission('read', 'issues')).toBe(false);
		expect(hasPermission('issues', 'full')).toBe(false);
	});
});

describe('getRepoLevel', () => {
	it('returns default level for unlisted repo', () => {
		expect(getRepoLevel('alice', 'ghost', 'alice', cfg)).toBe('read');
	});
	it('returns configured level for listed repo', () => {
		expect(getRepoLevel('alice', 'issues-repo', 'alice', cfg)).toBe('issues');
		expect(getRepoLevel('alice', 'full-repo', 'alice', cfg)).toBe('full');
	});
});

describe('getBranchLevel', () => {
	it('exact match beats glob', () => {
		expect(getBranchLevel('alice', 'full-repo', 'main', 'alice', cfg)).toBe('read');
	});
	it('glob matches deep branch name', () => {
		expect(getBranchLevel('alice', 'full-repo', 'claude/feat/xyz', 'alice', cfg)).toBe('full');
	});
	it('falls back to * catch-all', () => {
		expect(getBranchLevel('alice', 'full-repo', 'random', 'alice', cfg)).toBe('issues');
	});
	it('inherit falls back to repo level', () => {
		expect(getBranchLevel('alice', 'ghost', 'whatever', 'alice', cfg)).toBe('read');
	});
});

describe('checkFileAccess', () => {
	it('denies globally forbidden paths', () => {
		const r = checkFileAccess('alice', 'full-repo', '.github/workflows/ci.yml', 'alice', cfg);
		expect(r.allowed).toBe(false);
	});
	it('denies files matching deny pattern', () => {
		const r = checkFileAccess('alice', 'full-repo', 'secret/key.txt', 'alice', cfg);
		expect(r.allowed).toBe(false);
	});
	it('allows files matching allow pattern', () => {
		const r = checkFileAccess('alice', 'full-repo', 'src/index.ts', 'alice', cfg);
		expect(r.allowed).toBe(true);
	});
	it('denies files not in allow pattern', () => {
		const r = checkFileAccess('alice', 'full-repo', 'dist/bundle.js', 'alice', cfg);
		expect(r.allowed).toBe(false);
	});
	it('allows all when no allow/deny set', () => {
		const r = checkFileAccess('alice', 'ghost', 'any/path.txt', 'alice', cfg);
		expect(r.allowed).toBe(true);
	});
});
