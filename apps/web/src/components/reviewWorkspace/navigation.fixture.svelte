<script lang="ts">
  import type { Component } from 'svelte';
  import {
    type ReviewNavigator,
    setReviewNavigator,
  } from '#lib/review/reviewNavigator.svelte.ts';

  // Test wrapper: a review view under the page's navigator, as on the PR page.
  let {
    navigator,
    view: View,
    viewProps,
  }: {
    navigator: ReviewNavigator;
    // biome-ignore lint/suspicious/noExplicitAny: any review view
    view: Component<any>;
    viewProps: Record<string, unknown>;
  } = $props();

  // svelte-ignore state_referenced_locally
  setReviewNavigator(navigator);
</script>

<View {...viewProps} />
