<script lang="ts">
import AppHeader from '#components/appHeader/appHeader.svelte';
import Rail from '#components/rail/rail.svelte';

let { data, children } = $props();
</script>

<div class="flex min-h-screen max-h-max">
  <Rail />
  <div class="flex min-w-0 flex-1 flex-col">
    <AppHeader viewer={data.viewer} />
    <div class="flex min-w-0 flex-1">
      {@render children?.()}
    </div>
  </div>
</div>
