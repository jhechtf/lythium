<script lang="ts">
  import {
    getFormatForAria,
    getFormatForDisplay,
  } from '@tanstack/svelte-hotkeys';
  import { SearchIcon } from 'lucide-svelte';
  import { untrack } from 'svelte';
  import Command from '#components/command/command.svelte';
  import DescriptionDrawer from '#components/descriptionDrawer/descriptionDrawer.svelte';
  import DescriptionPreview from '#components/descriptionPreview/descriptionPreview.svelte';
  import DiffStats from '#components/diffStats/diffStats.svelte';
  import FinishReview from '#components/finishReview/finishReview.svelte';
  import GuidedReview from '#components/guidedReview/guidedReview.svelte';
  import PrInfoPanel from '#components/prInfoPanel/prInfoPanel.svelte';
  import ProgressIndicator from '#components/progressIndicator/progressIndicator.svelte';
  import ReviewHotkeys from '#components/reviewHotkeys/reviewHotkeys.svelte';
  import ShortcutHelp from '#components/shortcutHelp/shortcutHelp.svelte';
  import ShortcutHints, {
    type ShortcutHint,
  } from '#components/shortcutHints/shortcutHints.svelte';
  import { type AppHotkeyId, appHotkeys } from '#lib/hotkeys/appHotkeys.ts';
  import { contextBase, createContextApi } from '#lib/review/contextApi.ts';
  import { type Description, readDescription } from '#lib/review/description.ts';
  import { diffTotals } from '#lib/review/fileTree.ts';
  import { GroupingEditor } from '#lib/review/groupingEditor.svelte.ts';
  import { createGuidedApi, guidedBase } from '#lib/review/guidedApi.ts';
  import { GuidedReviewState } from '#lib/review/guidedReview.svelte.ts';
  import {
    ReviewNavigator,
    setReviewNavigator,
  } from '#lib/review/reviewNavigator.svelte.ts';
  import { prHref } from '#lib/review/stackNav.ts';
  import { topEdge } from '#lib/topEdge.ts';

  let { data } = $props();

  // Keyboard navigation (LYT-126). The views below register their cards; the
  // cursor belongs to one PR, so another PR starts it over.
  const navigator = new ReviewNavigator();
  setReviewNavigator(navigator);
  $effect(() => () => navigator.dispose());
  $effect(() => {
    void [data.owner, data.repo, data.number];
    untrack(() => navigator.reset());
  });

  let infoOpen = $state(true);
  let stackOpen = $state(true);
  let helpOpen = $state(false);
  // The command palette's shortcut only works on this page (LYT-129).
  let paletteOpen = $state(false);

  const formatForDisplay = getFormatForDisplay();
  const formatForAria = getFormatForAria();
  const keys = (id: AppHotkeyId) =>
    formatForDisplay(appHotkeys[id].defaultHotkey);

  // Not every browser focuses a clicked button, so remember what to go back to
  // once the palette closes, however it closes.
  let paletteOpener: HTMLElement | null = null;
  function openPalette(event: MouseEvent & { currentTarget: HTMLElement }) {
    paletteOpener = event.currentTarget;
    paletteOpen = true;
  }
  $effect(() => {
    if (paletteOpen || !paletteOpener) return;
    paletteOpener.focus({ preventScroll: true });
    paletteOpener = null;
  });
  const hints: ShortcutHint[] = $derived([
    {
      keys: `${keys('review.nextFile')} / ${keys('review.previousFile')}`,
      label: 'Navigate files',
    },
    {
      keys: `${keys('review.previousLine')} / ${keys('review.nextLine')}`,
      label: 'Move between lines',
    },
    { keys: keys('review.open'), label: 'Open / expand' },
    { keys: keys('review.back'), label: 'Return / close' },
    { keys: keys('review.help'), label: 'All shortcuts' },
  ]);
  const shortcuts: ShortcutHint[] = $derived([
    { keys: keys('review.nextFile'), label: 'Next file' },
    { keys: keys('review.previousFile'), label: 'Previous file' },
    { keys: keys('review.nextLine'), label: 'Next line in the file' },
    { keys: keys('review.previousLine'), label: 'Previous line in the file' },
    {
      keys: keys('review.open'),
      label: 'Open the file, step into its lines, or comment on the line',
    },
    {
      keys: keys('review.back'),
      label: 'Leave the line, close the file, or go back',
    },
    { keys: keys('review.togglePrInfo'), label: 'Show or hide PR info' },
    { keys: keys('palette.open'), label: 'Open the command palette' },
    { keys: keys('review.help'), label: 'Show all shortcuts' },
  ]);

  // The stack runs bottom to top and ends at the requested PR.
  const item = $derived(
    data.stack.find(({ pr }) => pr.number === data.number),
  );
  const heading = $derived(
    `PR #${data.number}${item ? ` - ${item.pr.title}` : ''}`,
  );
  const files = $derived(item?.diff.files ?? []);
  const totals = $derived(diffTotals(files));

  // Marks belong to one head sha. If the diff shows another (a push landed
  // between the two requests), marks would land on code that isn't shown.
  const marksMatch = $derived(
    !!data.progress &&
      data.progress.headSha.toLowerCase() === item?.pr.head.sha.toLowerCase(),
  );
  const viewed = $derived(
    data.progress && marksMatch
      ? { paths: data.progress.viewedPaths, save: saveViewed }
      : undefined,
  );
  const viewedNotice = $derived(
    files.length === 0 || marksMatch
      ? undefined
      : data.progress
        ? 'This pull request changed since the diff loaded. Reload to mark files as viewed.'
        : 'Viewed marks are unavailable right now.',
  );

  async function saveViewed(path: string, viewed: boolean) {
    const res = await fetch(
      `/pr/${encodeURIComponent(data.owner)}/${encodeURIComponent(data.repo)}/${data.number}/viewed`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, viewed }),
      },
    );
    if (!res.ok) throw new Error(`Saving the viewed mark failed (${res.status})`);
  }

  // Unchanged files for context, read at the head the diff shows.
  const contextFiles = $derived(
    item
      ? {
          api: createContextApi(contextBase(data.owner, data.repo, data.number)),
          headSha: item.pr.head.sha,
        }
      : undefined,
  );

  // Guided review for this PR at the head the diff was read at; a new PR or
  // head starts over.
  const review = $derived(
    new GuidedReviewState(
      createGuidedApi(guidedBase(data.owner, data.repo, data.number)),
      item?.pr.head.sha ?? '',
    ),
  );
  // The grouping panels' state (preview, picks) belongs to the same review.
  const grouping = $derived(new GroupingEditor(review));
  $effect(() => {
    const current = review;
    // Loading reads its own state; only a new `review` should load again.
    untrack(() => current.load());
  });

  const groupProgress = $derived.by(() => {
    const groups = review.groups;
    if (groups.state !== 'ready' || groups.data.groups.length === 0) return null;
    if (review.progress.state !== 'ready') return null;
    const ids = new Set(groups.data.groups.map((g) => g.id));
    return {
      total: ids.size,
      reviewed: review.reviewedIds.filter((id) => ids.has(id)).length,
    };
  });
  // For the read-only "no walkthrough" note; it waits for the details.
  let author = $state<string | null>(null);
  let description = $state.raw<Description | null>(null);
  let descriptionState = $state<'loading' | 'ready' | 'failed'>('loading');
  let descriptionOpen = $state(false);
  $effect(() => {
    const details = data.details;
    author = null;
    description = null;
    descriptionState = 'loading';
    descriptionOpen = false;
    let current = true;
    details.then((d) => {
      if (!current) return;
      author = d?.author ?? null;
      description = d && readDescription(d.body_html, d.html_url);
      descriptionState = d ? 'ready' : 'failed';
    });
    return () => {
      current = false;
    };
  });

  // The title row stays at the top; everything else that sticks goes below it.
  // The exact height: offsetHeight rounds, which leaves a hairline gap.
  let headBox = $state<ResizeObserverSize[]>();
  const headHeight = $derived(headBox?.[0]?.blockSize ?? 0);
  let previewPast = $state(false);

  // Not every browser focuses a clicked button, so remember what to go back to.
  let descriptionOpener: HTMLElement | null = null;
  function openDescription(event: MouseEvent & { currentTarget: HTMLElement }) {
    descriptionOpener = event.currentTarget;
    descriptionOpen = true;
  }

  // Where this PR sits in the stack `ly submit` linked, bottom to top.
  const submitted = $derived(data.submittedStack ?? null);
  const position = $derived(submitted ? submitted.indexOf(data.number) : -1);
  const href = (n: number) => prHref(data.owner, data.repo, n, submitted);

  const pendingCount = $derived(
    review.comments.state === 'ready'
      ? (review.comments.data.pendingReview?.commentCount ?? 0)
      : null,
  );
