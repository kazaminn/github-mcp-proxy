import type { McpConfig } from './src/config';

// ─── Helpers ─────────────────────────────────────────────
// Generate sprint/v<from> … sprint/v<to>
const sprints = (from: number, to: number): string[] =>
	Array.from({ length: to - from + 1 }, (_, i) => `sprint/v${from + i}`);

// Pair emoji + plain commit types in one place
const emojiTypes = (pairs: readonly [string, string][]): string[] =>
	pairs.flatMap(([emoji, type]) => [`${emoji} ${type}`, type]);

// ─── Config ──────────────────────────────────────────────
// Copy this file to `ghmcp.config.ts` and edit. See docs/CONFIG.md for
// the full reference.

export default {
	ownerUsername: 'your-github-login',

	// Tools you don't want exposed to agents.
	// disabledTools: ['ghmcp_search_code'],

	defaults: {
		// Any repo not listed in `repos` below gets this level.
		level: 'read',

		branches: {
			main: 'read',
			master: 'read',
			'*': 'inherit',
		},

		identity: {
			commit: { author: 'user', signedOffBy: 'user', assistedBy: true },
			issue: { label: 'bot/{agent}', footer: true },
			comment: { footer: true },
			pr: { label: 'bot/{agent}', footer: true },
		},

		// prettier-ignore
		commitTypes: emojiTypes([
			['🎉', 'init'], ['✨', 'feat'],  ['🛠️', 'fix'],  ['♻️', 'refactor'], ['🚀', 'perf'],
			['🧪', 'test'], ['💄', 'style'], ['📝', 'docs'], ['🧹', 'chore'],    ['🚧', 'wip'],
		]),
	},

	repos: {
		// ─── Issue-only ────────────────────────────────
		'your-org/backend': { level: 'issues' },
		'your-org/frontend': { level: 'issues' },

		// ─── Full-write, agent branches only ───────────
		'your-org/sandbox': {
			level: 'full',
			branches: {
				main: 'read',
				'claude/*': 'full',
				'*': 'issues',
			},
			files: {
				deny: ['.github/workflows/**', 'secrets/**'],
			},
			// Whitelist of labels that may be applied. The server never
			// creates labels on GitHub — every entry here must already
			// exist on the target repo (validated by `npm run validate-config`).
			allowedLabels: ['bug', 'enhancement', 'documentation', 'good first issue', ...sprints(1, 10)],
		},

		// ─── Explicit read-only ────────────────────────
		'your-org/public-archive': { level: 'read' },

		// ─── Don't attach our footer/label to someone else's repo ───
		'other-org/oss-project': {
			level: 'issues',
			identity: {
				issue: { label: false, footer: false },
				comment: { footer: false },
				pr: { label: false, footer: false },
			},
		},
	},
} satisfies McpConfig;
