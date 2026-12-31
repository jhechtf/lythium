import type { Attachment } from 'svelte/attachments';

export type TopEdge = {
  /** Some of the element is above the line. */
  crossing: boolean;
  /** All of the element is above the line: it has scrolled out of view. */
  past: boolean;
};

/**
 * Reports where an element is relative to a line `top` pixels below the top of
 * the viewport, say the bottom edge of a sticky header.
 */
export function topEdge(
  top: number,
  onchange: (edge: TopEdge) => void,
): Attachment<Element> {
  return (element) => {
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        const box = entry.boundingClientRect;
        onchange({
          crossing: box.top < top,
          past: !entry.isIntersecting && box.bottom <= top,
        });
      },
      {
        root: document,
        rootMargin: `-${top}px 0px 0px 0px`,
        threshold: [0, 1],
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  };
}
