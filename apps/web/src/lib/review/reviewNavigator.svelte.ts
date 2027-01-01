import { getContext, setContext, tick, untrack } from 'svelte';

/**
 * Keyboard navigation for the review page (LYT-126): a cursor over the file
 * cards on screen and the diff lines in the one it is on.
 *
 * The view on screen (all files, or one review group) registers a scope that
 * lists its cards in order. The cursor only moves, opens and closes cards and
 * marks where it is; it never saves anything.
 */

/** One file card in the order it is shown. */
export type NavItem = {
  /** Unique among the scope's cards; a group can show the same path twice. */
  key: string;
  path: string;
};

export type NavScope = {
  items: () => readonly NavItem[];
  /** The card's `<details>` element. */
  element: (key: string) => HTMLElement | null;
  /** The cursor moved onto a card, e.g. to select it in the file tree. */
  onfocus?: (key: string) => void;
  /** Esc with nothing left to close: leave this view. Returns whether it did. */
  back?: () => boolean;
};

export type NavFocus = {
  path: string;
  /** The focused line's number on its side of the diff, when one is focused. */
  line: number | null;
};

/** Where the cursor is drawn; styled in app.css. */
export const CURSOR_ATTR = 'data-review-cursor';

const ROWS = '.diff-line, .shiki-hunk .line';
/** Rows in review threads and composers aren't the diff's own. */
const NOT_DIFF = '.thread, [data-comment-slot], .comment-host, .inline';

/**
 * The card's diff lines in reading order, without the blanks that keep the
 * side-by-side halves level. Side by side, each row reads old then new.
 */
export function lineRows(card: HTMLElement): HTMLElement[] {
  const rows = [...card.querySelectorAll<HTMLElement>(ROWS)].filter(
    (row) => !row.classList.contains('blank') && !row.closest(NOT_DIFF),
  );
  if (!card.querySelector('.split')) return rows;
  const at = new Map(rows.map((row) => [row, row.getBoundingClientRect()]));
  return rows.toSorted((a, b) => {
    const ra = at.get(a) as DOMRect;
    const rb = at.get(b) as DOMRect;
    return Math.round(ra.top - rb.top) || ra.left - rb.left;
  });
}

/** The row's line number on its own side of the diff. */
export function lineNumber(row: HTMLElement): number | null {
  // DiffLine sets `data-line`; Shiki rows carry their comment target.
  const value = row.dataset.line ?? row.dataset.commentLine;
  const number = Number(value);
  return value && Number.isInteger(number) ? number : null;
}

/** What a row's Enter opens: its comment button, when it can be used. */
function commentButton(row: HTMLElement): HTMLButtonElement | null {
  const button =
    row.querySelector<HTMLButtonElement>('.comment-add') ??
    row.closest('.row')?.querySelector<HTMLButtonElement>(':scope > .add') ??
    null;
  if (!button || button.disabled) return null;
  return getComputedStyle(button).display === 'none' ? null : button;
}

const EDITABLE =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const MODAL =
  'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';
/** Elements that act on Enter or arrow keys themselves. */
const NATIVE_KEYS =
  'button, a[href], summary, [role="button"], [role="link"], [role="tree"], [role="treeitem"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="radiogroup"], [role="tablist"], [role="slider"], [role="spinbutton"]';

/**
 * Whether a review shortcut must leave this key alone: text fields, comment
 * editors, open dialogs (the command palette included) and modified keys keep
 * theirs. `native` also leaves Enter and arrows to the focused control.
 */
export function keyBelongsElsewhere(
  event: KeyboardEvent,
  { native = false }: { native?: boolean } = {},
): boolean {
  if (event.defaultPrevented || event.isComposing) return true;
  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  if (document.querySelector('dialog[open]')) return true;
  const targets = [event.target, document.activeElement];
  for (const target of targets) {
    if (!(target instanceof Element)) continue;
    if (target.closest(EDITABLE) || target.closest(MODAL)) return true;
    if (native && target.closest(NATIVE_KEYS)) return true;
  }
  return false;
}

const clamp = (n: number, max: number) => Math.min(Math.max(n, 0), max);

