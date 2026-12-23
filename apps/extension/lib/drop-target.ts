import { TOP, type Before, type Id, type Item, type ListView, type Place } from '@savetab/core';

/** What a drag carries: links, groups, or folders, never a mix. */
export interface Dragged {
  kind: Item['kind'];
  ids: Id[];
  copy: boolean;
}

/** What the pointer is on, read from the page. `after` is true past the middle of the thing. */
export type Hit =
  /** A row of the tree. A null id is "Unsorted". */
  | { on: 'tree'; id: Id | null; after: boolean }
  /** The "+ New group" row of a folder. */
  | { on: 'newGroup'; id: Id }
  | { on: 'tab'; id: Id; after: boolean }
  /** A group's panel. `tab` is the drawn link at or above the pointer, and `head` a point above all of them. */
  | { on: 'group'; id: Id; after: boolean; head: boolean; tab: Id | null }
  /** Empty space of the page. `next` is the first group below the pointer, or after the page's last one. */
  | { on: 'blank'; next: Id | null; below: boolean };

/** Which element shows the target, and where on it. */
export interface Mark {
  on: Hit['on'];
  id: Id | null;
  edge: 'before' | 'after' | 'into';
}

export type Spot = { place: Place; mark: Mark } | { locked: true };

const LOCKED: Spot = { locked: true };

/** Moving items leave their places, so an item that stays marks the spot. */
const still = (siblings: Item[], moving: ReadonlySet<Id>): Id | null => siblings.find((s) => !moving.has(s.id))?.id ?? null;

const isPinned = (item: Item | undefined) => item !== undefined && item.kind !== 'tab' && item.pinnedTop;

/** A locked group, or a link in one, which only a copy may take out. */
export function isHeld(view: ListView, item: Item): boolean {
  const group = item.kind === 'tab' ? view.get(item.parentId!) : item;
  return group?.kind === 'group' && group.locked;
}

export function groupsOf(view: ListView, parentId: Id | null): Item[] {
  return view.children(parentId).filter((i) => i.kind === 'group');
}

const topFolders = (view: ListView): Item[] => view.children(null).filter((i) => i.kind === 'folder');

/** The top-level folder `id` is in, itself included. */
function rootOf(view: ListView, id: Id): Id {
  return view.path(id)[0]?.id ?? id;
}

/**
 * The place beside a sibling. Pinned items stay above the rest whatever their order, so a place on
 * the other side of that border moves to it, and the mark with it.
 */
function beside(
  on: Mark['on'],
  parentId: Id | null,
  siblings: Item[],
  at: number,
  moving: { ids: Id[]; copy: boolean; pinned: boolean },
): Extract<Spot, { place: Place }> {
  const border = siblings.filter(isPinned).length;
  const i = moving.pinned ? Math.min(at, border) : Math.max(at, border);
  const section = moving.pinned ? siblings.slice(i, border) : siblings.slice(i);
  const before = still(section, new Set(moving.copy ? [] : moving.ids));
  const next = siblings[i];
  const mark: Mark = next ? { on, id: next.id, edge: 'before' } : { on, id: siblings.at(-1)?.id ?? null, edge: 'after' };
  return { place: { parentId, before }, mark };
}

/** The spot for a sibling the pointer is on: the mark stays on that sibling unless the pin border moved it. */
function besideHit(
  hit: { on: Mark['on']; id: Id; after: boolean },
  parentId: Id | null,
  siblings: Item[],
  moving: { ids: Id[]; copy: boolean; pinned: boolean },
): Spot {
  const at = siblings.findIndex((s) => s.id === hit.id) + (hit.after ? 1 : 0);
  const spot = beside(hit.on, parentId, siblings, at, moving);
  if (hit.after && spot.mark.id === siblings[at]?.id) spot.mark = { on: hit.on, id: hit.id, edge: 'after' };
  return spot;
}

function newGroup(parentId: Id | null, mark: Mark, before: Before = TOP): Spot {
  return { place: { parentId, before, newGroup: true }, mark };
}

