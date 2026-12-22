<script lang="ts" module>
  import type {
    PRChecksResponse,
    PRDetailsResponse,
  } from '@lythium/api/types';

  export type PrInfoPanelProps = {
    /** Resolves to null when it couldn't be loaded; must not reject. */
    details: Promise<PRDetailsResponse | null>;
    /** Resolves to null when it couldn't be loaded; must not reject. */
    checks: Promise<PRChecksResponse | null>;
  };
</script>

<script lang="ts">
  import Skeleton from '#components/skeleton/skeleton.svelte';
  import {
    CHECK_STATES,
    CI_STATES,
    MERGE_BLOCKERS,
    PR_STATES,
    REVIEWER_STATES,
    type Tone,
  } from '#lib/review/prInfo.ts';

  let { details, checks }: PrInfoPanelProps = $props();

  let open = $state(true);

  // Any CI integration can set a check's URL, so only link to web pages.
  const isWebUrl = (url: string | null) => /^https?:\/\//i.test(url ?? '');
</script>

{#snippet status(tone: Tone, text: string)}
  <span class="status"><span class={['dot', tone]}></span>{text}</span>
{/snippet}

<!-- A name and its status, while they load. -->
{#snippet loadingRow(name: string)}
  <li class="row">
    <Skeleton class={['h-3', name]} />
    <Skeleton class="h-3 w-20" />
  </li>
{/snippet}

<!-- Figma "03 · PR info — collapsible" (node 85:3325). -->
<aside class={['panel', { open }]} aria-label="PR info">
  <button
    type="button"
    class="custom toggle"
    aria-expanded={open}
    onclick={() => {
      open = !open;
    }}
  >
    {open ? 'Collapse PR info' : 'PR info'}
  </button>

  {#if open}
    {#await details}
      <p class="sr-only" role="status">Loading PR info…</p>
      <section class="loading" aria-hidden="true">
        <div class="heading">
          <h2>PR summary</h2>
          <Skeleton class="h-5 w-14 rounded-full" />
        </div>
        <Skeleton class="h-3 w-3/4" />
      </section>
      <section class="loading" aria-hidden="true">
        <h2>Merge</h2>
        <Skeleton class="h-3 w-28" />
      </section>
      <section class="loading" aria-hidden="true">
        <h2>Reviewers</h2>
        <ul>
          {@render loadingRow('w-20')}
          {@render loadingRow('w-24')}
        </ul>
      </section>
      <section class="loading" aria-hidden="true">
        <h2>Details</h2>
        <dl>
          {#each [['Author', 'w-16'], ['Labels', 'w-24'], ['Latest commit', 'w-14']] as [label, width] (label)}
            <dt>{label}</dt>
            <dd><Skeleton class={['ml-auto h-3', width]} /></dd>
          {/each}
        </dl>
      </section>
    {:then pr}
      {#if pr}
        <section>
          <div class="heading">
            <h2>PR summary</h2>
            <span class={['chip', PR_STATES[pr.state].tone]}>
              {PR_STATES[pr.state].text}
            </span>
          </div>
          <p class="branches">
            <code>{pr.head.ref}</code>
            →
            <code>{pr.base.ref}</code>
          </p>
        </section>

        <section>
          <h2>Merge</h2>
          {#if pr.state === 'merged'}
            {@render status('good', 'Merged')}
          {:else if pr.merge.mergeable}
            {@render status('good', 'Ready to merge')}
          {:else}
            <ul>
              {#each pr.merge.blocked_by as { reason, detail } (reason)}
                <li title={detail}>
                  {@render status('warn', MERGE_BLOCKERS[reason])}
                </li>
              {/each}
            </ul>
          {/if}
        </section>

        <section>
          <h2>Reviewers</h2>
          <ul>
            {#each pr.reviewers as { login, state } (login)}
              <li class="row">
                <span class="name">{login}</span>
                {@render status(
                  REVIEWER_STATES[state].tone,
                  REVIEWER_STATES[state].text,
                )}
              </li>
            {:else}
              <li>No reviewers yet</li>
            {/each}
          </ul>
        </section>

        <section>
          <h2>Details</h2>
          <dl>
            <dt>Author</dt>
            <dd>{pr.author ?? 'Unknown'}</dd>
            <dt>Labels</dt>
            <dd>{pr.labels.map(({ name }) => name).join(', ') || 'None'}</dd>
            <dt>Latest commit</dt>
            <dd><code>{pr.latest_commit?.short_sha ?? 'Unknown'}</code></dd>
          </dl>
        </section>
      {:else}
        <section><p>PR info could not be loaded.</p></section>
      {/if}
    {/await}

    <section>
      <h2>Checks</h2>
      {#await checks}
        <p class="sr-only" role="status">Loading checks…</p>
        <div class="loading" aria-hidden="true">
          <Skeleton class="h-4 w-24" />
          <ul>
            {@render loadingRow('w-28')}
            {@render loadingRow('w-20')}
            {@render loadingRow('w-24')}
          </ul>
        </div>
      {:then ci}
        {#if ci}
          <p class="overall">
            {@render status(CI_STATES[ci.state].tone, CI_STATES[ci.state].text)}
          </p>
          <ul>
            {#each ci.checks as check, index (index)}
              <li class="row">
                {#if isWebUrl(check.url)}
                  <a
                    class="name"
                    href={check.url}
                    target="_blank"
                    rel="noreferrer"
                    >{check.name}</a
                  >
                {:else}
                  <span class="name">{check.name}</span>
                {/if}
                {@render status(
                  CHECK_STATES[check.state].tone,
                  CHECK_STATES[check.state].text,
                )}
              </li>
            {/each}
          </ul>
        {:else}
          <p>Checks could not be loaded.</p>
        {/if}
      {/await}
    </section>
  {/if}
</aside>

<style>
  .panel {
    --border: light-dark(#e2e8f0, #21262d);
    --text: light-dark(#0f172a, #c9d1d9);

    flex-shrink: 0;
    border-left: 1px solid var(--border);
    background-color: light-dark(#ffffff, #161b22);
    color: light-dark(#475569, #8b949e);
    font-size: 12px;

    &.open {
      width: 280px;
    }
  }

  .toggle {
    width: 100%;
    padding: 8px 12px;
    border-bottom: 1px solid var(--border);
    color: var(--text);
    font-weight: var(--font-weight-semibold);
    text-align: left;
    cursor: pointer;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 16px;
    border-bottom: 1px solid var(--border);
  }

  h2 {
    color: light-dark(#475569, #b0bdcf);
    font-size: 11px;
    font-weight: var(--font-weight-bold);
    letter-spacing: 1.2px;
    text-transform: uppercase;
  }

  .heading,
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .name {
    min-width: 0;
    color: var(--text);
    overflow-wrap: anywhere;
  }

  .loading {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .overall {
    color: var(--text);
    font-size: 13px;
    font-weight: var(--font-weight-semibold);
  }

  .branches {
    overflow-wrap: anywhere;
  }

  code {
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
  }

  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px 16px;
  }

  dd {
    color: var(--text);
    text-align: right;
    overflow-wrap: anywhere;
  }

  .status {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
  }

  li > .status:only-child {
    flex-shrink: 1;
  }

  .dot {
    flex-shrink: 0;
    width: 7px;
    height: 7px;
    border-radius: 4px;
    background-color: light-dark(#94a3b8, #484f58);

    &.good {
      background-color: #22c55e;
    }

    &.warn {
      background-color: #eab308;
    }

    &.bad {
      background-color: light-dark(#c5221f, #f85149);
    }
  }

  .chip {
    padding: 3px 8px;
    border: 1px solid currentColor;
    border-radius: 12px;
    font-size: 11px;
    font-weight: var(--font-weight-semibold);

    &.good {
      color: light-dark(#137333, #3fb950);
    }

    &.bad {
      color: light-dark(#c5221f, #f85149);
    }
  }

  @media (max-width: 1100px) {
    .panel {
      display: none;
    }
  }
</style>