export class ReviewNavigator {
  #scopes = $state.raw<NavScope[]>([]);
  /** The card the cursor is on. */
  fileKey = $state<string | null>(null);
  /** The focused line, as an index into the card's `lineRows`. */
  lineIndex = $state<number | null>(null);
  #line = $state<number | null>(null);
  #version: string | undefined;
  #observer: MutationObserver | null = null;
  #observed: Element | null = null;
  #queued = false;

  get scope(): NavScope | null {
    return this.#scopes.at(-1) ?? null;
  }

  /** The cursor's card and line, for the focus readout. */
  get focus(): NavFocus | null {
    const key = this.fileKey;
    const item =
      key === null ? null : this.scope?.items().find((i) => i.key === key);
    if (!item) return null;
    return {
      path: item.path,
      line: this.lineIndex === null ? null : this.#line,
    };
  }

  /** Makes `scope` the one the keys act on until the returned function runs. */
  register(scope: NavScope): () => void {
    // Views register from effects, which mustn't depend on the cursor.
    untrack(() => {
      this.#scopes = [...this.#scopes, scope];
    });
    return () =>
      untrack(() => {
        if (this.scope === scope) this.reset();
        this.#scopes = this.#scopes.filter((s) => s !== scope);
      });
  }

  /**
   * Call when the scope's cards change. A new `version` (another group, or a
   * new layout) starts over; otherwise the cursor stays unless its card left.
   */
  reconcile(keys: readonly string[], version: string) {
    untrack(() => {
      if (version !== this.#version) {
        this.reset();
        this.#version = version;
      } else if (this.fileKey !== null && !keys.includes(this.fileKey)) {
        this.reset();
      } else {
        this.#schedulePaint();
      }
    });
  }

  /**
   * Puts the cursor on the card `key`, as when it's picked outside the keys
   * (say from the guided review sidebar). False when the view has no such card.
   */
  moveTo(key: string): boolean {
    if (!this.scope?.items().some((i) => i.key === key)) return false;
    this.fileKey = key;
    this.lineIndex = null;
    this.#paint();
    return true;
  }

  /** Clears the cursor; the next view to reconcile starts fresh. */
  reset() {
    this.#version = undefined;
    this.#clear();
  }

