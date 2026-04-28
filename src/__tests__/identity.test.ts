import { describe, expect, it } from 'vitest';
import type { RepoConfig } from '../config';
import { buildCommitTrailers, buildFooter, getCommitAuthor, resolveIdentity, resolveTemplate, type TemplateVars } from '../identity';

const vars: TemplateVars = {
	agent: 'claude-ai',
	version: '1.2.3',
	user: 'alice',
	email: 'alice@example.com',
};

describe('resolveTemplate', () => {
	it('expands all variables', () => {
		expect(resolveTemplate('{agent}:{version} {user} <{email}>', vars)).toBe('claude-ai:1.2.3 alice <alice@example.com>');
	});
	it('leaves unknown variables untouched', () => {
		expect(resolveTemplate('hi {unknown}', vars)).toBe('hi {unknown}');
	});
	it('expands {model} when provided', () => {
		expect(resolveTemplate('[{model}]', { ...vars, model: 'claude-opus-4-7' })).toBe('[claude-opus-4-7]');
	});
	it("substitutes {model} with 'unknown-model' when omitted", () => {
		expect(resolveTemplate('[{model}]', vars)).toBe('[unknown-model]');
	});
});

describe('resolveIdentity - commit', () => {
	it('user author + user signed-off-by + default assisted-by', () => {
		const cfg: RepoConfig = {
			level: 'full',
			identity: { commit: { author: 'user', signedOffBy: 'user', assistedBy: true } },
		};
		const r = resolveIdentity('commit', cfg, vars);
		expect(r.author).toBe('user');
		expect(r.signedOffBy).toBe('Signed-off-by: alice <alice@example.com>');
		expect(r.assistedBy).toBe('Assisted-by: claude-ai:1.2.3 (unknown-model)');
	});

	it('agent mode + false signedOffBy', () => {
		const cfg: RepoConfig = {
			level: 'full',
			identity: { commit: { author: 'agent', signedOffBy: false, assistedBy: 'Custom: {agent}' } },
		};
		const r = resolveIdentity('commit', cfg, vars);
		expect(r.author).toBe('agent');
		expect(r.signedOffBy).toBeUndefined();
		expect(r.assistedBy).toBe('Custom: claude-ai');
	});
});

describe('resolveIdentity - issue/pr/comment', () => {
	const cfg: RepoConfig = {
		level: 'issues',
		identity: {
			issue: { label: 'bot/{agent}', footer: true },
			comment: { footer: false },
			pr: { label: false, footer: 'see {user}' },
		},
	};
	it('issue label custom + footer default', () => {
		const r = resolveIdentity('issue', cfg, vars);
		expect(r.label).toBe('bot/claude-ai');
		expect(r.footer).toContain('claude-ai');
	});
	it('comment footer disabled', () => {
		const r = resolveIdentity('comment', cfg, vars);
		expect(r.footer).toBeUndefined();
	});
	it('pr label disabled, custom footer', () => {
		const r = resolveIdentity('pr', cfg, vars);
		expect(r.label).toBeUndefined();
		expect(r.footer).toBe('see alice');
	});
});

describe('buildCommitTrailers', () => {
	it('joins signedOff + assistedBy in order', () => {
		const trailers = buildCommitTrailers(
			{
				author: 'user',
				signedOffBy: 'Signed-off-by: alice <a@b>',
				assistedBy: 'Assisted-by: claude:1',
			},
			vars,
		);
		expect(trailers).toBe('Signed-off-by: alice <a@b>\nAssisted-by: claude:1');
	});
});

describe('buildFooter', () => {
	it('empty string when undefined', () => {
		expect(buildFooter(undefined)).toBe('');
	});
	it('prefixes with two newlines', () => {
		expect(buildFooter('hi')).toBe('\n\nhi');
	});
});

describe('getCommitAuthor', () => {
	it('user mode returns user info', () => {
		expect(getCommitAuthor({ author: 'user' }, vars)).toEqual({
			name: 'alice',
			email: 'alice@example.com',
		});
	});
	it('agent mode returns agent info with noreply email', () => {
		expect(getCommitAuthor({ author: 'agent' }, vars)).toEqual({
			name: 'claude-ai',
			email: 'claude-ai@noreply.mcp',
		});
	});
});
