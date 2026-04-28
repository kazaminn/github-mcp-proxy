import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureLabel } from '../label';

function makeOctokit(getLabelResult: 'ok' | '404' | '500', addLabelsResult: 'ok' | 'error' = 'ok') {
	return {
		rest: {
			issues: {
				getLabel: vi.fn().mockImplementation(() => {
					if (getLabelResult === 'ok') return Promise.resolve({});
					const err = Object.assign(new Error('mock'), { status: getLabelResult === '404' ? 404 : 500 });
					return Promise.reject(err);
				}),
				addLabels: vi.fn().mockImplementation(() => {
					if (addLabelsResult === 'ok') return Promise.resolve({});
					return Promise.reject(new Error('addLabels failed'));
				}),
			},
		},
	};
}

describe('ensureLabel', () => {
	beforeEach(() => vi.clearAllMocks());

	describe('allowedLabels check', () => {
		it('skips label not in allowedLabels without calling getLabel', async () => {
			const octokit = makeOctokit('ok');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'unknown-label', ['bug', 'enhancement']);
			expect(octokit.rest.issues.getLabel).not.toHaveBeenCalled();
			expect(octokit.rest.issues.addLabels).not.toHaveBeenCalled();
		});

		it('skips getLabel and calls addLabels directly when label is in allowedLabels', async () => {
			const octokit = makeOctokit('ok');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'bug', ['bug', 'enhancement']);
			expect(octokit.rest.issues.getLabel).not.toHaveBeenCalled();
			expect(octokit.rest.issues.addLabels).toHaveBeenCalled();
		});

		it('skips allowedLabels check when allowedLabels is undefined', async () => {
			const octokit = makeOctokit('ok');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'any-label', undefined);
			expect(octokit.rest.issues.getLabel).toHaveBeenCalled();
			expect(octokit.rest.issues.addLabels).toHaveBeenCalled();
		});
	});

	describe('label existence check (getLabel)', () => {
		it('skips addLabels when getLabel returns 404', async () => {
			const octokit = makeOctokit('404');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'ghost-label');
			expect(octokit.rest.issues.getLabel).toHaveBeenCalled();
			expect(octokit.rest.issues.addLabels).not.toHaveBeenCalled();
		});

		it('skips addLabels when getLabel returns other error', async () => {
			const octokit = makeOctokit('500');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'ghost-label');
			expect(octokit.rest.issues.addLabels).not.toHaveBeenCalled();
		});

		it('calls addLabels when label exists', async () => {
			const octokit = makeOctokit('ok');
			await ensureLabel(octokit as never, 'owner', 'repo', 1, 'bug');
			expect(octokit.rest.issues.addLabels).toHaveBeenCalledWith({
				owner: 'owner',
				repo: 'repo',
				issue_number: 1,
				labels: ['bug'],
			});
		});
	});

	it('does not throw even if addLabels fails', async () => {
		const octokit = makeOctokit('ok', 'error');
		await expect(ensureLabel(octokit as never, 'owner', 'repo', 1, 'bug')).resolves.toBeUndefined();
	});
});
