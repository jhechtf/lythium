<script lang="ts">
  import {
    commands,
    type RegisterCommandArgs,
    registerCommand,
  } from './command.svelte.js';

  // Test wrapper: stands in for a page section that owns a command for as long
  // as it is mounted.
  let { command, group }: { command: RegisterCommandArgs; group?: string } =
    $props();

  $effect(() => {
    const unregister = registerCommand(command);
    if (group) commands.addToGroup(command.command, group);
    return unregister;
  });
</script>
