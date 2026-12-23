import { updateItem, type Id, type Item, type ListView } from '@savetab/core';
import { dropSpot, isHeld, type Hit, type Mark, type Spot } from './drop-target';
import { t } from './i18n';
import { act, menu, placeAt, result, selection, targets } from './ui.svelte';

/** Pixels the pointer moves before a press becomes a drag, so a click stays a click. */
export const DRAG_START = 4;
/** How long the pointer rests on a folder or group of the tree before it opens. */
const HOLD_MS = 700;
/** The strip at the top and bottom of the window that scrolls, in pixels. */
const EDGE = 60;

/** A press on any of these keeps its own meaning. */
const NOT_DRAGGED = 'input, textarea, select, .row-icon, .icon-button, .link-button';

export interface DragHost {
  readonly view: ListView;
  readonly place: Id | null;
  /** The list of `place` is on screen, not a search or another screen. */
  readonly listOpen: boolean;
  onopen(id: Id | null): void;
}

interface Drag {
  items: Item[];
  x: number;
  y: number;
  copy: boolean;
  spot: Spot | null;
}

class DragState {
  /** The drag in progress, which the label at the pointer reads. */
  now = $state.raw<Drag | null>(null);
  /** Look at the pointer again after the page changed under it. */
  refresh = () => {};
}
export const drag = new DragState();

/** The browser sends a click after the release that ends a drag. It opens nothing. */
export function swallowClick(): void {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, { capture: true }));
}

/** Scroll the page, or the tree under the pointer, while the pointer is near its edge. */
export function edgeScroll(x: number, y: number): void {
  const over = y < EDGE ? y - EDGE : y > innerHeight - EDGE ? y - innerHeight + EDGE : 0;
  if (over === 0) return;
  const tree = document.querySelector('.tree');
  const r = tree?.getBoundingClientRect();
  if (tree && r && x >= r.left && x <= r.right && y <= r.bottom && tree.scrollHeight > tree.clientHeight) tree.scrollTop += over / 4;
  else scrollBy(0, over / 4);
}

const pastMiddle = (el: Element, y: number) => {
  const r = el.getBoundingClientRect();
  return y > r.top + r.height / 2;
};

/** Read what is under the pointer. Groups and folders do not land among links, so a link then counts as its group. */
function hitAt(x: number, y: number, kind: Item['kind'], listOpen: boolean): Hit | null {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  const fresh = el.closest<HTMLElement>('[data-new-in]');
  if (fresh) return { on: 'newGroup', id: fresh.dataset.newIn! };
  const row = el.closest<HTMLElement>('[data-tree]');
  if (row) return { on: 'tree', id: row.dataset.tree || null, after: pastMiddle(row, y) };
  if (!listOpen || el.closest('.tree, .top, .sync-bar, .float-bar')) return null;
  const tab = kind === 'tab' ? el.closest<HTMLElement>('.group .tab') : null;
  if (tab) return { on: 'tab', id: tab.dataset.id!, after: pastMiddle(tab, y) };
  const panel = el.closest<HTMLElement>('[data-group]');
  if (panel) {
    const tabs = [...panel.querySelectorAll<HTMLElement>('.tab')];
    const above = tabs.findLast((r) => r.getBoundingClientRect().top <= y);
    return {
      on: 'group',
      id: panel.dataset.group!,
      after: pastMiddle(panel, y),
      head: tabs.length > 0 && !above,
      tab: above?.dataset.id ?? null,
    };
  }
  const next = [...document.querySelectorAll<HTMLElement>('[data-group]')].find((s) => s.getBoundingClientRect().top > y);
  if (next) return { on: 'blank', next: next.dataset.group!, below: false };
  return { on: 'blank', next: document.querySelector<HTMLElement>('.list-end')?.dataset.next || null, below: true };
}

function markedElement(mark: Mark): Element | null {
  const id = CSS.escape(mark.id ?? '');
  switch (mark.on) {
    case 'tree':
      return document.querySelector(`[data-tree="${id}"]`);
    case 'newGroup':
      return document.querySelector(`[data-new-in="${id}"]`);
    case 'tab':
      return document.querySelector(`.tab[data-id="${id}"]`);
    case 'group':
      return document.querySelector(`[data-group="${id}"]`);
    case 'blank':
      return document.querySelector('.list-end') ?? document.querySelector('.list-page');
  }
}

function clear(attribute: 'data-drop' | 'data-dragged') {
  for (const el of document.querySelectorAll(`[${attribute}]`)) el.removeAttribute(attribute);
}

/**
 * Drag from a press on a row, for as long as the button is down. Nothing in the list moves: the
 * dragged rows dim and the target is marked, straight on the elements, since a drag over thousands
 * of rows must not make each of them read the drag.
 */
