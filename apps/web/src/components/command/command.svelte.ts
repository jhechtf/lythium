import type { IconProps } from 'lucide-svelte';
import { type Component, untrack } from 'svelte';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';

export type GroupDescriptor = {
  name: string;
  description?: string;
};

export type RegisterCommandArgs = {
  command: string;
  handler: () => void | Promise<void>;
  title: string;
  description?: string;
  icon?: Component<IconProps>;
};

/**
 * Removes a registration. Calling it more than once, or after another
 * registration has taken the same ID, does nothing.
 */
export type UnregisterCommand = () => void;

export class CommandRegistry {
  map: SvelteMap<string, RegisterCommandArgs> = new SvelteMap();

  entities = $derived.by(() => Array.from(this.map.entries()));

  /** Group name to the IDs of the commands in it. */
  groups: SvelteMap<string, SvelteSet<string>> = new SvelteMap();

  [Symbol.iterator]() {
    return this.map.entries();
  }

  get(commandId: string) {
    return this.map.get(commandId);
  }

  has(commandId: string) {
    return this.map.has(commandId);
  }

  /**
   * Registers a command and returns its disposer. A duplicate ID is rejected
   * and gets a disposer that does nothing, so it can never remove the command
   * that holds the ID.
   */
  register(args: RegisterCommandArgs): UnregisterCommand {
    // Writes read the registry untracked, so registering from an `$effect`
    // doesn't make the effect depend on (and rerun for) the registry.
    return untrack(() => {
      if (this.map.has(args.command)) {
        console.error(`command "${args.command}" already registered`);
        return () => {};
      }
      this.map.set(args.command, args);
      return () => this.#unregister(args);
    });
  }

  #unregister(args: RegisterCommandArgs) {
    untrack(() => {
      // Only the registration that holds the ID may remove it.
      if (this.map.get(args.command) !== args) return;
      this.map.delete(args.command);
      for (const name of Array.from(this.groups.keys())) {
        this.removeFromGroup(args.command, name);
      }
    });
  }

  /**
   * Runs a registered command's handler and waits for it to finish. Resolves
   * `false` without running anything when no command has the ID, such as a
   * row picked after its command was removed. Errors from the handler reject.
   */
  async execute(commandId: string): Promise<boolean> {
    const entry = this.map.get(commandId);
    if (!entry) return false;
    await entry.handler();
    return true;
  }

  /**
   * Adds a registered command to a group. Returns `false` when the command
   * isn't registered; adding a member again keeps one membership.
   */
  addToGroup(commandId: string, group: string): boolean {
    return untrack(() => {
      if (!this.has(commandId)) return false;
      let members = this.groups.get(group);
      if (!members) {
        members = new SvelteSet();
        this.groups.set(group, members);
      }
      members.add(commandId);
      return true;
    });
  }

  removeFromGroup(commandId: string, group: string) {
    untrack(() => {
      const members = this.groups.get(group);
      if (!members?.delete(commandId)) return;
      if (members.size === 0) this.groups.delete(group);
    });
  }

  /** The registered commands in a group, in the order they were added. */
  group(group: string): RegisterCommandArgs[] {
    const members = this.groups.get(group);
    if (!members) return [];
    return Array.from(members).flatMap((id) => this.map.get(id) ?? []);
  }

  /** The names of the groups a command belongs to. */
  groupsOf(commandId: string): string[] {
    return Array.from(this.groups.entries())
      .filter(([, members]) => members.has(commandId))
      .map(([name]) => name);
  }
}

export const commands = new CommandRegistry();

/**
 * Registers a command with the palette. Return the disposer from the owning
 * component's `$effect` or `onMount` so the command leaves with it.
 */
export function registerCommand(args: RegisterCommandArgs): UnregisterCommand {
  return commands.register(args);
}
