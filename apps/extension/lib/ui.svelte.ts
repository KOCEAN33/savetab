import { SvelteSet } from 'svelte/reactivity';
import {
  placeItems,
  removeDuplicates,
  restoreFromTrash,
  trashItems,
  undoChange,
  undoOf,
  type Id,
  type Item,
  type ItemRecord,
  type ListView,
  type Place,
  type Tx,
  type Undo,
} from '@savetab/core';
import { transact } from './db';
import { t, tn } from './i18n';
import { countOf, placedText } from './names';
import { touchRecent } from './recent';

/** Which row has its title or notes editor open. One editor at a time across the page. */
export const editing = $state<{ title: Id | null; notes: Id | null }>({ title: null, notes: null });

/** Items waiting for a destination in the move or copy dialog. */
export const chooser = $state<{ ids: Id[]; mode: 'move' | 'copy' | null }>({ ids: [], mode: null });

/** The picked links, or the picked groups, or picked rows of the trash. Never two of these, since they go to different places. */
export const selection = new SvelteSet<Id>();
type PickKind = Item['kind'] | 'trash';
let selectedKind: PickKind = 'tab';

export function pick(kind: PickKind, id: Id, on: boolean): void {
  if (selectedKind !== kind) selection.clear();
  selectedKind = kind;
  if (on) selection.add(id);
  else selection.delete(id);
}

export function pickOnly(kind: PickKind, ids: Iterable<Id>): void {
  const next = new Set(ids);
  selectedKind = kind;
  for (const id of selection) if (!next.has(id)) selection.delete(id);
  for (const id of next) selection.add(id);
}

/** Picked items in list order, top to bottom through every folder. */
export function picked(view: ListView): Item[] {
  if (selection.size === 0) return [];
  const groups = view.groups(null);
  const all: Item[] = selectedKind === 'tab' ? groups.flatMap((g) => view.tabs(g.id)) : groups;
  return all.filter((i) => selection.has(i.id));
}

/** Picked rows of the trash, as drawn. */
export function pickedTrash(view: ListView): ItemRecord[] {
  return view.trashed.filter((r) => selection.has(r.id));
}

/**
 * The items an action started on the row `id` applies to: every picked item when `id` is picked,
 * else `id` alone, as in a file manager. Every row action that can take more than one item,
 * a drag, a menu entry, a delete button, resolves its items here.
 */
export function targets(view: ListView, id: Id): Item[] {
  const item = view.get(id);
  if (!item) return [];
  return selection.has(id) ? picked(view) : [item];
}

/** The tick or group head whose right-click menu is open, and where. */
export const selectMenu = $state<{ id: Id | null; x: number; y: number }>({ id: null, x: 0, y: 0 });

export function openSelectMenu(e: MouseEvent, id: Id): void {
  e.preventDefault();
  Object.assign(selectMenu, { id, x: e.clientX, y: e.clientY });
}

/** The `menu.id` of "Unsorted", which is a place with no record. */
export const ROOT = 'root';

/** The row whose action menu is open, and the button it hangs from. One menu for the whole page. `sort` opens the sort orders of a folder. */
export const menu = $state<{ id: Id | null; anchor: HTMLElement | null; sort: boolean }>({ id: null, anchor: null, sort: false });

export function toggleMenu(id: Id, anchor: HTMLElement, sort = false): void {
  const open = menu.id === id && menu.sort === sort;
  Object.assign(menu, open ? { id: null, anchor: null } : { id, anchor, sort });
}

/** Run a mutation from a UI event and show its error, such as a locked group refusing a change. */
export function act<T>(fn: Parameters<typeof transact<T>>[0]): Promise<T | undefined> {
  return transact(fn).catch((err) => {
    alert(err instanceof Error ? err.message : String(err));
    return undefined;
  });
}

interface Result {
  text: string;
  undo?: Undo;
  /** A group this change left without a name, which the line offers to name. */
  unnamed?: Id | null;
}

/** What the last change did, for the line that says so and undoes it. */
class ResultLine {
  now = $state.raw<Result | null>(null);
}
export const result = new ResultLine();

/** Links that just landed. Their rows show it once, then leave the set. */
export const landed = new SvelteSet<Id>();

/** Run a mutation, say what it did, and keep what undoes all of it. */
export async function change<T>(fn: (tx: Tx) => Promise<T>, say: (out: T) => Omit<Result, 'undo'>): Promise<T | undefined> {
  const done = await act(async (tx) => ({ out: await fn(tx), undo: await undoOf(tx) }));
  if (!done) return undefined;
  result.now = { ...say(done.out), ...(done.undo.length > 0 ? { undo: done.undo } : {}) };
  return done.out;
}

export async function undoLast(): Promise<void> {
  const undo = result.now?.undo;
  result.now = null;
  landed.clear();
  if (undo) await act((tx) => undoChange(tx, undo));
}

/** Move or copy items to a place, from a drop, the dialog, or a key. It spends the selection. */
export async function placeAt(view: ListView, ids: Id[], place: Place, copy: boolean): Promise<void> {
  const first = view.get(ids[0]!);
  if (!first) return;
  selection.clear();
  const sorted = !copy && first.kind === 'group' && first.parentId === null && place.parentId !== null && !first.title;
  const done = await change(
    (tx) => placeItems(tx, ids, place, copy),
    (out) => ({ text: placedText(view, place, first.kind, copy, out), unnamed: out.group ?? (sorted ? first.id : null) }),
  );
  if (!done) return;
  landed.clear();
  if (first.kind === 'tab') for (const id of done.ids) landed.add(id);
  if (first.kind === 'tab' && place.parentId && !place.newGroup) void touchRecent(place.parentId);
}

export async function trash(items: Item[]): Promise<void> {
  if (items.length === 0) return;
  const ids = items.map((i) => i.id);
  selection.clear();
  await change(
    (tx) => trashItems(tx, ids),
    () => ({ text: t('trashedItems', { what: countOf(items[0]!.kind, ids.length) }) }),
  );
}

/** Move rows of the trash back to where they were. It spends the selection. */
export async function moveBack(ids: Id[]): Promise<void> {
  selection.clear();
  await change(
    (tx) => restoreFromTrash(tx, ids),
    () => ({ text: tn('movedBack', ids.length) }),
  );
}

/** Trash duplicate links under each scope, null for the whole list, and say how many there were. */
export async function dedupe(scopes: (Id | null)[]): Promise<void> {
  await change(
    async (tx) => {
      let n = 0;
      for (const scope of scopes) n += await removeDuplicates(tx, scope);
      return n;
    },
    (n) => ({ text: n > 0 ? tn('trashedDuplicates', n) : t('noDuplicates') }),
  );
}
