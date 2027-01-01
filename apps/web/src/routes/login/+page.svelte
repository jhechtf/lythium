<script lang="ts">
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
      <!-- The GitHub mark, inlined: lucide dropped brand icons in v1. -->
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"
        />
        <path d="M9 18c-4.51 2-5-2-7-2" />
      </svg>
      Login with GitHub
    </a>
  </div>
</main>

<style>
  .login {
    --login-page-background: light-dark(var(--color-zinc-100), #080b11);
    --login-card-background: light-dark(var(--color-white), #111625);
    --login-border: light-dark(var(--color-zinc-300), #1f293d);
    --login-text: light-dark(var(--color-zinc-900), #f3f4f6);
    --login-text-secondary: light-dark(var(--color-zinc-600), #9ca3af);
    --login-accent: #6366f1;
    --login-button-text: #fff;
    --login-button-hover-background: #4f46e5;
    --login-notice-text: light-dark(var(--color-amber-700), #fbbf24);
    --login-notice-background: light-dark(var(--color-amber-50), #231c2a);
    --login-notice-border: light-dark(var(--color-amber-200), #3e2422);
    display: grid;
    place-items: center;
    min-height: 100vh;
    padding: 1rem;
    background: var(--login-page-background);
    color: var(--login-text);
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
    max-width: 24rem;
    padding: 2rem;
    border: 1px solid var(--login-border);
    border-radius: var(--radius-lg);
    background: var(--login-card-background);
  }
  h1 { font-size: var(--text-2xl); font-weight: var(--font-weight-bold); line-height: 1.2; }
  .lead { font-size: var(--text-sm); color: var(--login-text-secondary); }
  .notice {
    padding: 0.75rem;
    font-size: var(--text-sm);
    border-radius: var(--radius-md);
    color: var(--login-notice-text);
    background: var(--login-notice-background);
    border: 1px solid var(--login-notice-border);
  }
  .github {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    padding: 0.625rem 1rem;
    font-size: var(--text-sm);
    font-weight: var(--font-weight-semibold);
    color: var(--login-button-text);
    background: var(--login-accent);
    border-radius: var(--radius-md);
    &:hover { background: var(--login-button-hover-background); }
    &:focus-visible { outline: 2px solid var(--login-accent); outline-offset: 2px; }
  }
</style>
