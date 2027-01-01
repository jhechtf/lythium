import type {
  PRChecksResponse,
  PRDetailsResponse,
  ReviewProgressResponse,
  StackDiffResponse,
  StackSummaryResponse,
} from '@lythium/api/types';
import { error } from '@sveltejs/kit';
import { parseStackParam } from '#lib/review/stackNav.ts';
import { expireSession, requireToken } from '#lib/server/session.ts';
import { dev } from '$app/env';
import { API_URL } from '$app/env/private';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies, url, fetch }) => {
  // Before anything else: a signed-out visit never reaches the API.
  const token = requireToken(cookies, url);

  const { owner, repo, number } = params;

  const base = `${API_URL}/repos/github/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pr/${encodeURIComponent(number)}`;
  const init = { headers: { Authorization: `Bearer ${token}` } };

  // The side panel is extra: it streams in, and a failure leaves a
  // gap there instead of failing the page. Started before the diff, the
  // slowest request, so they run side by side.
  const optional = async <T>(path: string): Promise<T | null> => {
    try {
      const res = await fetch(`${base}${path}`, init);
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };

  const details = optional<PRDetailsResponse>('');
  const checks = optional<PRChecksResponse>('/checks');
  // The whole stack; `/diff` only walks down to the PRs below this one.
  const stackSummary = optional<StackSummaryResponse>('/stack');
  // The reviewer's Viewed marks, read once so viewed files start collapsed.
  // Without them the diff still loads, just without marks.
  const progress = optional<ReviewProgressResponse>('/progress');

  let res: Response;
  try {
    res = await fetch(`${base}/diff`, init);
  } catch {
    error(502, 'Failed to load diff data');
  }

  if (!res.ok) {
    // The API answers 401 only when GitHub rejects the token itself.
    if (res.status === 401) expireSession(cookies, url, !dev);
    if (res.status === 403)
      error(403, 'GitHub denied access to this pull request.');
    // One message for every 404: GitHub uses it for a missing PR, a repo the
    // token can't see and a repo without the App, and the page must not
    // reveal which (see +error.svelte).
    if (res.status === 404) error(404, 'Pull request not found');
    if (res.status === 429)
      error(429, 'GitHub rate limit hit — try again later');
    error(502, 'Failed to load diff data');
  }

  const data: StackDiffResponse = await res.json();
  const current = parseInt(number, 10);

  return {
    owner,
    repo,
    number: current,
    stack: data.stack,
    // The PRs `ly submit` sent, bottom to top: links only, never access.
    submittedStack: parseStackParam(url.searchParams.get('stack'), current),
    details,
    checks,
    stackSummary,
    progress: viewedMarks(await progress),
  };
};

/** Only what the page needs from progress: whose head it is and what's viewed. */
function viewedMarks(
  p: ReviewProgressResponse | null,
): { headSha: string; viewedPaths: string[] } | null {
  if (typeof p?.headSha !== 'string' || !Array.isArray(p.files?.viewedPaths)) {
    return null;
  }
  return {
    headSha: p.headSha,
    viewedPaths: p.files.viewedPaths.filter((x) => typeof x === 'string'),
  };
}
