<script lang="ts" module>
  import type { DiffFile } from '@lythium/api/types';
  import type { ReviewWorkspaceProps } from '#components/reviewWorkspace/reviewWorkspace.svelte';
  import type {
    GroupingEditor,
    GroupingMode,
  } from '#lib/review/groupingEditor.svelte.ts';
  import type { GuidedReviewState } from '#lib/review/guidedReview.svelte.ts';

  export type GuidedReviewProps = {
    /** Every file the PR changes. */
    files: DiffFile[];
    review: GuidedReviewState;
    /** Viewed marks for the all-files view; see ReviewWorkspace. */
    viewed?: ReviewWorkspaceProps['viewed'];
    viewedNotice?: ReviewWorkspaceProps['viewedNotice'];
    /** Unchanged files for the all-files view; see ReviewWorkspace. */
    contextFiles?: ReviewWorkspaceProps['contextFiles'];
    /** Guided and manual grouping panels. Without it, groups can't be changed here. */
    grouping?: GroupingEditor;
    /** GitHub login of the PR's author, for the read-only explanation. */
    author?: string | null;
    /**
     * Names this PR (say `owner/repo#7`) so dismissing the walkthrough
     * invitation is remembered for it, at the current head only. Without it,
     * dismissing lasts until the page reloads.
     */
    dismissScope?: string;
    /** See ReviewWorkspace. */
    stickyTop?: number;
  };

  const UNASSIGNED = 'unassigned';
  const INVITE_DISMISSED = 'lythium:guided-invite-dismissed:';

  function storedDismissal(key: string): boolean {
    try {
      return globalThis.localStorage?.getItem(INVITE_DISMISSED + key) === '1';
    } catch {
      return false;
    }
  }

  /** Said after each sidebar file, so the status isn't only its color. */
  const fileStatusText = {
    reviewed: 'Reviewed',
    current: 'Current',
    pending: 'Pending',
  } as const;

  function storeDismissal(key: string) {
    try {
      globalThis.localStorage?.setItem(INVITE_DISMISSED + key, '1');
    } catch {
      // Private mode or storage off: dismissed until the page reloads.
    }
  }
</script>

