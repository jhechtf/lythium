<script lang="ts">
import { GithubIcon } from 'lucide-svelte';

let { data } = $props();
</script>

<svelte:head>
  <title>Sign in · Lythium</title>
</svelte:head>

<main class="login">
  <div class="card">
    <h1>Sign in to Lythium</h1>
    <p class="lead">Review stacked pull requests with your GitHub account.</p>
    {#if data.expired}
      <p class="notice" role="status">Your session has expired. Sign in again to continue.</p>
    {/if}
    <!-- A plain link: the OAuth start route is a GET that leaves the app. -->
    <a class="github" href={data.signInHref} data-sveltekit-reload>
      <GithubIcon size="16" aria-hidden="true" />
      Login with GitHub
    </a>
  </div>
</main>

<style>
  .login {
    --l-page: light-dark(var(--color-zinc-100), #080b11);
    --l-card: light-dark(var(--color-white), #111625);
    --l-border: light-dark(var(--color-zinc-300), #1f293d);
    --l-fg: light-dark(var(--color-zinc-900), #f3f4f6);
    --l-fg-2: light-dark(var(--color-zinc-600), #9ca3af);
    --l-accent: #6366f1;
    display: grid;
    place-items: center;
    min-height: 100vh;
    padding: 1rem;
    background: var(--l-page);
    color: var(--l-fg);
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
    max-width: 24rem;
    padding: 2rem;
    border: 1px solid var(--l-border);
    border-radius: var(--radius-lg);
    background: var(--l-card);
  }
  h1 { font-size: var(--text-2xl); font-weight: var(--font-weight-bold); line-height: 1.2; }
  .lead { font-size: var(--text-sm); color: var(--l-fg-2); }
  .notice {
    padding: 0.75rem;
    font-size: var(--text-sm);
    border-radius: var(--radius-md);
    color: light-dark(var(--color-amber-700), #fbbf24);
    background: light-dark(var(--color-amber-50), #231c2a);
    border: 1px solid light-dark(var(--color-amber-200), #3e2422);
  }
  .github {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.625rem 1rem;
    font-size: var(--text-sm);
    font-weight: var(--font-weight-semibold);
    color: #fff;
    background: var(--l-accent);
    border-radius: var(--radius-md);
    &:hover { background: #4f46e5; }
    &:focus-visible { outline: 2px solid var(--l-accent); outline-offset: 2px; }
  }
</style>
