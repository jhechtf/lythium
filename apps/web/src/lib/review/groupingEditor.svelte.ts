import type {
  ClusterGranularity,
  ClusterStrategy,
  GenerateGroupsResponse,
} from '@lythium/api/types';
import { SvelteMap } from 'svelte/reactivity';
import {
  acceptPreviewRequest,
  type FilePick,
  groupingError,
  type LineRange,
  pickEntries,
  rangeProblem,
} from './grouping.ts';
import type { ApiError } from './guidedApi.ts';
import type { GuidedReviewState } from './guidedReview.svelte.ts';

export type GroupingMode = 'guided' | 'manual';

/**
 * State of the grouping panels (LYT-49) for one guided review.
 *
 * Guided: generating only previews; nothing is saved until the preview is
 * accepted, which replaces every saved group (after an explicit confirmation
 * when there are any). Manual: each action saves straight away with the
 * group routes. Either way, saved groups are read again afterwards, so the
 * page shows what a reload would. A refused or failed call leaves the saved
 * groups as they were and says why.
 */
export class GroupingEditor {
  mode = $state<GroupingMode>('guided');

  strategy = $state<ClusterStrategy>('feature');
  granularity = $state<ClusterGranularity>('balanced');
  preview = $state.raw<GenerateGroupsResponse | null>(null);
  generating = $state(false);
  generateError = $state<string | null>(null);
  /** Set once accepting would replace saved groups and the user must confirm. */
  confirmingReplace = $state(false);
  accepting = $state(false);
  acceptError = $state<string | null>(null);

  /** Picked files for the next "add to group", by path. Null range: whole file. */
  readonly picks = new SvelteMap<string, LineRange | null>();
  saving = $state(false);
  manualError = $state<string | null>(null);
  /** What the last manual save did, once the API has it. */
  manualNotice = $state<string | null>(null);

  /** The API refused a write: the caller can't change this PR's groups. */
  forbidden = $state(false);

  readonly review: GuidedReviewState;
  /** Bumped to drop the answer of a generation the user moved on from. */
  #run = 0;

  constructor(review: GuidedReviewState) {
    this.review = review;
  }

  get savedGroups() {
    return this.review.groups.state === 'ready'
      ? this.review.groups.data.groups
      : [];
  }

  /** The preview is for another head than the diff on screen. */
  get previewStale(): boolean {
    return !!this.preview && this.preview.headSha !== this.review.headSha;
  }

  /** Writes are off: new commits since the page loaded, or no permission. */
  get writesBlocked(): boolean {
    return this.review.stale || this.forbidden;
  }

  /**
   * After a save: the write routes save at the PR's current head, so a push
   * since the page loaded means the change landed on newer commits.
   */
  #movedOn(): string {
    return this.review.stale
      ? ' The pull request has new commits, so it was saved for those; reload to see them.'
      : '';
  }

  #failed(error: ApiError): string {
    if (error.status === 403) this.forbidden = true;
    return groupingError(error);
  }

  /** Asks for a preview with the current settings. Saves nothing. */
  async generate(regenerate = false): Promise<void> {
    if (this.writesBlocked) return;
    const run = ++this.#run;
    this.generating = true;
    this.generateError = null;
    this.acceptError = null;
    this.confirmingReplace = false;
    try {
      const result = await this.review.api.generateGroups({
        strategy: this.strategy,
        granularity: this.granularity,
        ...(regenerate && { regenerate: true }),
      });
      if (run !== this.#run) return;
      if (result.ok) this.preview = result.data;
      else this.generateError = this.#failed(result.error);
    } finally {
      if (run === this.#run) this.generating = false;
    }
  }

  /** Drops the preview (and any generation in flight). Saves nothing. */
  discardPreview() {
    this.#run++;
    this.preview = null;
    this.generating = false;
    this.generateError = null;
    this.confirmingReplace = false;
    this.acceptError = null;
  }

  /**
   * Saves the preview as the PR's groups, replacing the saved ones. When
   * there are saved groups, the first call only asks for confirmation; call
   * again (or `confirmingReplace = false` to back out). True once saved.
   */
  async accept(): Promise<boolean> {
    const preview = this.preview;
    if (!preview || this.accepting || this.writesBlocked) return false;
    if (this.previewStale) {
      this.acceptError =
        'This preview is for other commits than the diff on screen. Reload the page and generate again.';
      return false;
    }
    if (this.savedGroups.length > 0 && !this.confirmingReplace) {
      this.confirmingReplace = true;
      return false;
    }
    this.accepting = true;
    this.acceptError = null;
    try {
      const result = await this.review.api.replaceGroups(
        acceptPreviewRequest(preview),
      );
      if (!result.ok) {
        this.acceptError = this.#failed(result.error);
        this.confirmingReplace = false;
        return false;
      }
      // Saved. Show what the API stored, then read it back like a reload.
      this.review.groups = { state: 'ready', data: result.data };
      await this.review.refreshGroups();
      this.preview = null;
      this.confirmingReplace = false;
      return true;
    } finally {
      this.accepting = false;
    }
  }

  /** Picks a whole file, or a range of its new-file lines. */
  pick(path: string, range: LineRange | null = null) {
    this.picks.set(path, range);
    this.manualError = null;
  }

  unpick(path: string) {
    this.picks.delete(path);
  }

  get pickList(): FilePick[] {
    return [...this.picks].map(([path, range]) => ({ path, range }));
  }

  /** A problem with the picks that the API would refuse, or null. */
  get pickProblem(): string | null {
    for (const { path, range } of this.pickList) {
      const problem = range && rangeProblem(range);
      if (problem) return `${path}: ${problem}`;
    }
    return null;
  }

  /** Creates an empty named group, last in order. Its id once saved. */
  async createGroup(name: string): Promise<number | null> {
    const trimmed = name.trim();
    if (!trimmed || this.saving || this.writesBlocked) return null;
    this.saving = true;
    this.manualError = null;
    this.manualNotice = null;
    try {
      const result = await this.review.api.createGroup({ name: trimmed });
      if (!result.ok) {
        this.manualError = this.#failed(result.error);
        return null;
      }
      await this.review.refreshGroups();
      this.manualNotice = `Created “${result.data.name}”.${this.#movedOn()}`;
      return result.data.id;
    } finally {
      this.saving = false;
    }
  }

  /** Adds the picked files and ranges to a group. True once saved. */
  async addPicksTo(groupId: number): Promise<boolean> {
    const picks = this.pickList;
    if (picks.length === 0 || this.saving || this.writesBlocked) return false;
    const problem = this.pickProblem;
    if (problem) {
      this.manualError = problem;
      return false;
    }
    this.saving = true;
    this.manualError = null;
    this.manualNotice = null;
    try {
      const result = await this.review.api.updateGroup(groupId, {
        addFiles: pickEntries(picks),
      });
      if (!result.ok) {
        this.manualError = this.#failed(result.error);
        return false;
      }
      this.picks.clear();
      await this.review.refreshGroups();
      const n = picks.length;
      this.manualNotice = `Added ${n} ${n === 1 ? 'selection' : 'selections'} to “${result.data.name}”.${this.#movedOn()}`;
      return true;
    } finally {
      this.saving = false;
    }
  }
}
