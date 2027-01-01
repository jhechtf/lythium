import type {
  PRChecksResponse,
  PRDetailsResponse,
  StackSummaryResponse,
} from '@lythium/api/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import { stackSummary } from '../stackSection/stackSection.testdata.ts';
import PrInfoPanel from './prInfoPanel.svelte';

const ref = (name: string) => ({ ref: name, sha: 'abc', label: name });

const details: PRDetailsResponse = {
  number: 8,
  title: 'Refactor auth',
  body: null,
  body_html: null,
  html_url: 'https://github.com/acme/web/pull/8',
  state: 'open',
  author: 'octocat',
  head: ref('feat/auth'),
  base: ref('main'),
  labels: [],
  reviewers: [{ login: 'hubot', state: 'changes_requested' }],
  stats: { files_changed: 1, additions: 1, deletions: 1 },
  latest_commit: null,
  parent_pr: null,
  merge: {
    mergeable: false,
    blocked_by: [{ reason: 'conflicts' }, { reason: 'blocked_by_parent' }],
  },
};

const checks: PRChecksResponse = {
  state: 'failed',
  counts: { passed: 0, running: 0, failed: 1, skipped: 0 },
  total: 1,
  truncated: false,
  build: {
    sha: 'abc',
    short_sha: 'abc',
    started_at: null,
    completed_at: null,
  },
  checks: [
    {
      name: 'unit tests',
      source: 'check_run',
      status: 'completed',
      conclusion: 'failure',
      state: 'failed',
      started_at: null,
      completed_at: null,
      duration_seconds: null,
      url: 'https://ci.test/1',
    },
  ],
};

const show = (
  pr: PRDetailsResponse | null = details,
  ci: PRChecksResponse | null = checks,
  stack: StackSummaryResponse | null = stackSummary([8], 8),
) =>
  render(PrInfoPanel, {
    details: Promise.resolve(pr),
    checks: Promise.resolve(ci),
    stack: Promise.resolve(stack),
    stackHref,
  });

const stackHref = (n: number) => `/pr/acme/web/${n}`;

const text = (value: string) => page.getByText(value, { exact: true });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const pending = () => {
  const pr = deferred<PRDetailsResponse | null>();
  const ci = deferred<PRChecksResponse | null>();
  render(PrInfoPanel, {
    details: pr.promise,
    checks: ci.promise,
    stack: Promise.resolve(stackSummary([8], 8)),
    stackHref,
  });
  return { pr, ci };
};

const skeletons = () => document.querySelectorAll('aside .skeleton');

// The panel is hidden on narrow screens.
beforeEach(() => page.viewport(1280, 800));

