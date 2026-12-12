/**
 * The Journey trail: the path of topics the person has moved through in this exploration session, shown as
 * breadcrumbs and walked with Back.
 *
 * It is a plain list of node ids (the first is always the root). Every operation is a pure function from one
 * list to the next, so the workspace can keep the trail in ordinary React state and the behaviour can be tested
 * without a browser.
 *
 * The trail records *where the person has been*; the discovered nodes and relationships live in the workspace
 * and are never touched by moving along the trail. Going back or jumping to a breadcrumb only shortens the trail.
 */

/** Longest trail kept. When exceeded the oldest entries after the root are dropped. */
export const MAX_TRAIL_LENGTH = 30;

export function createTrail(rootId: string): string[] {
  return [rootId];
}

/** Appends a visited topic. The same topic twice in a row, and empty ids, are ignored. */
export function visitTopic(trail: readonly string[], id: string): string[] {
  if (!id) return [...trail];
  if (trail.length === 0) return [id];
  if (trail[trail.length - 1] === id) return [...trail];
  const next = [...trail, id];
  if (next.length <= MAX_TRAIL_LENGTH) return next;
  return [next[0], ...next.slice(next.length - (MAX_TRAIL_LENGTH - 1))];
}

export function canGoBack(trail: readonly string[]): boolean {
  return trail.length > 1;
}

/** The trail after one Back step (unchanged when already at the start). */
export function goBack(trail: readonly string[]): string[] {
  return trail.length > 1 ? trail.slice(0, -1) : [...trail];
}

/** The trail after choosing the breadcrumb at `index`: everything after it is dropped. */
export function jumpToIndex(trail: readonly string[], index: number): string[] {
  if (!Number.isInteger(index) || index < 0 || index >= trail.length) {
    return [...trail];
  }
  return trail.slice(0, index + 1);
}

/** Returning to the root collapses the trail to the root alone. */
export function returnToRoot(rootId: string): string[] {
  return createTrail(rootId);
}

export function currentTopic(trail: readonly string[]): string | null {
  return trail.length > 0 ? trail[trail.length - 1] : null;
}

/**
 * The trail as it can be shown: entries whose node no longer exists are dropped, repeats in a row collapse, and the
 * root always leads.
 */
export function resolveTrail(
  trail: readonly string[],
  existingIds: ReadonlySet<string>,
  rootId: string
): string[] {
  const resolved: string[] = [rootId];
  for (const id of trail) {
    if (id === rootId && resolved.length === 1) continue;
    if (!existingIds.has(id)) continue;
    if (resolved[resolved.length - 1] === id) continue;
    resolved.push(id);
  }
  return resolved;
}
