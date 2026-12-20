<script lang="ts">
  import { page } from '$app/state';

  // Path and query only, so "try again" stays on this site and reruns the
  // same signed-in lookup.
  const retry = $derived(page.url.pathname + page.url.search);
</script>

{#if page.status === 404}
  <!--
    GitHub answers 404 for a PR that doesn't exist, a repository the token
    can't see, and a repository the App isn't installed on. Those cases are
    indistinguishable here, so the copy is deliberately conditional and the
    same for all of them.
  -->
  <section class="not-found" aria-labelledby="not-found-title">
    <h1 id="not-found-title">Pull request not found</h1>
    <p>
      We couldn't load this pull request. Check that the URL is correct and
      that your GitHub account has access to the repository.
    </p>
    <p>
      If this repository uses Lythium, make sure the Lythium GitHub App is
      installed and configured for it, then try again.
    </p>
    <a href={retry}>Try again</a>
  </section>
{:else}
  <!-- Same output as SvelteKit's default error page. -->
  <h1>{page.status}</h1>
  <p>{page.error?.message}</p>
{/if}

<style>
  .not-found {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 40rem;
    padding: 48px 24px;
    color: light-dark(#0f172a, #c9d1d9);
    font-size: 14px;

    & h1 {
      font-size: 18px;
      font-weight: var(--font-weight-bold);
    }

    & a {
      align-self: flex-start;
      color: light-dark(#2563eb, #58a6ff);
    }
  }
</style>