<script lang="ts">
  import { XIcon } from 'lucide-svelte';
  import { tick } from 'svelte';
  import Alert from '#components/alert/alert.svelte';
  import Button from '#components/button/button.svelte';
  import GroupFileCard from '#components/groupFileCard/groupFileCard.svelte';
  import GroupingPanel from '#components/groupingPanel/groupingPanel.svelte';
  import ReviewWorkspace from '#components/reviewWorkspace/reviewWorkspace.svelte';
  import SidebarItem from '#components/sidebarItem/sidebarItem.svelte';
  import Skeleton from '#components/skeleton/skeleton.svelte';
  import {
    firstGroupToReview,
    type GroupEntry,
    type GroupStatus,
    groupEntries,
    groupStatus,
    nextGroupToReview,
    orderedGroups,
    unassignedEntries,
  } from '#lib/review/guided.ts';
  import { keepInPlace } from '#lib/review/keepInPlace.ts';
  import { getReviewNavigator } from '#lib/review/reviewNavigator.svelte.ts';

  let {
    files,
    review,
    viewed,
    viewedNotice,
    contextFiles,
    grouping,
    author = null,
    dismissScope,
    stickyTop,
  }: GuidedReviewProps = $props();

  /** The grouping panels replace the review until closed. */
  let editing = $state(false);

  function editGroups() {
    editing = true;
  }

  /** Opens the grouping panels on one mode; AI only runs when asked there. */
  function startGrouping(mode: GroupingMode) {
    if (!grouping) return;
    grouping.mode = mode;
    editing = true;
  }

  function doneEditing() {
    editing = false;
    view = 'groups';
    picked = null;
  }

  /** `files` shows the file-tree view even when the PR has groups. */
  let view = $state<'groups' | 'files'>('groups');
  let picked = $state<number | typeof UNASSIGNED | null>(null);
  let groupsAlertClosed = $state(false);
  /** Retrying failed groups keeps the file tree on screen meanwhile. */
  let retryingGroups = $state(false);
  let main: HTMLElement | undefined = $state();

  const data = $derived(
    review.groups.state === 'ready' ? review.groups.data : null,
  );
  const groups = $derived(data ? orderedGroups(data.groups) : []);
  const unassigned = $derived(
    data ? unassignedEntries(data.unassigned, files) : [],
  );
  const reviewedIds = $derived(review.reviewedIds);

  // No walkthrough yet: only after groups loaded, for the head on screen.
  // A failed load (503 included) never invites setup.
  const noWalkthrough = $derived(
    !!data &&
      data.groups.length === 0 &&
      files.length > 0 &&
      data.headSha === review.headSha,
  );
  /** The server says this viewer may set groups up (author or write access). */
  const canSetUp = $derived(!!grouping && data?.canEdit === true);
  /** A push gives a new key, so the invitation comes back for the new head. */
  const inviteKey = $derived(`${dismissScope ?? ''}@${review.headSha}`);
  let dismissedKey = $state<string | null>(null);
  const inviteDismissed = $derived(
    dismissedKey === inviteKey ||
      (!!dismissScope && storedDismissal(inviteKey)),
  );

  function dismissInvite() {
    dismissedKey = inviteKey;
    if (dismissScope) storeDismissal(inviteKey);
  }

  const selected = $derived.by(() => {
    if (picked === UNASSIGNED && unassigned.length > 0) return UNASSIGNED;
    const group =
      groups.find((g) => g.id === picked) ??
      firstGroupToReview(groups, reviewedIds);
    return group?.id ?? null;
  });
  const group = $derived(groups.find((g) => g.id === selected) ?? null);
  /** Every group's cards, listed in the sidebar and shown when it's open. */
  const entriesByGroup = $derived(
    new Map(groups.map((g) => [g.id, groupEntries(g.files, files)])),
  );
  const entries = $derived(
    group ? (entriesByGroup.get(group.id) ?? []) : unassigned,
  );
  const reviewed = $derived(group ? reviewedIds.includes(group.id) : false);

  const threadsByPath = $derived(
    new Map(
      review.comments.state === 'ready'
        ? review.comments.data.files.map((f) => [f.path, f.threads])
        : [],
    ),
  );
  /** Outdated threads show once per file, in its first card. */
  const firstForPath = $derived.by(() => {
    const seen = new Map<string, string>();
    for (const e of entries) if (!seen.has(e.path)) seen.set(e.path, e.key);
    return seen;
  });

  const canWrite = $derived(!review.stale);

  async function show(id: number | typeof UNASSIGNED) {
    picked = id;
    await tick();
    main?.scrollIntoView({ block: 'start' });
  }

  /** A group's files in the sidebar: the reviewer's mark, else whether it's open. */
  function filesStatus(id: number | typeof UNASSIGNED): GroupStatus {
    if (id !== UNASSIGNED && reviewedIds.includes(id)) return 'reviewed';
    return id === selected ? 'current' : 'pending';
  }

  /** Paths a list shows more than once, which then need their line ranges. */
  function repeatedPaths(list: readonly GroupEntry[]): Set<string> {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const e of list) {
      if (seen.has(e.path)) repeated.add(e.path);
      seen.add(e.path);
    }
    return repeated;
  }

  /** Opens the group and goes straight to one of its cards, open. */
  async function showEntry(id: number | typeof UNASSIGNED, key: string) {
    picked = id;
    await tick();
    const card = document.getElementById(entryId(key));
    if (!card) return;
    if (card instanceof HTMLDetailsElement && !card.open) {
      card.open = true;
      await tick();
    }
    // The card's scroll margin keeps it clear of the sticky header.
    card.scrollIntoView({ block: 'start' });
    navigator?.moveTo(key);
    card.querySelector('summary')?.focus({ preventScroll: true });
  }

  async function toggleReviewed() {
    if (!group) return;
    const id = group.id;
    const mark = !reviewed;
    const saved = await review.setReviewed(id, mark);
    if (saved && mark) {
      // Every card in the group is viewed once the mark is saved. Marking it
      // not reviewed leaves the cards' own marks alone.
      for (const e of entriesByGroup.get(id) ?? []) {
        review.setFileViewed(id, e.key, true);
      }
      const next = nextGroupToReview(groups, id, review.reviewedIds);
      if (next) await show(next.id);
    }
  }

  /** The open list, for the Viewed marks of its cards. */
  const bucket = $derived(group ? group.id : UNASSIGNED);

  /** Ticks or clears one card's Viewed mark, its header staying in place. */
  function setFileViewed(key: string, next: boolean) {
    const at = bucket;
    void keepInPlace(
      document.getElementById(entryId(key))?.querySelector('summary'),
      () => review.setFileViewed(at, key, next),
    );
  }

  const truncated = $derived(
    review.comments.state === 'ready' && review.comments.data.truncated,
  );

  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;

  // Keyboard navigation over the open group's cards. Entries are the targets,
  // not paths: a group can show two ranges of the same file.
  const navigator = getReviewNavigator();
  const uid = $props.id();
  const entryId = (key: string) => `${uid}-entry-${key}`;

  /** Registers the open group's cards while they're on screen. */
  function groupCards(_: HTMLElement) {
    return navigator?.register({
      items: () => entries.map((e) => ({ key: e.key, path: e.path })),
      element: (key) => document.getElementById(entryId(key)),
    });
  }

  /** Another group starts the cursor over. */
  function followGroup(_: HTMLElement) {
    const keys = entries.map((e) => e.key);
    navigator?.reconcile(keys, `group:${selected}`);
  }

  function backToGroups() {
    if (groups.length === 0) return false;
    view = 'groups';
    return true;
  }
