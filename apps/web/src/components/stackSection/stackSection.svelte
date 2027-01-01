<script lang="ts" module>
  import type { StackSummaryResponse } from '@lythium/api/types';

  export type StackSectionProps = {
    /** The whole stack around the PR on screen, from trunk up. */
    summary: StackSummaryResponse;
    /** The review page of a PR in the stack. */
    href: (number: number) => string;
    /** Whether the PRs are listed. Defaults to open. */
    open?: boolean;
  };
</script>

<script lang="ts">
  import {
    ChevronDownIcon,
    ChevronUpIcon,
    GitBranchIcon,
    LayersIcon,
  } from 'lucide-svelte';
  import Badge from '#components/badge/badge.svelte';
  import Button from '#components/button/button.svelte';
  import { CI_STATES, STACK_REVIEW_STATES, type Tone } from '#lib/review/prInfo.ts';
  import { checkoutCommand } from '#lib/review/stackCommand.ts';

  let { summary, href, open = $bindable(true) }: StackSectionProps = $props();

  const id = $props.id();
  const prs = $derived(summary.stack);
  const selected = $derived(prs.find(({ role }) => role === 'selected'));
  const command = $derived(selected ? checkoutCommand(selected.head_ref) : null);

  let copyResult = $state<'copied' | 'failed' | null>(null);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copyResult = 'copied';
    } catch {
      copyResult = 'failed';
    }
  }
</script>

{#snippet status({ text, tone }: { text: string; tone: Tone })}
  <span class={tone}>{text}</span>
{/snippet}

<!-- Figma "Stack navigation" (node 101:2502). -->
<section>
  <div class="heading">
    <h2><LayersIcon size={14} aria-hidden="true" />Stack</h2>
    <div class="controls">
      <Badge>
        {summary.size}{summary.truncated ? '+' : ''}<span class="sr-only">
          pull requests</span
        >
      </Badge>
      <button
        type="button"
        class="custom toggle"
        aria-expanded={open}
        aria-controls="{id}-list"
        onclick={() => {
          open = !open;
        }}
      >
        {open ? 'Collapse stack' : 'Show stack'}
        {#if open}
          <ChevronUpIcon size={14} aria-hidden="true" />
        {:else}
          <ChevronDownIcon size={14} aria-hidden="true" />
        {/if}
      </button>
    </div>
  </div>

  <div id="{id}-list" class="content" hidden={!open}>
    <!-- Cut short, the list may not start at trunk. -->
    {#if prs.length > 0 && !summary.truncated}
      <p class="root">
        <GitBranchIcon size={14} aria-hidden="true" />
        <code>{prs[0].base_ref}</code>
        root
      </p>
    {/if}
    <nav aria-label="Pull requests in this stack">
      <ol>
        {#each prs as pr, index (pr.number)}
          <li>
            <a
              class="pr"
              href={href(pr.number)}
              aria-current={pr.role === 'selected' ? 'page' : undefined}
            >
              <span class="connector" aria-hidden="true"></span>
              <span class="summary">
                <span class="identity">
                  <code>#{pr.number}</code>
                  {#if pr.role === 'selected'}
                    <span class="tag">Selected</span>
                  {:else if pr.number === selected?.parent}
                    <span class="tag">Base</span>
                  {/if}
                  <span class="title">{pr.title}</span>
                </span>
                <span>
                  <!-- Where the stack forks, the PR above isn't the parent. -->
                  {#if index > 0 && pr.parent !== prs[index - 1].number}
                    on #{pr.parent} ·
                  {/if}
                  +{pr.additions} &minus;{pr.deletions}
                </span>
                <span class="states">
                  {@render status(STACK_REVIEW_STATES[pr.review_state])}
                  {@render status(CI_STATES[pr.checks_state])}
                </span>
              </span>
            </a>
          </li>
        {/each}
      </ol>
    </nav>
    {#if summary.truncated}
      <p>This stack is too long to list in full.</p>
    {/if}
    {#if command}
      <Button
        variant="action"
        class="w-full"
        title="Copy “{command}”"
        onclick={() => copy(command)}
      >
        Manage stack in CLI
      </Button>
      <p class="copied" role="status">
        {#if copyResult === 'copied'}
          Copied <code>{command}</code>
        {:else if copyResult === 'failed'}
          Couldn't copy. Run <code>{command}</code>
        {/if}
      </p>
    {/if}
  </div>
</section>

<style>
  @reference "#app.css";

  section {
    display: flex;
    flex-direction: column;
    gap: --spacing(1.5);
    padding: --spacing(2) --spacing(4);
    border-bottom: 1px solid var(--color-card-border-token);
    color: var(--color-muted-token);
    font-size: var(--text-xs);
  }

  .heading,
  .controls,
  h2,
  .toggle,
  .root {
    display: flex;
    align-items: center;
  }

  .heading {
    justify-content: space-between;
    gap: --spacing(2);
  }

  .controls {
    gap: --spacing(1.5);
  }

  h2 {
    gap: --spacing(2);
    color: var(--color-secondary-token);
    font-size: var(--text-xs);
    font-weight: var(--font-weight-bold);
    letter-spacing: 1.2px;
    text-transform: uppercase;
  }

  .toggle {
    gap: --spacing(1);
    color: var(--color-link-token);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
    cursor: pointer;
  }

  .toggle:focus-visible,
  .pr:focus-visible {
    outline: 2px solid var(--color-focus-token);
    outline-offset: 1px;
  }

  .content:not([hidden]),
  ol {
    display: flex;
    flex-direction: column;
    gap: --spacing(1.5);
  }

  .root {
    gap: --spacing(2.5);
    padding-left: --spacing(2);
    overflow-wrap: anywhere;
  }

  .root code,
  .title {
    color: var(--color-on-card-token);
  }

  .pr {
    display: flex;
    gap: --spacing(1.5);
    padding: --spacing(1.5) --spacing(2);
    border: 1px solid var(--color-card-border-token);
    border-radius: var(--radius-md);
    background-color: var(--color-card-token);

    &:hover {
      border-color: var(--color-subdued-token);
    }

    &[aria-current] {
      border-color: var(--color-focus-token);
      background-color: var(--color-current-token);
    }
  }

  /* A dot on the line that joins the PRs. */
  .connector {
    position: relative;
    flex-shrink: 0;
    width: 14px;
    background: linear-gradient(
        var(--color-subdued-token),
        var(--color-subdued-token)
      )
      center / 1px 100% no-repeat;

    &::before {
      content: '';
      position: absolute;
      left: 2px;
      width: 10px;
      height: 10px;
      border: 1.5px solid var(--color-muted-token);
      border-radius: 50%;
      background-color: var(--color-card-token);
    }
  }

  .pr[aria-current] .connector::before {
    border-color: var(--color-link-token);
    background-color: var(--color-focus-token);
  }

  .summary {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .identity {
    display: flex;
    align-items: baseline;
    gap: --spacing(1.5);
  }

  .identity code {
    color: var(--color-secondary-token);
  }

  .pr[aria-current] :is(.identity code, .tag) {
    color: var(--color-link-token);
  }

  .tag {
    color: var(--color-secondary-token);
    font-weight: var(--font-weight-medium);
  }

  .title {
    min-width: 0;
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  .states {
    display: flex;
    flex-wrap: wrap;
    gap: 0 --spacing(2);
  }

  .good {
    color: var(--color-success-token);
  }

  .warn {
    color: var(--color-caution-token);
  }

  .bad {
    color: var(--color-danger-token);
  }

  code {
    font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  }

  .copied {
    overflow-wrap: anywhere;
  }
</style>