function tabSpot(view: ListView, drag: Dragged, hit: Hit, here: Id | null): Spot | null {
  const moving = new Set(drag.copy ? [] : drag.ids);
  if (hit.on === 'newGroup') return newGroup(hit.id, { on: 'newGroup', id: hit.id, edge: 'into' });
  if (hit.on === 'tree') {
    const item = hit.id === null ? null : view.get(hit.id);
    if (item === undefined) return null;
    const mark: Mark = { on: 'tree', id: hit.id, edge: 'into' };
    if (item?.kind !== 'group') return newGroup(hit.id, mark);
    return item.locked ? LOCKED : { place: { parentId: item.id, before: null }, mark };
  }
  if (hit.on === 'blank') {
    const open = here === null ? null : view.get(here);
    if (open === undefined) return null;
    if (open?.kind === 'group') {
      return open.locked ? LOCKED : { place: { parentId: open.id, before: null }, mark: { on: 'group', id: open.id, edge: 'into' } };
    }
    const groups = groupsOf(view, here);
    const next = groups.findIndex((g) => g.id === hit.next);
    const spot = beside('group', here, groups, next === -1 ? groups.length : next, { ids: [], copy: true, pinned: false });
    const mark: Mark = hit.below ? { on: 'blank', id: null, edge: 'into' } : spot.mark;
    return newGroup(here, mark, spot.place.before);
  }
  const groupId = hit.on === 'group' ? hit.id : view.get(hit.id)?.parentId;
  const group = groupId ? view.get(groupId) : undefined;
  if (group?.kind !== 'group') return null;
  if (group.locked) return LOCKED;
  const tabs = view.tabs(group.id);
  const tabHit = hit.on === 'tab' ? hit : { id: hit.head ? tabs[0]?.id : hit.tab, after: !hit.head };
  const i = tabs.findIndex((x) => x.id === tabHit.id);
  // Folded or empty: no link to land beside.
  if (i === -1) return { place: { parentId: group.id, before: null }, mark: { on: 'group', id: group.id, edge: 'into' } };
  return {
    place: { parentId: group.id, before: still(tabs.slice(tabHit.after ? i + 1 : i), moving) },
    mark: { on: 'tab', id: tabs[i]!.id, edge: tabHit.after ? 'after' : 'before' },
  };
}

function groupSpot(view: ListView, drag: Dragged, hit: Hit, here: Id | null): Spot | null {
  const moving = { ids: drag.ids, copy: drag.copy, pinned: isPinned(view.get(drag.ids[0]!)) };
  if (hit.on === 'newGroup') return { place: { parentId: hit.id, before: null }, mark: { on: 'newGroup', id: hit.id, edge: 'into' } };
  if (hit.on === 'blank') {
    if (here !== null && view.get(here)?.kind !== 'folder') return null;
    const groups = groupsOf(view, here);
    const next = groups.findIndex((g) => g.id === hit.next);
    return beside('group', here, groups, next === -1 ? groups.length : next, moving);
  }
  if (hit.on === 'tab') return null;
  if (hit.id === null) {
    if (!drag.copy && drag.ids.every((id) => view.get(id)?.parentId === null)) return null;
    return { place: { parentId: null, before: TOP }, mark: { on: 'tree', id: null, edge: 'into' } };
  }
  const item = view.get(hit.id);
  if (!item || drag.ids.includes(item.id)) return null;
  if (item.kind === 'folder') return { place: { parentId: item.id, before: null }, mark: { on: 'tree', id: item.id, edge: 'into' } };
  return besideHit({ on: hit.on, id: item.id, after: hit.after }, item.parentId, groupsOf(view, item.parentId), moving);
}

/** Folders have one level: a folder lands beside another, never in it. */
function folderSpot(view: ListView, drag: Dragged, hit: Hit): Spot | null {
  if (hit.on !== 'tree' || hit.id === null || view.get(hit.id)?.kind !== 'folder') return null;
  const top = rootOf(view, hit.id);
  if (drag.ids.includes(top)) return null;
  const moving = { ids: drag.ids, copy: drag.copy, pinned: isPinned(view.get(drag.ids[0]!)) };
  return besideHit({ ...hit, id: top }, null, topFolders(view), moving);
}

/**
 * Where a drop at the pointer lands and what marks it, or null where nothing can land. `here` is
 * the open place: a folder, a group, or null for "Unsorted".
 */
export function dropSpot(view: ListView, drag: Dragged, hit: Hit | null, here: Id | null): Spot | null {
  if (!hit || drag.ids.length === 0) return null;
  if (drag.kind === 'tab') return tabSpot(view, drag, hit, here);
  return drag.kind === 'group' ? groupSpot(view, drag, hit, here) : folderSpot(view, drag, hit);
}

/** The place one step up or down from where the item is: past a sibling, or for a link into the next group of `groups`. */
export function stepPlace(view: ListView, id: Id, step: -1 | 1, groups: Id[]): Place | null {
  const item = view.get(id);
  if (!item) return null;
  if (item.kind === 'tab') {
    const tabs = view.tabs(item.parentId!);
    const i = tabs.findIndex((x) => x.id === id) + step;
    if (tabs[i]) return { parentId: item.parentId, before: (step === 1 ? tabs[i + 1]?.id : tabs[i]!.id) ?? null };
    const next = groups[groups.indexOf(item.parentId!) + step];
    const group = next === undefined ? undefined : view.get(next);
    if (group?.kind !== 'group' || group.locked) return null;
    return { parentId: group.id, before: step === 1 ? TOP : null };
  }
  const root = item.kind === 'folder' ? rootOf(view, id) : id;
  const siblings = item.kind === 'folder' ? topFolders(view) : groupsOf(view, item.parentId);
  const section = siblings.filter((s) => isPinned(s) === isPinned(view.get(root)));
  // A folder inside another steps out beside its parent first.
  const i = section.findIndex((s) => s.id === root) + (root === id ? step : 0);
  if (!section[i]) return null;
  const before = step === 1 ? section[i + 1]?.id : section[i]!.id;
  return { parentId: item.kind === 'folder' ? null : item.parentId, before: before ?? null };
}
