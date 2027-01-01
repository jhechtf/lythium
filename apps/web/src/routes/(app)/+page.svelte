<script lang="ts">
  import { ChevronDownIcon, ChevronRightIcon, SearchIcon } from 'lucide-svelte';
  import Badge from '#components/badge/badge.svelte';
  import Expandable from '#components/expandable/expandable.svelte';
  import InboxRow from '#components/inboxRow/inboxRow.svelte';
  import {
    hasOwnPRs,
    INBOX_STATUSES,
    inboxHref,
    inboxNoun,
    inboxTotal,
    STATUS_LABELS,
  } from '#lib/inbox.ts';
  import { navigating } from '$app/state';

  let { data } = $props();

  const query = $derived(data.query);
  const inbox = $derived(data.inbox);
  const failure = $derived(data.failure);
  const now = Date.now();
  const filtered = $derived(Boolean(query.status || query.repo || query.q));
  const returnTo = $derived(inboxHref(query, { page: query.page }));
  const showing = $derived(
    inbox === null
      ? 0
      : inbox.group_by === 'none'
        ? inbox.items.length
        : inbox.groups.reduce((n, g) => n + g.items.length, 0),
  );
</script>

<svelte:head>
  <title>Review inbox · Lythium</title>
</svelte:head>

<div class="inbox flex flex-1 min-w-0 flex-col md:flex-row">
  <aside aria-label="Inbox filters">
    {#if inbox}
      <h2 class="side-label">Repositories</h2>
      <ul class="repos">
        <li>
          <a href={inboxHref(query, { repo: null })} aria-current={query.repo ? undefined : 'page'}>
            <span>All repositories</span><span class="count">{inboxTotal(inbox.counts)}</span>
          </a>
        </li>
        {#each inbox.repositories as repo (repo.name)}
          <li>
            <a href={inboxHref(query, { repo: repo.name })} aria-current={query.repo === repo.name ? 'page' : undefined}>
              <span class="truncate">{repo.name}</span><span class="count">{repo.count}</span>
            </a>
          </li>
        {/each}
      </ul>
    {/if}
  </aside>

  <main class="flex-1 min-w-0" aria-busy={navigating.to !== null}>
    <header>
      <div class="title-row">
        <div>
          <h1>Review Inbox</h1>
          <p class="subtitle">Reviews requested of you{inbox && hasOwnPRs(inbox.counts) ? ', and your open pull requests' : ''}</p>
        </div>
        <nav class="segmented" aria-label="Layout">
          <a href={inboxHref(query, { group: 'none' })} aria-current={query.group === 'none' ? 'true' : undefined}>Flat</a>
          <a href={inboxHref(query, { group: 'repository' })} aria-current={query.group === 'repository' ? 'true' : undefined}>Grouped</a>
        </nav>
      </div>

      <div class="filter-row">
        <search>
          <form method="GET" action="/">
            {#if query.status}<input type="hidden" name="status" value={query.status} />{/if}
            {#if query.repo}<input type="hidden" name="repo" value={query.repo} />{/if}
            {#if query.group !== 'none'}<input type="hidden" name="group_by" value={query.group} />{/if}
            <span class="search-field">
              <SearchIcon size="14" aria-hidden="true" />
              <input
                class="search"
                type="search"
                name="q"
                value={query.q}
                maxlength="256"
                placeholder="Search titles, repositories, authors"
                aria-label="Search reviews"
              />
            </span>
            <button type="submit" class="custom search-btn">Search</button>
          </form>
        </search>

        {#if inbox}
          <nav class="chips" aria-label="Review status">
            <a class="chip all" href={inboxHref(query, { status: null })} aria-current={query.status ? undefined : 'true'}>
              All <span>{inboxTotal(inbox.counts)}</span>
            </a>
            {#each INBOX_STATUSES as status (status)}
              <a class="chip {status}" href={inboxHref(query, { status })} aria-current={query.status === status ? 'true' : undefined}>
                {STATUS_LABELS[status]} <span>{inbox.counts.status[status]}</span>
              </a>
            {/each}
          </nav>
          <p class="pending"><strong>{inbox.counts.pending}</strong> {inbox.counts.pending === 1 ? 'review' : 'reviews'} pending</p>
        {/if}
      </div>
    </header>

    {#if failure}
      <div class="notice" role="alert">
        <p>{failure.message}</p>
        {#if failure.kind === 'auth'}
          <a class="action" href="/auth/github/login?redirectTo={encodeURIComponent(returnTo)}">Sign in with GitHub</a>
        {:else if failure.kind === 'invalid'}
          <a class="action" href={inboxHref(query, { q: '' })}>Clear search</a>
        {:else}
          {#if failure.kind === 'rate_limit' && failure.retryAfter}
            <p>Try again in {failure.retryAfter} {failure.retryAfter === 1 ? 'second' : 'seconds'}.</p>
          {/if}
          <a class="action" href={returnTo} data-sveltekit-reload>Retry</a>
        {/if}
      </div>
    {:else if inbox}
      {#if !inbox.complete}
        <div class="notice" role="status">
          This inbox is partial: some {inboxNoun(2, inbox.counts)} were not loaded, so counts may be lower than they really are.
        </div>
      {/if}

      {#if inbox.pagination.total === 0}
        <div class="empty">
          {#if filtered}
            <p><strong>No {inboxNoun(2, inbox.counts)} match these filters.</strong></p>
            <a class="action" href="/">Clear filters</a>
          {:else}
            <p><strong>Your inbox is empty.</strong></p>
            <p>Nobody is waiting on your review.</p>
          {/if}
        </div>
      {:else if showing === 0}
        <div class="empty">
          <p><strong>Page {inbox.pagination.page} is past the last page.</strong></p>
          <a class="action" href={inboxHref(query, { page: 1 })}>Go to page 1</a>
        </div>
      {:else}
        <div class="table">
          <div class="table-head" aria-hidden="true">
            <span>{inbox.group_by === 'none' ? 'Pull request / repository' : 'Pull request / repository group'}</span>
            <span>Status</span><span>Author</span><span>Chat</span><span class="end">Changes</span><span class="end">Requested</span>
          </div>
          {#if inbox.group_by === 'none'}
            <ul>
              {#each inbox.items as item (`${item.repository}#${item.number}`)}
                <InboxRow {item} {now} />
              {/each}
            </ul>
          {:else}
            {#each inbox.groups as group (group.repository)}
              <Expandable open class="group" summaryClasses="group-summary">
                {#snippet header({ open })}
                  {#if open}<ChevronDownIcon size="16" aria-hidden="true" />{:else}<ChevronRightIcon size="16" aria-hidden="true" />{/if}
                  <span class="group-name">{group.repository}</span>
                  <Badge class="group-count">{group.items.length} {inboxNoun(group.items.length, inbox.counts)}<span class="sr-only"> on this page</span></Badge>
                {/snippet}
                <ul>
                  {#each group.items as item (item.number)}
                    <InboxRow {item} {now} showRepository={false} />
                  {/each}
                </ul>
              </Expandable>
            {/each}
          {/if}
        </div>
      {/if}

      {#if inbox.pagination.total > 0}
        <nav class="pagination" aria-label="Pagination">
          <span>
            Page {inbox.pagination.page} of {inbox.pagination.total_pages} · {inbox.pagination.total} {inboxNoun(inbox.pagination.total, inbox.counts)}{filtered ? ' matching' : ''}
          </span>
          <span class="flex gap-3">
            {#if inbox.pagination.page > 1}
              <a class="action" rel="prev" href={inboxHref(query, { page: inbox.pagination.page - 1 })}>Previous</a>
            {/if}
            {#if inbox.pagination.page < inbox.pagination.total_pages}
              <a class="action" rel="next" href={inboxHref(query, { page: inbox.pagination.page + 1 })}>Next</a>
            {/if}
          </span>
        </nav>
      {/if}
    {/if}
  </main>
</div>

<style>
  /*
   * Tailwind 4's palette is oklch and differs slightly from the mock's hex
   * values, so the mock colours are literal hex here.
   * Figma "Review Inbox" (nodes 34:1636 flat, 35:1636 grouped). The mocks are
   * dark only, so the dark half of each light-dark() pair is the mock value;
   * the light half reuses the app's existing zinc/tint tokens (no light mock).
   */
  .inbox {
    --inbox-page-background: light-dark(var(--color-zinc-100), #080b11);
    --inbox-panel-background: light-dark(var(--color-white), #0c0f19);
    --inbox-surface-background: light-dark(var(--color-white), #111625);
    --inbox-raised-background: light-dark(var(--color-zinc-200), #161d30);
    --inbox-border: light-dark(var(--color-zinc-300), #1f293d);
    --inbox-selected-background: light-dark(var(--color-indigo-100), #1e1b4b);
    --inbox-selected-text: light-dark(var(--color-indigo-950), #f3f4f6);
    --inbox-selected-tab-border: #3b4f73;
    --inbox-accent: #6366f1;
    --inbox-row-focus-background: light-dark(var(--color-indigo-50), #15172f);
    --inbox-text: light-dark(var(--color-zinc-900), #f3f4f6);
    --inbox-text-secondary: light-dark(var(--color-zinc-600), #9ca3af);
    --inbox-text-muted: light-dark(var(--color-zinc-500), #6b7280);
    --inbox-status-open-text: light-dark(var(--color-blue-700), #60a5fa);
    --inbox-status-open-background: light-dark(var(--color-blue-50), #131e3f);
    --inbox-status-open-border: light-dark(var(--color-blue-200), #162d6f);
    --inbox-status-approved-text: light-dark(var(--color-emerald-700), #34d399);
    --inbox-status-approved-background: light-dark(var(--color-emerald-50), #10212a);
    --inbox-status-approved-border: light-dark(var(--color-emerald-200), #0d3533);
    --inbox-status-changes-requested-text: light-dark(var(--color-amber-700), #fbbf24);
    --inbox-status-changes-requested-background: light-dark(var(--color-amber-50), #231c2a);
    --inbox-status-changes-requested-border: light-dark(var(--color-amber-200), #3e2422);
    --inbox-row-changes-requested-marker: light-dark(var(--color-amber-400), #302220);
    --inbox-additions-text: light-dark(var(--color-emerald-700), #34d399);
    --inbox-deletions-text: light-dark(var(--color-red-700), #f87171);
    --inbox-grid-columns: minmax(0, 1fr) 10.375rem 9.75rem 4.375rem 6.5rem 6rem;
    background: var(--inbox-page-background);
    color: var(--inbox-text);
  }
  aside {
    width: 100%; padding: 1rem; background: var(--inbox-panel-background);
    border-bottom: 1px solid var(--inbox-border);
    @media (min-width: 48rem) { width: 15rem; flex-shrink: 0; border-bottom: 0; border-right: 1px solid var(--inbox-border); }
  }
  .side-label {
    font-size: var(--text-2xs); font-weight: var(--font-weight-semibold); letter-spacing: 0.04em;
    text-transform: uppercase; color: var(--inbox-text-muted); margin: 0.5rem 0 0.5rem 0.5rem;
  }
  .repos { display: flex; flex-direction: column; gap: 2px; }
  .repos a {
    display: flex; justify-content: space-between; gap: 0.5rem;
    padding: 0.5rem; border-radius: var(--radius-md); font-size: var(--text-sm); color: var(--inbox-text-secondary);
    &:hover { color: var(--inbox-text); }
    &[aria-current='page'] { background: var(--inbox-selected-background); color: var(--inbox-selected-text); font-weight: var(--font-weight-semibold); }
  }
  .count { font-size: var(--text-xs); color: var(--inbox-text-muted); }
  [aria-current='page'] .count { color: var(--inbox-accent); }

  main { padding: 1rem; @media (min-width: 48rem) { padding: 2rem; } }
  header { display: flex; flex-direction: column; gap: 1.5rem; margin-bottom: 1.5rem; }
  .title-row { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: flex-start; justify-content: space-between; }
  h1 { font-size: var(--text-2xl); font-weight: var(--font-weight-bold); line-height: 1.2; }
  .subtitle { font-size: var(--text-ui); color: var(--inbox-text-secondary); margin-top: 0.25rem; }
  .filter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.75rem; }
  .pending { margin-left: auto; font-size: var(--text-ui); color: var(--inbox-text-secondary); strong { color: var(--inbox-text); } }

  a:focus-visible, .search:focus-visible, .search-btn:focus-visible {
    outline: 2px solid var(--inbox-accent); outline-offset: 2px;
  }
  .segmented { display: inline-flex; gap: 2px; padding: 2px; background: var(--inbox-surface-background); border: 1px solid var(--inbox-border); border-radius: var(--radius-md); }
  .segmented a { padding: 0.25rem 0.75rem; font-size: var(--text-ui); color: var(--inbox-text-secondary); border: 1px solid transparent; border-radius: var(--radius-sm); }
  .segmented a[aria-current='true'] { background: var(--inbox-raised-background); border-color: var(--inbox-selected-tab-border); color: var(--inbox-text); font-weight: var(--font-weight-semibold); }

  search { max-width: 100%; }
  search form { display: flex; gap: 0.5rem; }
  .search-field {
    display: flex; align-items: center; gap: 0.5rem; padding-inline: 0.75rem; flex: 0 1 21rem; min-width: 0;
    background: var(--inbox-surface-background); border: 1px solid var(--inbox-border); border-radius: var(--radius-md); color: var(--inbox-text-muted);
    &:focus-within { border-color: var(--inbox-accent); }
  }
  .search { flex: 1; min-width: 0; padding-block: 0.375rem; font-size: var(--text-ui); color: var(--inbox-text); background: transparent; }
  .search:focus-visible { outline: none; }
  .search::placeholder { color: var(--inbox-text-muted); }
  .search-btn {
    padding: 0.375rem 0.75rem; font-size: var(--text-ui); color: var(--inbox-text-secondary); cursor: pointer;
    background: var(--inbox-surface-background); border: 1px solid var(--inbox-border); border-radius: var(--radius-md);
    &:hover { color: var(--inbox-text); border-color: var(--inbox-accent); }
  }

  .chips { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .chip {
    display: inline-flex; gap: 0.375rem; padding: 0.3125rem 0.625rem; border-radius: var(--radius-md); font-size: var(--text-ui); font-weight: var(--font-weight-semibold);
    color: var(--inbox-text-secondary); background: var(--inbox-surface-background); border: 1px solid var(--inbox-border);
    span { font-size: var(--text-2xs); font-weight: var(--font-weight-medium); }
    &.open { color: var(--inbox-status-open-text); background: var(--inbox-status-open-background); border-color: var(--inbox-status-open-border); }
    &.approved { color: var(--inbox-status-approved-text); background: var(--inbox-status-approved-background); border-color: var(--inbox-status-approved-border); }
    &.changes_requested { color: var(--inbox-status-changes-requested-text); background: var(--inbox-status-changes-requested-background); border-color: var(--inbox-status-changes-requested-border); }
    &[aria-current='true'] { box-shadow: 0 0 0 1px var(--inbox-accent); }
    &.all[aria-current='true'] { background: var(--inbox-selected-background); color: var(--inbox-selected-text); border-color: var(--inbox-accent); }
  }

  .table { border: 1px solid var(--inbox-border); border-radius: var(--radius-lg); background: var(--inbox-surface-background); overflow: hidden; }
  .table-head {
    display: none; padding: 0.625rem 1rem; background: var(--inbox-panel-background); border-bottom: 1px solid var(--inbox-border);
    font-size: var(--text-2xs); font-weight: var(--font-weight-semibold); letter-spacing: 0.04em; text-transform: uppercase; color: var(--inbox-text-muted);
    @media (min-width: 75rem) {
      display: grid; grid-template-columns: var(--inbox-grid-columns);
    }
    .end { text-align: right; }
  }
  :global(.group:not(:first-of-type)) { border-top: 1px solid var(--inbox-border); }
  :global(.group-summary) {
    display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 1rem;
    background: var(--inbox-raised-background); border-bottom: 1px solid var(--inbox-border); color: var(--inbox-text);
    &:focus-visible { outline: 2px solid var(--inbox-accent); outline-offset: -2px; }
  }
  .group-name { font-size: var(--text-sm); font-weight: var(--font-weight-semibold); }
  :global(.group-count) {
    --background-color: var(--inbox-surface-background); --text-color: var(--inbox-text-secondary);
    padding: 0.125rem 0.5rem; border: 1px solid var(--inbox-border); font-family: var(--font-mono); font-weight: var(--font-weight-normal);
  }

  .notice, .empty { margin-bottom: 1rem; padding: 1rem; border-radius: var(--radius-lg); display: flex; flex-direction: column; gap: 0.5rem; align-items: flex-start; border: 1px solid var(--inbox-border); background: var(--inbox-surface-background); }
  .notice { color: var(--inbox-status-changes-requested-text); background: var(--inbox-status-changes-requested-background); border-color: var(--inbox-status-changes-requested-border); }
  .empty { text-align: center; align-items: center; color: var(--inbox-text-secondary); }
  .action { text-decoration: underline; font-weight: var(--font-weight-semibold); }
  .pagination { padding-block: 1rem; display: flex; align-items: center; justify-content: space-between; font-size: var(--text-ui); color: var(--inbox-text-secondary); }
</style>
