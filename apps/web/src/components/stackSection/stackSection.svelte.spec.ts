import type { StackSummaryResponse } from '@lythium/api/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../app.css';
import StackSection from './stackSection.svelte';
import { stackSummary } from './stackSection.testdata.ts';

const show = (summary: StackSummaryResponse) =>
  render(StackSection, { summary, href: (n: number) => `/pr/acme/web/${n}` });

const links = () =>
  page
    .getByRole('link')
    .elements()
    .map((a) => a.getAttribute('href'));

const current = () =>
  [...document.querySelectorAll('[aria-current="page"]')].map((a) =>
    a.getAttribute('href'),
  );

const copyButton = () =>
  page.getByRole('button', { name: 'Manage stack in CLI' });

const clipboard = (write: (text: string) => Promise<void>) =>
  vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(write);

afterEach(() => vi.restoreAllMocks());

describe('StackSection', () => {
  it.each([
    ['bottom', 1],
    ['middle', 2],
    ['top', 3],
  ])('links every PR and marks the current one, from the %s', async (_, n) => {
    await show(stackSummary([1, 2, 3], n));
    await expect
      .element(page.getByRole('link', { name: /^#1 / }))
      .toBeVisible();
    expect(links()).toEqual([
      '/pr/acme/web/1',
      '/pr/acme/web/2',
      '/pr/acme/web/3',
    ]);
    expect(current()).toEqual([`/pr/acme/web/${n}`]);
  });

  it("shows each PR's title, size, review and checks, and the trunk", async () => {
    await show(
      stackSummary([1, 2], 2, {
        1: { review_state: 'changes_requested', checks_state: 'failed' },
      }),
    );
    await expect
      .element(page.getByRole('link', { name: /^#1 / }))
      .toHaveAccessibleName(
        '#1 Base Change 1 +64 −8 Changes requested CI failed',
      );
    await expect.element(page.getByText('main', { exact: true })).toBeVisible();
  });

  it('names the parent only where the stack forks', async () => {
    await show(stackSummary([1, 2, 3], 1, { 3: { parent: 1 } }));
    await expect
      .element(page.getByRole('link', { name: /^#3 .*on #1 ·/ }))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', { name: /^#2 / }))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', { name: /^#2 .*on #/ }))
      .not.toBeInTheDocument();
  });

  it('says when the stack is cut short, and claims no root', async () => {
    await show({ ...stackSummary([1, 2], 2), truncated: true });
    await expect.element(page.getByText(/too long to list/)).toBeVisible();
    await expect.element(page.getByText(/2\+/)).toBeVisible();
    await expect.element(page.getByText(/root/)).not.toBeInTheDocument();
  });

  it('collapses and expands with the keyboard', async () => {
    await show(stackSummary([1, 2], 2));
    const toggle = page.getByRole('button', { name: 'Collapse stack' });
    (toggle.element() as HTMLElement).focus();
    await expect.element(toggle).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('button', { name: 'Show stack' }))
      .toHaveAttribute('aria-expanded', 'false');
    expect(page.getByRole('link').elements()).toHaveLength(0);
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('link', { name: /^#1 / }))
      .toBeVisible();
    await userEvent.tab();
    await expect
      .element(page.getByRole('link', { name: /^#1 / }))
      .toHaveFocus();
  });

  it('copies the command that checks out the current branch', async () => {
    const write = clipboard(async () => {});
    await show(stackSummary([1, 2], 2));
    await copyButton().click();
    expect(write).toHaveBeenCalledWith('ly checkout feat/2');
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('Copied ly checkout feat/2');
  });

  it('shows the command when the clipboard is unavailable', async () => {
    clipboard(async () => {
      throw new Error('denied');
    });
    await show(stackSummary([1, 2], 2));
    await copyButton().click();
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent("Couldn't copy. Run ly checkout feat/2");
  });

  it('offers no command for a branch name a shell could run', async () => {
    await show(stackSummary([1, 2], 2, { 2: { head_ref: 'a;$(id)' } }));
    await expect
      .element(page.getByRole('link', { name: /^#2 / }))
      .toBeVisible();
    await expect.element(copyButton()).not.toBeInTheDocument();
  });
});
