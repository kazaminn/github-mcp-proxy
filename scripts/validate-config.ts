#!/usr/bin/env tsx
import { execFileSync } from 'node:child_process';
import { loadConfig, type McpConfig } from '../src/config';

const config = loadConfig();
const repos: McpConfig['repos'] = config.repos;

function log(tag: string, msg: string) {
	console.log(`[${tag.padEnd(5)}] ${msg}`);
}

function isGhAvailable(): boolean {
	try {
		execFileSync('gh', ['--version'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

function repoExists(fullName: string): boolean {
	try {
		execFileSync('gh', ['api', `repos/${fullName}`, '--jq', '.full_name'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

function labelExists(owner: string, repo: string, labelName: string): boolean {
	try {
		execFileSync('gh', ['api', `repos/${owner}/${repo}/labels/${encodeURIComponent(labelName)}`], {
			stdio: 'ignore',
		});
		return true;
	} catch {
		return false;
	}
}

function main() {
	// Structure validation is handled by TypeScript (satisfies McpConfig).
	// This script only checks runtime state: repo/label existence on GitHub.

	const repoKeys = Object.keys(repos);
	log('INFO', `${repoKeys.length} repos to check`);

	if (!isGhAvailable()) {
		log('SKIP', 'gh CLI not available — skipping all existence checks');
		process.exit(0);
	}

	let hasError = false;

	for (const key of repoKeys) {
		if (!repoExists(key)) {
			log('FAIL', `repo not found or inaccessible: ${key}`);
			hasError = true;
			continue;
		}
		log('OK', `repo: ${key}`);

		const allowedLabels = repos[key]?.allowedLabels;
		if (!allowedLabels || allowedLabels.length === 0) continue;

		const [owner, repo] = key.split('/') as [string, string];
		for (const label of allowedLabels) {
			if (labelExists(owner, repo, label)) {
				log('OK', `  label: ${key} → "${label}"`);
			} else {
				log('FAIL', `  label not found: ${key} → "${label}"`);
				hasError = true;
			}
		}
	}

	console.log('');
	if (hasError) {
		log('FAIL', 'validation failed');
		process.exit(1);
	} else {
		log('OK', 'validation passed');
	}
}

main();