</script>

{#snippet retry(label: string, run: () => unknown)}
  <button type="button" class="custom retry" onclick={() => run()}>{label}</button>
{/snippet}

{#snippet fileList(
  id: number | typeof UNASSIGNED,
  name: string,
  list: readonly GroupEntry[],
)}
  {#if list.length > 0}
    {@const status = filesStatus(id)}
    {@const repeated = repeatedPaths(list)}
    <ul class="files" aria-label="Files in {name}" data-status={status}>
      {#each list as entry (entry.key)}
        <li>
          <button
            type="button"
            class="custom file"
            onclick={() => showEntry(id, entry.key)}
          >
            <span class="bullet" aria-hidden="true"></span>
            <span class="path">
              {entry.path}
              {#if repeated.has(entry.path) && entry.startLine !== null && entry.endLine !== null}
                <span class="range">lines {entry.startLine}–{entry.endLine}</span>
              {/if}
              <span class="sr-only">{fileStatusText[status]}</span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet commentNotices()}
  {#if review.stale}
    <Alert variant="warning">
      This pull request has new commits since the page loaded. Reload to review
      them; marking groups and new comments are paused until then.
    </Alert>
  {/if}
  {#if review.comments.state === 'error'}
    <Alert variant="warning">
      Review comments couldn't be loaded: {review.comments.error.message}.
      {@render retry('Try again', () => review.loadComments())}
    </Alert>
  {:else if review.commentsError}
    <Alert variant="warning">
      Review comments couldn't be refreshed, so they may be out of date:
      {review.commentsError.message}.
      {@render retry('Try again', () => review.loadComments())}
    </Alert>
  {:else if truncated}
    <Alert variant="warning">
      Only some review comments could be read, so a line without comments may
      still have some on GitHub.
    </Alert>
  {/if}
{/snippet}

{#snippet notices()}
  {@render commentNotices()}
  {#if review.progress.state === 'error'}
    <Alert variant="warning">
      Your review progress couldn't be loaded: {review.progress.error.message}.
      {@render retry('Try again', () => review.loadProgress())}
    </Alert>
  {/if}
  {#if review.markError}
    <Alert
      onclose={() => {
        review.markError = null;
      }}
    >
      The review mark wasn't saved: {review.markError}
    </Alert>
  {/if}
{/snippet}

{#if editing && grouping}
  <div class="editing">
    <GroupingPanel editor={grouping} {files} onclose={doneEditing} />
  </div>
{:else if review.groups.state === 'loading' && !retryingGroups}
  <!-- Placeholder in the shape of the group sidebar and the open group. -->
  <div class="guided">
    <p class="sr-only" role="status">Loading review groups…</p>
    <div class="sidebar" aria-hidden="true">
      <div class="sidebar-inner">
        <p class="label">Review groups</p>
        <div class="items loading-items">
          {#each ['w-3/4', 'w-1/2', 'w-2/3'] as width (width)}
            <div class="loading-item">
              <Skeleton class={['h-4', width]} />
              <Skeleton class="h-4 w-5" />
            </div>
          {/each}
        </div>
      </div>
    </div>
    <div class="main" aria-hidden="true">
      <div class="heading">
        <Skeleton class="h-4 w-48" />
        <Skeleton class="h-8 w-80 max-w-full" />
        <Skeleton class="h-4 w-96 max-w-full" />
      </div>
      <div class="cards">
        {#each [1, 2] as card (card)}
          <Skeleton class="h-40 w-full rounded-xl" />
        {/each}
      </div>
    </div>
  </div>
{:else if groups.length > 0 && view === 'groups'}
  <!--
    Figma "main-split-layout" (nodes 13:231 light, 13:440 dark): the group
    sidebar, every group with its files, and the open group.
  -->
  <div class="guided">
    <nav class="sidebar" aria-label="Review groups">
      <div class="sidebar-inner">
        <p class="label">Review groups</p>
        <ol class="items">
          {#each groups as g (g.id)}
            <li>
              <SidebarItem
                label={g.name}
                count={g.files.length}
                status={groupStatus(g.id, selected === UNASSIGNED ? null : selected, reviewedIds)}
                reviewed={reviewedIds.includes(g.id)}
                onclick={() => show(g.id)}
              />
              {@render fileList(g.id, g.name, entriesByGroup.get(g.id) ?? [])}
            </li>
          {/each}
          {#if unassigned.length > 0}
            <li>
              <SidebarItem
                label="Unassigned changes"
                count={unassigned.length}
                status={selected === UNASSIGNED ? 'current' : 'pending'}
                onclick={() => show(UNASSIGNED)}
              />
              {@render fileList(UNASSIGNED, 'Unassigned changes', unassigned)}
            </li>
          {/if}
        </ol>
        <button
          type="button"
          class="custom all-files"
          onclick={() => {
            view = 'files';
          }}
        >
          Show all files
        </button>
        {#if grouping}
          <button type="button" class="custom all-files" onclick={editGroups}>
            Edit groups
          </button>
        {/if}
      </div>
    </nav>

    <section
      class="main"
      bind:this={main}
      aria-labelledby="group-title"
      {@attach groupCards}
      {@attach followGroup}
    >
      {@render notices()}
      <header class="heading">
        <p class="meta">
          {#if group}
            <span>Group {groups.indexOf(group) + 1} of {groups.length}</span>
          {:else}
            <span>Not in a group</span>
          {/if}
          <span class="dot" aria-hidden="true"></span>
          <span>
            {plural(entries.length, 'file', 'files')} in this {group ? 'group' : 'list'}
          </span>
        </p>
        <h2 id="group-title">{group ? group.name : 'Unassigned changes'}</h2>
        {#if group?.description}
          <p class="description">{group.description}</p>
        {:else if !group}
          <p class="description">Changed files that no review group covers.</p>
        {/if}
      </header>

      <div class="cards">
        <!-- Keys repeat across groups, so each group gets its own cards. -->
        {#each entries as entry (`${bucket}:${entry.key}`)}
          <GroupFileCard
            {entry}
            id={entryId(entry.key)}
            threads={threadsByPath.get(entry.path) ?? []}
            showOutdated={firstForPath.get(entry.path) === entry.key}
            viewed={review.isFileViewed(bucket, entry.key)}
            onviewedchange={(next) => setFileViewed(entry.key, next)}
            oncomment={canWrite ? (req) => review.addComment(req) : undefined}
            onreply={canWrite ? (id, body) => review.reply(id, body) : undefined}
            onedit={canWrite ? (id, body) => review.editComment(id, body) : undefined}
            ondelete={canWrite ? (id) => review.deleteComment(id) : undefined}
          />
        {:else}
          <p class="empty">This group has no files.</p>
        {/each}
      </div>

      {#if group}
        <footer class="footer">
          <Button
            variant="action"
            disabled={!canWrite || review.savingGroup !== null}
            onclick={toggleReviewed}
          >
            {review.savingGroup === group.id
              ? 'Saving…'
              : reviewed
                ? 'Mark Group as Not Reviewed'
                : 'Mark Group as Reviewed'}
          </Button>
        </footer>
      {/if}
    </section>
  </div>
{:else}
  <div class="fallback">
    {#if retryingGroups}
      <div class="fallback-notice">
        <p class="retrying" role="status">Loading review groups…</p>
      </div>
    {:else if review.groups.state === 'error' && !groupsAlertClosed}
      <div class="fallback-notice">
        <Alert
          variant="warning"
          onclose={() => {
            groupsAlertClosed = true;
          }}
        >
          Review groups couldn't be loaded: {review.groups.error.message}. Showing
          all files instead.
          {@render retry('Try again', async () => {
            groupsAlertClosed = false;
            retryingGroups = true;
            try {
              await review.loadGroups();
            } finally {
              retryingGroups = false;
            }
          })}
        </Alert>
      </div>
    {:else if noWalkthrough && !inviteDismissed && canSetUp}
      <div class="fallback-notice">
        <section class="invite" aria-labelledby="invite-title">
          <div class="invite-text">
            <h2 id="invite-title" class="invite-title">
              Would you like to create a guided walkthrough for this PR?
            </h2>
            <p>
              Group its changes so reviewers can work through them in order.
              Nothing is generated until you ask.
            </p>
            <div class="invite-actions">
              <Button variant="secondary" onclick={() => startGrouping('guided')}>
                Generate with AI
              </Button>
              <Button variant="secondary" onclick={() => startGrouping('manual')}>
                Group manually
              </Button>
            </div>
          </div>
          <button
            type="button"
            class="custom dismiss"
            aria-label="Dismiss walkthrough invitation"
            onclick={dismissInvite}
          >
            <XIcon size="16" aria-hidden="true" />
          </button>
        </section>
      </div>
    {:else if noWalkthrough && !inviteDismissed && data?.canEdit === false}
      <div class="fallback-notice">
        <section class="invite" aria-label="No guided walkthrough">
          <p class="invite-text">
            {#if author}
              @{author} hasn't created a guided walkthrough for this pull request.
              Ask them or someone with write access to this repository if you'd
              like one.
            {:else}
              No one has created a guided walkthrough for this pull request. Ask
              its author or someone with write access to this repository if
              you'd like one.
            {/if}
          </p>
          <button
            type="button"
            class="custom dismiss"
            aria-label="Dismiss"
            onclick={dismissInvite}
          >
            <XIcon size="16" aria-hidden="true" />
          </button>
        </section>
      </div>
    {:else if noWalkthrough && canSetUp}
      <!-- Invitation dismissed: setup stays reachable. -->
      <div class="fallback-notice">
        <button type="button" class="custom back" onclick={editGroups}>
          Create review groups
        </button>
      </div>
    {:else if groups.length > 0}
      <div class="fallback-notice">
        <button
          type="button"
          class="custom back"
          onclick={() => {
            view = 'groups';
          }}
        >
          ← Back to review groups
        </button>
      </div>
    {/if}
    {#if review.stale || review.comments.state === 'error' || review.commentsError || truncated}
      <div class="fallback-notice">{@render commentNotices()}</div>
    {/if}
    <ReviewWorkspace
      {files}
      {viewed}
      {viewedNotice}
      {contextFiles}
      onback={backToGroups}
      {stickyTop}
      comments={{
        threads: threadsByPath,
        oncomment: canWrite ? (req) => review.addComment(req) : undefined,
        onreply: canWrite ? (id, body) => review.reply(id, body) : undefined,
        onedit: canWrite
          ? (id, body) => review.editComment(id, body)
          : undefined,
        ondelete: canWrite ? (id) => review.deleteComment(id) : undefined,
      }}
    />
  </div>
{/if}

<style>
  @reference "#app.css";

  .loading-items {
    gap: --spacing(3);
  }

  .loading-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: --spacing(3);
    padding: --spacing(2) 15px;
  }

  .retrying {
    color: var(--color-muted-token);
    font-size: var(--text-sm);
  }

  .invite {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: --spacing(4);
    padding: --spacing(4) --spacing(5);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-xl);
    background-color: var(--color-card-token);
    color: var(--color-on-card-token);
    font-size: var(--text-sm);
  }

  .invite-title {
    color: var(--color-on-card-token);
    font-size: var(--text-base);
    font-weight: var(--font-weight-semibold);
    line-height: normal;
  }

  .invite-text {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
    color: var(--color-muted-token);
  }

  .invite-actions {
    display: flex;
    flex-wrap: wrap;
    gap: --spacing(2);
    padding-top: --spacing(1);
  }

  .dismiss {
    flex-shrink: 0;
    padding: --spacing(1);
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--color-muted-token);
    cursor: pointer;

    &:hover {
      color: var(--color-on-card-token);
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .editing {
    display: flex;
    flex: 1 1 0;
    min-width: 0;
    padding: --spacing(8);
    background-color: var(--color-canvas-token);
  }

  .guided {
    display: flex;
    flex: 1 1 0;
    min-width: 0;
  }

  .sidebar {
    flex-shrink: 0;
    width: --spacing(70);
    border-right: 1px solid var(--color-card-border-token);
    background-color: var(--color-card-token);
  }

  .sidebar-inner {
    position: sticky;
    top: var(--sticky-top, 0px);
    display: flex;
    flex-direction: column;
    gap: --spacing(3);
    max-height: calc(100vh - var(--sticky-top, 0px));
    padding: --spacing(6) --spacing(4);
    overflow-y: auto;
  }

  .label {
    color: var(--color-subtle-token);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-bold);
    text-transform: uppercase;
  }

  .items {
    display: flex;
    flex-direction: column;
    gap: --spacing(3);

    & > li {
      position: relative;
      isolation: isolate;
      display: flex;
      flex-direction: column;
      gap: --spacing(1);
    }

    /*
     * The connector joins the status icons' centres (1px border, 12px by 15px
     * padding, 20px icon in SidebarItem), drawn under the rows.
     */
    & > li:not(:last-child)::before {
      content: '';
      position: absolute;
      z-index: -1;
      top: 23px;
      bottom: calc(-1 * --spacing(3) - 23px);
      left: 25px;
      width: 2px;
      border-radius: var(--radius-xs);
      background-color: var(--color-selected-token);
    }
  }

  /* Indented to the group label (15px padding, 1px border, icon, gap). */
  .files {
    display: flex;
    flex-direction: column;
    gap: --spacing(1);
    padding: 0 --spacing(4) 0 --spacing(12);
    color: var(--color-muted-token);

    &[data-status='reviewed'] {
      color: var(--color-success-token);
    }

    &[data-status='current'] {
      color: var(--color-link-token);
    }
  }

  .file {
    display: flex;
    gap: --spacing(2);
    width: 100%;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font-size: var(--text-sm);
    line-height: normal;
    text-align: left;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--color-focus-token);
      outline-offset: 2px;
    }
  }

  .bullet {
    flex-shrink: 0;
    width: --spacing(1);
    height: --spacing(1);
    margin-top: calc(0.5lh - --spacing(0.5));
    border-radius: 50%;
    background-color: currentColor;
  }

  .path {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .range {
    color: var(--color-muted-token);
    white-space: nowrap;
  }

  .all-files,
  .back,
  .retry {
    padding: 0;
    border: 0;
    background: none;
    color: var(--color-link-token);
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }

  /* Lines up with the text of the group items above it. */
  .all-files {
    padding: --spacing(2) 15px 0;
  }

  .retry {
    margin-left: --spacing(1);
    color: inherit;
    text-decoration: underline;
  }

  :is(.all-files, .back, .retry):hover {
    text-decoration: underline;
  }

  :is(.all-files, .back, .retry):focus-visible {
    outline: 2px solid var(--color-focus-token);
    outline-offset: 2px;
  }

  .main {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: --spacing(6);
    min-width: 0;
    padding: --spacing(8);
    background-color: var(--color-canvas-token);
    scroll-margin-top: var(--sticky-top, 0px);
  }

  .heading {
    display: flex;
    flex-direction: column;
    gap: --spacing(2);
  }

  .meta {
    display: flex;
    align-items: center;
    gap: --spacing(2);
    color: var(--color-muted-token);
    font-size: var(--text-sm);

    & span:first-child {
      font-weight: var(--font-weight-semibold);
      text-transform: uppercase;
    }
  }

  .dot {
    width: --spacing(1);
    height: --spacing(1);
    border-radius: var(--radius-xs);
    background-color: currentColor;
  }

  h2 {
    color: var(--color-on-card-token);
    font-size: var(--text-3xl);
    font-weight: var(--font-weight-bold);
    line-height: var(--text-3xl--line-height);
    overflow-wrap: anywhere;
  }

  .description,
  .empty {
    color: var(--color-muted-token);
    font-size: var(--text-base);
    line-height: 1.4;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .cards {
    display: flex;
    flex-direction: column;
    gap: --spacing(6);
  }

  .footer {
    display: flex;
    justify-content: flex-end;
    padding-top: --spacing(2);
  }

  .fallback {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
  }

  /* Same background and side padding as the ReviewWorkspace below it. */
  .fallback-notice {
    padding: --spacing(3) --spacing(5) 0;
    background-color: var(--color-workspace-token);
  }

  @media (max-width: 768px) {
    .guided {
      flex-direction: column;
    }

    .sidebar {
      width: auto;
      border-right: 0;
      border-bottom: 1px solid var(--color-card-border-token);
    }

    /* Above the open group: many groups or files scroll in place. */
    .sidebar-inner {
      position: static;
      max-height: 50vh;
    }

    .main {
      padding: --spacing(5) --spacing(4);
    }
  }
</style>
