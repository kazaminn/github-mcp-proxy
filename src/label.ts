import type { Octokit } from 'octokit';

export async function ensureLabel(
	octokit: Octokit,
	owner: string,
	repo: string,
	issueNumber: number,
	label: string,
	allowedLabels?: string[],
): Promise<void> {
	if (allowedLabels !== undefined) {
		if (!allowedLabels.includes(label)) {
			console.warn(`[label] skipped: "${label}" is not in allowedLabels for ${owner}/${repo}.`);
			return;
		}
	} else {
		try {
			await octokit.rest.issues.getLabel({ owner, repo, name: label });
		} catch (err: unknown) {
			const status = (err as { status?: number })?.status;
			if (status === 404) {
				console.warn(`[label] skipped: label "${label}" does not exist on ${owner}/${repo}.`);
			} else {
				console.error('[label] failed to check label existence:', err);
			}
			return;
		}
	}
	try {
		await octokit.rest.issues.addLabels({ owner, repo, issue_number: issueNumber, labels: [label] });
	} catch (e) {
		console.error('[label] failed to add label:', e);
	}
}
