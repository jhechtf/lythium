<script lang="ts">
import { CircleUserRoundIcon, LogOutIcon } from 'lucide-svelte';
import type { Viewer } from '#lib/viewer.ts';

let { viewer }: { viewer: Viewer | null } = $props();
</script>

<header class="app-header">
  <div class="account">
    {#if viewer}
      {#if viewer.avatarUrl}
        <img class="avatar" src={viewer.avatarUrl} alt="" width="24" height="24" referrerpolicy="no-referrer" />
      {:else}
        <CircleUserRoundIcon size="24" aria-hidden="true" />
      {/if}
      <span class="name" title={viewer.login}><span class="sr-only">{'Signed in as '}</span>{viewer.name}</span>
    {:else}
      <CircleUserRoundIcon size="24" aria-hidden="true" />
      <span class="name muted">Signed in</span>
    {/if}
  </div>
  <!-- A native form post: logout is a full navigation, so no signed-in page state survives it. -->
  <form method="POST" action="/logout">
    <button type="submit" class="custom logout">
      <LogOutIcon size="14" aria-hidden="true" />
      Sign out
    </button>
  </form>
</header>

<style>
  .app-header {
    --h-bg: light-dark(var(--color-white), #0c0f19);
    --h-border: light-dark(var(--color-zinc-300), #1f293d);
    --h-fg: light-dark(var(--color-zinc-900), #f3f4f6);
    --h-fg-2: light-dark(var(--color-zinc-600), #9ca3af);
    --h-accent: #6366f1;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 1rem;
    padding: 0.5rem 1rem;
    background: var(--h-bg);
    border-bottom: 1px solid var(--h-border);
    color: var(--h-fg);
  }
  .account { display: flex; align-items: center; gap: 0.5rem; min-width: 0; color: var(--h-fg-2); }
  .avatar { width: 24px; height: 24px; border-radius: 9999px; flex-shrink: 0; }
  .name {
    font-size: 13px; font-weight: var(--font-weight-semibold); color: var(--h-fg);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    &.muted { font-weight: var(--font-weight-normal); color: var(--h-fg-2); }
  }
  .logout {
    display: inline-flex; align-items: center; gap: 0.375rem;
    padding: 0.25rem 0.625rem; font-size: 13px; color: var(--h-fg-2); cursor: pointer;
    border: 1px solid var(--h-border); border-radius: var(--radius-md); background: transparent;
    &:hover { color: var(--h-fg); border-color: var(--h-accent); }
    &:focus-visible { outline: 2px solid var(--h-accent); outline-offset: 2px; }
  }
</style>
