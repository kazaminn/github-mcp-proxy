import { describe, expect, it } from 'vitest';
import { validateBranchForPush, validateCommitMessage, validateFilePath, validateIssueTitle, validateNewBranchName } from '../validators';

describe('validateBranchForPush', () => {
	it('denies main', () => {
		expect(validateBranchForPush('main').valid).toBe(false);
	});
	it('denies master', () => {
		expect(validateBranchForPush('master').valid).toBe(false);
	});
	it('allows other branches', () => {
		expect(validateBranchForPush('claude/feat/x').valid).toBe(true);
	});
});

describe('validateNewBranchName', () => {
	it('requires claude/ prefix', () => {
		expect(validateNewBranchName('feat/x').valid).toBe(false);
	});
	it('accepts claude/ prefixed', () => {
		expect(validateNewBranchName('claude/feat/x').valid).toBe(true);
	});
});

describe('validateIssueTitle', () => {
	it('denies bracketed prefix [chore]', () => {
		expect(validateIssueTitle('[chore] cleanup').valid).toBe(false);
	});
	it('denies bracketed prefix with leading whitespace', () => {
		expect(validateIssueTitle('  [bug] login broken').valid).toBe(false);
	});
	it('allows well-formed conventional commits prefix', () => {
		expect(validateIssueTitle('feat: add new endpoint').valid).toBe(true);
	});
	it('allows well-formed conventional commits with scope', () => {
		expect(validateIssueTitle('fix(auth): handle null token').valid).toBe(true);
	});
	it('denies CC prefix missing space after colon', () => {
		expect(validateIssueTitle('feat:add new endpoint').valid).toBe(false);
	});
	it('denies CC prefix with uppercase type', () => {
		expect(validateIssueTitle('FEAT: add new endpoint').valid).toBe(false);
	});
	it('denies CC prefix with capitalized type', () => {
		expect(validateIssueTitle('Feat: add new endpoint').valid).toBe(false);
	});
	it('denies CC prefix with uppercase scope', () => {
		expect(validateIssueTitle('fix(Auth): handle null token').valid).toBe(false);
	});
	it('denies CC prefix with unknown type', () => {
		expect(validateIssueTitle('foo: something').valid).toBe(false);
	});
	it('denies CC prefix with empty subject', () => {
		expect(validateIssueTitle('feat: ').valid).toBe(false);
	});
	it('denies CC prefix with double space after colon', () => {
		expect(validateIssueTitle('feat:  double space').valid).toBe(false);
	});
	it('allows plain descriptive title without colon', () => {
		expect(validateIssueTitle('Login form crashes on Safari').valid).toBe(true);
	});
	it('allows title with colon mid-sentence (not CC shape)', () => {
		expect(validateIssueTitle('Reviewed RFC and it looks good').valid).toBe(true);
	});
	it('respects custom commitTypes including emoji-prefixed types', () => {
		const types = ['🎉 init', '✨ feat', 'init', 'feat'];
		expect(validateIssueTitle('✨ feat: add widget', types).valid).toBe(true);
		expect(validateIssueTitle('feat: add widget', types).valid).toBe(true);
		expect(validateIssueTitle('fix: nope', types).valid).toBe(false);
	});
});

describe('validateCommitMessage', () => {
	it('accepts well-formed CC message', () => {
		expect(validateCommitMessage('feat(auth): add refresh').valid).toBe(true);
	});
	it('accepts breaking change marker', () => {
		expect(validateCommitMessage('feat!: breaking').valid).toBe(true);
	});
	it('accepts multi-line message (header only is checked)', () => {
		const msg = 'fix: handle null\n\nLong body here\nAssisted-by: claude';
		expect(validateCommitMessage(msg).valid).toBe(true);
	});
	it('denies empty header', () => {
		expect(validateCommitMessage('').valid).toBe(false);
	});
	it('denies unknown type', () => {
		expect(validateCommitMessage('foo: bar').valid).toBe(false);
	});
	it('denies missing space after colon', () => {
		expect(validateCommitMessage('feat:bar').valid).toBe(false);
	});
	it('denies overly long header', () => {
		const long = 'feat: ' + 'a'.repeat(200);
		expect(validateCommitMessage(long).valid).toBe(false);
	});
	it('accepts emoji-prefixed type with custom types', () => {
		const types = ['🎉 init', '✨ feat', '🛠️ fix', 'init', 'feat', 'fix'];
		expect(validateCommitMessage('✨ feat: add widget', types).valid).toBe(true);
		expect(validateCommitMessage('✨ feat(ui): polish', types).valid).toBe(true);
		expect(validateCommitMessage('feat: plain still works', types).valid).toBe(true);
	});
});

describe('validateFilePath', () => {
	it('denies globalForbiddenPaths prefix', () => {
		expect(validateFilePath('.github/workflows/ci.yml', undefined).valid).toBe(false);
	});

	it('allows normal path with no config', () => {
		expect(validateFilePath('src/foo.ts', undefined).valid).toBe(true);
	});

	it('respects deny glob **', () => {
		const r = validateFilePath('secret/nested/key.txt', { deny: ['secret/**'] });
		expect(r.valid).toBe(false);
	});

	it('respects allow glob **', () => {
		const r = validateFilePath('dist/bundle.js', { allow: ['src/**'] });
		expect(r.valid).toBe(false);
		expect(validateFilePath('src/a/b.ts', { allow: ['src/**'] }).valid).toBe(true);
	});

	it('allow + deny: allowed path still denied by deny', () => {
		const r = validateFilePath('src/secrets.ts', {
			allow: ['src/**'],
			deny: ['**/secrets.ts'],
		});
		expect(r.valid).toBe(false);
	});

	it('globalForbidden cannot be overridden by allow', () => {
		const r = validateFilePath('.github/workflows/ci.yml', { allow: ['.github/**'] });
		expect(r.valid).toBe(false);
	});
});