export function press(e: PointerEvent, host: DragHost): void {
  const at = e.target as Element;
  const row = at.closest<HTMLElement>('[data-drag]');
  // A finger scrolls the page. The Move dialog covers touch.
  if (e.button !== 0 || e.pointerType === 'touch' || !row || at.closest(NOT_DRAGGED)) return;
  const id = row.dataset.drag!;
  const [x0, y0] = [e.clientX, e.clientY];
  const listening = new AbortController();
  let hold: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;

  function start(copy: boolean): Drag | null {
    const items = targets(host.view, id);
    if (!selection.has(id)) selection.clear();
    if (items.length === 0) return null;
    if (!copy && items.every((i) => isHeld(host.view, i))) {
      result.now = { text: t('lockedRefuses') };
      return null;
    }
    menu.id = null;
    getSelection()?.removeAllRanges();
    document.body.classList.add('dragging');
    if (items[0]!.kind === 'tab') document.body.classList.add('dragging-links');
    requestAnimationFrame(roll);
    return { items, x: x0, y: y0, copy, spot: null };
  }

  function look(change: Partial<Drag> = {}) {
    if (!drag.now) return;
    const now = { ...drag.now, ...change };
    const ids = now.items.map((i) => i.id);
    const { kind } = now.items[0]!;
    const hit = hitAt(now.x, now.y, kind, host.listOpen);
    now.spot = dropSpot(host.view, { kind, ids, copy: now.copy }, hit, host.place);
    clear('data-drop');
    if (now.spot && 'mark' in now.spot) markedElement(now.spot.mark)?.setAttribute('data-drop', now.spot.mark.edge);
    drag.now = now;
    holdOver(ids);
  }

  function holdOver(ids: Id[]) {
    const { x, y } = drag.now!;
    const over = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tree]')?.dataset.tree;
    if (over === hold?.id) return;
    clearTimeout(hold?.timer);
    hold = null;
    if (over === undefined || ids.includes(over)) return;
    hold = { id: over, timer: setTimeout(() => open(over), HOLD_MS) };
  }

  function open(over: Id) {
    const item = over ? host.view.get(over) : null;
    if (item?.kind === 'folder' && item.collapsed) void act((tx) => updateItem(tx, item.id, { collapsed: false }));
    if (!host.listOpen || host.place !== (over || null)) host.onopen(over || null);
  }

  /** The page redraws rows as it opens a place or reads a synced change. */
  drag.refresh = () => {
    if (!drag.now) return;
    clear('data-dragged');
    for (const { id } of drag.now.items) {
      for (const el of document.querySelectorAll(`[data-drag="${CSS.escape(id)}"]`)) el.setAttribute('data-dragged', '');
    }
    look();
  };

  function roll() {
    if (!drag.now) return;
    edgeScroll(drag.now.x, drag.now.y);
    requestAnimationFrame(roll);
  }

  function end(drop: boolean) {
    listening.abort();
    clearTimeout(hold?.timer);
    const last = drag.now;
    if (!last) return;
    drag.now = null;
    drag.refresh = () => {};
    document.body.classList.remove('dragging', 'dragging-links');
    clear('data-drop');
    clear('data-dragged');
    swallowClick();
    if (!drop || !last.spot || !('place' in last.spot)) return;
    void placeAt(host.view, last.items.map((i) => i.id), last.spot.place, last.copy);
  }

  const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) =>
    addEventListener(type, fn, { capture: true, signal: listening.signal });
  on('pointermove', (e) => {
    // A release outside the window never arrives.
    if ((e.buttons & 1) === 0) return end(false);
    const copy = e.altKey || e.ctrlKey;
    if (!drag.now) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < DRAG_START) return;
      drag.now = start(copy);
      if (!drag.now) {
        listening.abort();
        return swallowClick();
      }
      Object.assign(drag.now, { x: e.clientX, y: e.clientY });
      return drag.refresh();
    }
    look({ x: e.clientX, y: e.clientY, copy });
  });
  on('scroll', () => look());
  on('pointerup', () => end(true));
  on('pointercancel', () => end(false));
  on('blur', (e) => e.target === window && end(false));
  on('contextmenu', (e) => drag.now && e.preventDefault());
  const onKey = (e: KeyboardEvent) => {
    if (!drag.now) return;
    if (e.key === 'Escape' && e.type === 'keydown') {
      e.stopPropagation();
      return end(false);
    }
    // Alt alone would open the menu bar on Windows and Linux.
    if (e.key === 'Alt') e.preventDefault();
    if (e.key === 'Alt' || e.key === 'Control') look({ copy: e.altKey || e.ctrlKey });
  };
  on('keydown', onKey);
  on('keyup', onKey);
}
