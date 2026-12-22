<script lang="ts" module>
  import type { ClassValue } from 'svelte/elements';

  export type SkeletonProps = {
    /** Size and shape, as Tailwind classes. Defaults to a full-width line. */
    class?: ClassValue;
  };
</script>

<script lang="ts">
  let { class: className = 'h-3 w-full' }: SkeletonProps = $props();
</script>

<!--
  A decorative placeholder bar in the shape of content that is still loading.
  It is hidden from assistive tech: put the loading text in a nearby
  `role="status"` element instead.
-->
<span
  class={[
    'skeleton block shrink-0 rounded-sm bg-selected-token motion-safe:animate-pulse',
    className,
  ]}
  aria-hidden="true"
></span>