  /** Clears the cursor but keeps the view's version, so its cards stay current. */
  #clear() {
    this.fileKey = null;
    this.lineIndex = null;
    this.#line = null;
    this.#paint();
  }

  dispose() {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#observed = null;
    for (const el of document.querySelectorAll(`[${CURSOR_ATTR}]`)) {
      el.removeAttribute(CURSOR_ATTR);
    }
  }

  /** J: the next card, or the first. Clamped at the last. */
  nextFile(): boolean {
    return this.#stepFile(1);
  }

  /** K: the previous card, or the first. Clamped at the first. */
  previousFile(): boolean {
    return this.#stepFile(-1);
  }

  /** ↓: the next line of an open card. False leaves the key to scroll the page. */
  nextLine(): boolean {
    return this.#stepLine(1);
  }

  /** ↑: the previous line of an open card. */
  previousLine(): boolean {
    return this.#stepLine(-1);
  }

  /** Enter: open a closed card, step into an open one, or open a line's comment box. */
  open(): boolean {
    const card = this.#card();
    if (!card) return false;
    if (!isOpen(card)) {
      setOpen(card, true);
      this.#afterRender(() => card.scrollIntoView({ block: 'nearest' }));
      return true;
    }
    const rows = lineRows(card);
    if (this.lineIndex === null) {
      if (rows.length === 0) return false;
      this.lineIndex = 0;
      this.#paint();
      rows[0].scrollIntoView({ block: 'nearest' });
      return true;
    }
    const row = rows[clamp(this.lineIndex, rows.length - 1)];
    const button = row && commentButton(row);
    if (!button) return false;
    button.click();
    // Typing goes straight into the comment box it opened.
    const label = button.getAttribute('aria-label');
    void tick().then(() => {
      if (!label || document.activeElement instanceof HTMLTextAreaElement) {
        return;
      }
      for (const field of card.querySelectorAll('textarea')) {
        if (field.getAttribute('aria-label') === label) field.focus();
      }
    });
    return true;
  }

  /** Esc: leave the line, then close the card, then leave the view. */
  back(): boolean {
    const card = this.#card();
    if (this.lineIndex !== null) {
      this.lineIndex = null;
      this.#paint();
      return true;
    }
    if (card && isOpen(card)) {
      setOpen(card, false);
      this.#afterRender(() => card.scrollIntoView({ block: 'nearest' }));
      return true;
    }
    if (this.scope?.back?.()) {
      this.reset();
      return true;
    }
    if (this.fileKey !== null) {
      this.#clear();
      return true;
    }
    return false;
  }

  #card(): HTMLElement | null {
    if (this.fileKey === null) return null;
    return this.scope?.element(this.fileKey) ?? null;
  }

  #stepFile(delta: 1 | -1): boolean {
    const scope = this.scope;
    const items = scope?.items() ?? [];
    if (!scope || items.length === 0) return false;
    const at = items.findIndex((i) => i.key === this.fileKey);
    const next = items[at < 0 ? 0 : clamp(at + delta, items.length - 1)];
    this.fileKey = next.key;
    this.lineIndex = null;
    scope.onfocus?.(next.key);
    this.#afterRender(() =>
      scope.element(next.key)?.scrollIntoView({ block: 'start' }),
    );
    return true;
  }

  #stepLine(delta: 1 | -1): boolean {
    const card = this.#card();
    if (!card || !isOpen(card)) return false;
    const rows = lineRows(card);
    if (rows.length === 0) return false;
    const index =
      this.lineIndex === null
        ? delta > 0
          ? 0
          : rows.length - 1
        : clamp(this.lineIndex + delta, rows.length - 1);
    this.lineIndex = index;
    this.#paint();
    rows[index].scrollIntoView({ block: 'nearest' });
    return true;
  }

  #afterRender(then: () => void) {
    void tick().then(() => {
      this.#paint();
      then();
    });
  }

  #schedulePaint() {
    if (this.#queued) return;
    this.#queued = true;
    queueMicrotask(() => {
      this.#queued = false;
      this.#paint();
    });
  }

  /** Draws the cursor, and keeps it drawn while the card's rows re-render. */
  #paint() {
    if (typeof document === 'undefined') return;
    for (const el of document.querySelectorAll(`[${CURSOR_ATTR}]`)) {
      el.removeAttribute(CURSOR_ATTR);
    }
    const card = this.#card();
    this.#observe(card);
    if (!card) {
      this.#line = null;
      return;
    }
    card.setAttribute(CURSOR_ATTR, 'file');
    if (this.lineIndex === null || !isOpen(card)) {
      if (this.lineIndex !== null) this.lineIndex = null;
      this.#line = null;
      return;
    }
    const rows = lineRows(card);
    if (rows.length === 0) {
      this.lineIndex = null;
      this.#line = null;
      return;
    }
    const index = clamp(this.lineIndex, rows.length - 1);
    if (index !== this.lineIndex) this.lineIndex = index;
    rows[index].setAttribute(CURSOR_ATTR, 'line');
    this.#line = lineNumber(rows[index]);
  }

  #observe(card: HTMLElement | null) {
    if (card === this.#observed) return;
    this.#observer?.disconnect();
    this.#observed = card;
    if (!card) return;
    this.#observer ??= new MutationObserver(() => this.#schedulePaint());
    // Opening, closing or re-highlighting the card replaces its rows.
    this.#observer.observe(card, { childList: true, subtree: true });
    // A re-render can also swap the card itself; other cards' rows don't matter.
    if (card.parentElement) {
      this.#observer.observe(card.parentElement, { childList: true });
    }
  }
}

const isOpen = (card: HTMLElement) =>
  card instanceof HTMLDetailsElement ? card.open : true;

function setOpen(card: HTMLElement, open: boolean) {
  if (card instanceof HTMLDetailsElement) card.open = open;
}

const KEY = Symbol('review-navigator');

/** Provides the review page's navigator to the views below it. */
export function setReviewNavigator(navigator: ReviewNavigator) {
  setContext(KEY, navigator);
}

/** The page's navigator; undefined outside the review page (stories, tests). */
export function getReviewNavigator(): ReviewNavigator | undefined {
  return getContext<ReviewNavigator | undefined>(KEY);
}