describe('PrInfoPanel', () => {
  it('shows state, merge blockers, reviewers and checks', async () => {
    await show();
    for (const value of [
      'Open',
      'Merge conflicts',
      'The PR below it in the stack is not merged',
      'hubot',
      'Changes requested',
      'CI failed',
    ]) {
      await expect.element(text(value)).toBeVisible();
    }
    await expect
      .element(page.getByRole('link', { name: 'unit tests' }))
      .toHaveAttribute('href', 'https://ci.test/1');
  });

  it('never links a check to a script URL', async () => {
    const url = 'javascript:alert(1)';
    await show(details, { ...checks, checks: [{ ...checks.checks[0], url }] });
    await expect.element(text('unit tests')).toBeVisible();
    expect(document.querySelector('aside a')).toBeNull();
  });

  it('says when nothing blocks the merge', async () => {
    await show({ ...details, merge: { mergeable: true, blocked_by: [] } });
    await expect.element(text('Ready to merge')).toBeVisible();
  });

  it('still shows one half when the other fails to load', async () => {
    await show(null, checks);
    await expect.element(text('PR info could not be loaded.')).toBeVisible();
    await expect.element(text('CI failed')).toBeVisible();
  });

  it('shows skeletons with loading text while both halves load', async () => {
    pending();
    await expect.element(text('Loading PR info…')).toBeInTheDocument();
    await expect.element(text('Loading checks…')).toBeInTheDocument();
    const statuses = page.getByRole('status').elements();
    expect(statuses.map((el) => el.textContent)).toEqual([
      'Loading PR info…',
      'Loading checks…',
    ]);
    expect(skeletons().length).toBeGreaterThan(0);
    for (const bar of skeletons()) {
      expect(bar.closest('[aria-hidden="true"]')).not.toBeNull();
    }
    expect(document.body.textContent).not.toContain('could not be loaded');
  });

  it('shows each half as soon as it resolves', async () => {
    const { pr, ci } = pending();
    ci.resolve(checks);
    await expect.element(text('CI failed')).toBeVisible();
    await expect.element(text('Loading PR info…')).toBeInTheDocument();
    await expect.element(text('Loading checks…')).not.toBeInTheDocument();

    pr.resolve(details);
    await expect.element(text('hubot')).toBeVisible();
    await expect.element(text('Loading PR info…')).not.toBeInTheDocument();
    expect(skeletons()).toHaveLength(0);
  });

  it('says when either half fails, without leaving skeletons behind', async () => {
    const { pr, ci } = pending();
    pr.resolve(null);
    await expect.element(text('PR info could not be loaded.')).toBeVisible();
    await expect.element(text('Loading checks…')).toBeInTheDocument();
    ci.resolve(null);
    await expect.element(text('Checks could not be loaded.')).toBeVisible();
    expect(skeletons()).toHaveLength(0);
  });

  it('collapses and expands while loading', async () => {
    const { pr } = pending();
    await page.getByRole('button', { name: 'Collapse PR info' }).click();
    await expect.element(text('Loading PR info…')).not.toBeInTheDocument();
    pr.resolve(details);
    await page.getByRole('button', { name: 'PR info' }).click();
    await expect.element(text('hubot')).toBeVisible();
  });

  it('shows its shortcut and can be opened and closed from outside', async () => {
    const screen = await render(PrInfoPanel, {
      details: Promise.resolve(details),
      checks: Promise.resolve(checks),
      stack: Promise.resolve(stackSummary([8], 8)),
      stackHref,
      open: false,
      shortcut: 'Shift+I',
      keyshortcuts: 'Shift+I',
    });
    const reopen = page.getByRole('button', { name: 'PR info' });
    await expect.element(reopen).toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(reopen)
      .toHaveAttribute('aria-keyshortcuts', 'Shift+I');
    await expect.element(text('hubot')).not.toBeInTheDocument();
    await screen.rerender({ open: true });
    await expect.element(text('hubot')).toBeVisible();
    const collapse = page.getByRole('button', { name: 'Collapse PR info' });
    await expect.element(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(collapse.getByText('Shift+I', { exact: true }))
      .toBeVisible();
  });

  it('lists the stack between the summary and the merge status', async () => {
    await show(details, checks, stackSummary([7, 8, 9], 8));
    await expect
      .element(page.getByRole('link', { name: /^#9 / }))
      .toHaveAttribute('href', '/pr/acme/web/9');
    const headings = page.getByRole('heading').elements();
    expect(headings.slice(0, 3).map((h) => h.textContent?.trim())).toEqual([
      'PR summary',
      'Stack',
      'Merge',
    ]);
  });

  it('has no stack section for a PR that stands alone', async () => {
    await show();
    await expect.element(text('hubot')).toBeVisible();
    await expect.element(text('Stack')).not.toBeInTheDocument();
  });

  it('still shows the rest when the stack fails to load', async () => {
    await show(details, checks, null);
    await expect.element(text('Stack could not be loaded.')).toBeVisible();
    await expect.element(text('hubot')).toBeVisible();
    await expect.element(text('CI failed')).toBeVisible();
  });

  it('collapses and expands', async () => {
    await show();
    await page.getByRole('button', { name: 'Collapse PR info' }).click();
    await expect.element(text('hubot')).not.toBeInTheDocument();
    await page.getByRole('button', { name: 'PR info' }).click();
    await expect.element(text('hubot')).toBeVisible();
  });
});
