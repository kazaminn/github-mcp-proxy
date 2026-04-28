import { describe, expect, it } from 'vitest';
import { loadConfig, resolveRepoConfig, type McpConfig } from '../config';

describe('loadConfig', () => {
	it('returns a valid McpConfig from bundled config.json', () => {
		const config = loadConfig();
		expect(typeof config.ownerUsername).toBe('string');
		expect(config.defaults).toBeDefined();
		expect(config.repos).toBeDefined();
	});
});

describe('resolveRepoConfig', () => {
	const base: McpConfig = {
		ownerUsername: 'alice',
		defaults: {
			level: 'issues',
			branches: { main: 'read', '*': 'inherit' },
			identity: {
				commit: { author: 'user', signedOffBy: 'user', assistedBy: true },
				issue: { label: true, footer: true },
			},
		},
		repos: {},
	};

	it('applies defaults when repo not listed', () => {
		const r = resolveRepoConfig(base, 'alice', 'ghost');
		expect(r.level).toBe('issues');
		expect(r.identity?.commit?.author).toBe('user');
	});

	it('merges repos override on top of defaults', () => {
		const cfg: McpConfig = {
			...base,
			repos: {
				'alice/r': {
					level: 'full',
					identity: { commit: { author: 'agent' } },
				},
			},
		};
		const r = resolveRepoConfig(cfg, 'alice', 'r');
		expect(r.level).toBe('full');
		expect(r.identity?.commit?.author).toBe('agent');
		expect(r.identity?.commit?.signedOffBy).toBe('user');
		expect(r.identity?.issue?.label).toBe(true);
	});

	it("allows repos to explicitly set a field to false, overriding defaults' true", () => {
		const cfg: McpConfig = {
			...base,
			repos: {
				'alice/r': {
					level: 'issues',
					identity: { issue: { label: false, footer: false } },
				},
			},
		};
		const r = resolveRepoConfig(cfg, 'alice', 'r');
		expect(r.identity?.issue?.label).toBe(false);
		expect(r.identity?.issue?.footer).toBe(false);
	});

	it('merges variables.ts defaults when config.defaults is empty', () => {
		const cfg: McpConfig = {
			ownerUsername: '',
			defaults: { level: 'read' },
			repos: {},
		};
		const r = resolveRepoConfig(cfg, 'bob', 'x');
		expect(r.level).toBe('read');
		expect(r.identity?.commit?.author).toBe('user');
	});
});
