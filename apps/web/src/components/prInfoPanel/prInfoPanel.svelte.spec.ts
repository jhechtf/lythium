import type { PRChecksResponse, PRDetailsResponse } from '@lythium/api/types';
import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import PrInfoPanel from './prInfoPanel.svelte';

const ref = (name: string) => ({ ref: name, sha: 'abc', label: name });

const details: PRDetailsResponse = {
  number: 8,
  title: 'Refactor auth',
  body: null,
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
) =>
  render(PrInfoPanel, {
    details: Promise.resolve(pr),
    checks: Promise.resolve(ci),
  });

const text = (value: string) => page.getByText(value, { exact: true });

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

  it('collapses and expands', async () => {
    await show();
    await page.getByRole('button', { name: 'Collapse PR info' }).click();
    await expect.element(text('hubot')).not.toBeInTheDocument();
    await page.getByRole('button', { name: 'PR info' }).click();
    await expect.element(text('hubot')).toBeVisible();
  });
});