</script>

<svelte:head>
  <title>
    {item ? `${item.pr.title} · ` : ''}{data.owner}/{data.repo}
    #{data.number}
  </title>
</svelte:head>

<div class="page" style:--sticky-top="{headHeight}px">
  <div class="head" bind:borderBoxSize={headBox}>
    <!-- Figma "top-bar" (node 21:460). -->
    <header class="top-bar">
      <h1>{heading}</h1>
      {#if description && previewPast}
        <!-- Figma "Open description" (node 186:4118). -->
        <button
          type="button"
          class="custom open-description"
          aria-haspopup="dialog"
          onclick={openDescription}
        >
          Description
        </button>
      {/if}
      <p class="stats">
        {files.length}
        {files.length === 1 ? 'file' : 'files'}
        changed
        <DiffStats {...totals} />
      </p>
      {#if item}
        <a href={item.pr.html_url} target="_blank" rel="noreferrer">
          View on GitHub
        </a>
      {/if}
      <div class="actions">
        {#if groupProgress}
          <ProgressIndicator {...groupProgress} />
        {/if}
        <!-- Figma "Command search" (node 98:5284). -->
        <button
          type="button"
          class="custom search-jump"
          aria-haspopup="dialog"
          aria-keyshortcuts={formatForAria(
            appHotkeys['palette.open'].defaultHotkey,
          )}
          onclick={openPalette}
        >
          <SearchIcon size={12} aria-hidden="true" />
          Search &amp; jump
          <kbd aria-hidden="true">{keys('palette.open')}</kbd>
        </button>
        <FinishReview
          {pendingCount}
          onsubmit={(req) => review.finish(req)}
        />
      </div>
    </header>

    <ShortcutHints {hints} focus={navigator.focus} />
  </div>
  <ShortcutHelp bind:open={helpOpen} {shortcuts} />
  <Command bind:show={paletteOpen} />
  <ReviewHotkeys
    {navigator}
    onhelp={() => {
      helpOpen = true;
    }}
    ontoggleinfo={() => {
      infoOpen = !infoOpen;
    }}
  />

  {#if submitted && position >= 0}
    <nav class="stack" aria-label="Submitted stack">
      <span>PR {position + 1} of {submitted.length} in this stack</span>
      <ol>
        {#each submitted as n (n)}
          <li>
            <a
              href={href(n)}
              aria-current={n === data.number ? 'page' : undefined}
            >
              #{n}
            </a>
          </li>
        {/each}
      </ol>
      <span class="step">
        {#if position > 0}
          <a href={href(submitted[position - 1])} rel="prev">← Previous</a>
        {/if}
        {#if position < submitted.length - 1}
          <a href={href(submitted[position + 1])} rel="next">Next →</a>
        {/if}
      </span>
    </nav>
  {:else if data.stack.length > 1}
    <nav class="stack" aria-label="Stack">
      <span>Stack</span>
      <ol>
        {#each data.stack as { pr } (pr.number)}
          <li>
            <a
              href={href(pr.number)}
              title={pr.title}
              aria-current={pr.number === data.number ? 'page' : undefined}
            >
              #{pr.number} <span class="branch">{pr.head.ref}</span>
            </a>
          </li>
        {/each}
      </ol>
    </nav>
  {/if}

  <div
    {@attach topEdge(headHeight, ({ past }) => {
      previewPast = past;
    })}
  >
    <DescriptionPreview
      {description}
      state={descriptionState}
      onopen={openDescription}
    />
  </div>
  {#if description}
    <DescriptionDrawer
      bind:open={descriptionOpen}
      title={heading}
      html={description.html}
      onclose={() => descriptionOpener?.focus({ preventScroll: true })}
    />
  {/if}

  <!-- Filter, selection and open files belong to one PR; start fresh on another. -->
  {#key data.number}
    <div class="layout">
      <GuidedReview
        {files}
        {review}
        {viewed}
        {viewedNotice}
        {contextFiles}
        {grouping}
        {author}
        stickyTop={headHeight}
        dismissScope="{data.owner}/{data.repo}#{data.number}"
      />
      <PrInfoPanel
        details={data.details}
        checks={data.checks}
        stack={data.stackSummary}
        stackHref={href}
        bind:stackOpen
        bind:open={infoOpen}
        shortcut={keys('review.togglePrInfo')}
        keyshortcuts={appHotkeys['review.togglePrInfo'].defaultHotkey}
      />
    </div>
  {/key}
</div>

<style>
  @reference "#app.css";

  .page {
    --border: var(--color-card-border-token);
    --muted: var(--color-muted-token);
    --text: var(--color-on-card-token);
    --link: var(--color-link-token);

    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
  }

  .layout {
    display: flex;
    flex: 1 1 0;
    min-width: 0;
  }

  .head {
    position: sticky;
    top: 0;
    /* Above the review bar and file headers, which stick below it. */
    z-index: 10;
  }

  .open-description {
    padding: --spacing(1.5) --spacing(3);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-canvas-token);
    font-size: var(--text-ui);
    font-weight: var(--font-weight-semibold);
    line-height: normal;
    cursor: pointer;

    &:hover {
      background-color: var(--color-selected-token);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .search-jump {
    display: inline-flex;
    align-items: center;
    gap: --spacing(1.5);
    padding: --spacing(1.5);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-palette-token);
    color: var(--color-secondary-token);
    font-size: var(--text-xs);
    line-height: normal;
    white-space: nowrap;
    cursor: pointer;

    &:hover {
      background-color: var(--color-selected-token);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }

    & kbd {
      color: var(--color-muted-token);
      font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: var(--text-xs);
    }
  }

  .top-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    min-height: 64px;
    padding: 8px 24px;
    border-bottom: 1px solid var(--border);
    background-color: var(--color-card-token);
    color: var(--text);

    & a {
      margin-left: auto;
      color: var(--link);
      font-size: var(--text-ui);
    }
  }

  .actions {
    display: flex;
    align-items: center;
    gap: --spacing(4);
  }

  h1 {
    min-width: 0;
    font-size: var(--text-base);
    font-weight: var(--font-weight-bold);
    overflow-wrap: anywhere;
  }

  .stats {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-ui);
    white-space: nowrap;
  }

  .stack {
    display: flex;
    gap: 12px;
    padding: 6px 24px;
    border-bottom: 1px solid var(--border);
    background-color: light-dark(#f8fafc, #161b22);
    color: var(--muted);
    font-size: var(--text-xs);

    & ol {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 8px;
    }

    & li:not(:last-child)::after {
      margin-left: 8px;
      content: '→' / '';
    }

    & a[aria-current] {
      color: var(--text);
      font-weight: var(--font-weight-semibold);
    }
  }

  .step {
    display: flex;
    gap: 12px;
    margin-left: auto;

    & a {
      color: var(--link);
    }
  }

  .branch {
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }
</style>
