import type { Id } from '@savetab/core';
import { DRAG_START, edgeScroll, swallowClick } from './drag.svelte';
import { pick, pickOnly, selection } from './ui.svelte';

/** What a row is picked as. A row in the trash is one kind, whether it is a link, a group, or a folder. */
export type RowKind = 'tab' | 'group' | 'trash';

/** A press on any of these keeps its own meaning: rows drag, controls click, the tree and floating panels stay put. */
const NOT_EMPTY =
  '[data-drag], [data-nav], a, button, input, select, textarea, label, summary, dialog, .tree, .top, .sync-bar, .menu, .float-bar';

/** The row last picked or unpicked on its own. Shift-click picks from here. */
let anchor: Id | null = null;

/** Rows of one kind, top to bottom, as drawn. */
function rows(kind: RowKind): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`.list-page [data-nav="${kind}"]`)];
}

/** Have the next Shift-click pick from this row. */
export function anchorAt(id: Id): void {
  anchor = id;
}

export function toggle(kind: RowKind, id: Id): void {
  pick(kind, id, !selection.has(id));
  anchor = id;
}

/**
 * Ctrl/Cmd-click toggles a row, Shift-click picks every row from the last toggled one, as in a file
 * manager. Returns whether the click was a selection, so the caller skips opening.
 */
export function clickSelect(e: MouseEvent, kind: RowKind, id: Id): boolean {
  if (e.shiftKey && anchor !== null) {
    const ids = rows(kind).map((r) => r.dataset.id!);
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)];
    if (a !== -1) {
      for (const i of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) pick(kind, i, true);
      return true;
    }
  }
  if (!(e.ctrlKey || e.metaKey || e.shiftKey)) return false;
  toggle(kind, id);
  return true;
}

/**
 * Svelte action on the list: a press on empty page space that drags draws a rectangle, and the
 * rows of `kind` it touches become the selection. Shift, Ctrl, or Cmd adds them to it. A click there clears it.
 */
export function marquee(_list: HTMLElement, kind: RowKind = 'tab') {
  function down(e: PointerEvent) {
    const target = e.target as Element;
    // The scroll bar belongs to the root element.
    const onScrollBar = e.clientX >= document.documentElement.clientWidth;
    if (e.button !== 0 || e.pointerType === 'touch' || onScrollBar || target.closest(NOT_EMPTY)) return;
    const adds = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = [...selection];
    const [x0, y0] = [e.clientX, e.clientY + scrollY];
    let [x, y] = [e.clientX, e.clientY];
    let box: HTMLElement | null = null;
    const listening = new AbortController();

    function draw() {
      if (!box) return;
      const [left, right] = [Math.min(x, x0), Math.max(x, x0)];
      const [top, bottom] = [Math.min(y, y0 - scrollY), Math.max(y, y0 - scrollY)];
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
      const hit = rows(kind).filter((row) => {
        const r = row.getBoundingClientRect();
        return r.right > left && r.left < right && r.bottom > top && r.top < bottom;
      });
      pickOnly(kind, [...(adds ? base : []), ...hit.map((r) => r.dataset.id!)]);
      box.textContent = selection.size > 0 ? String(selection.size) : '';
    }

    function roll() {
      if (!box) return;
      edgeScroll(x, y);
      requestAnimationFrame(roll);
    }

    function end(keep: boolean) {
      listening.abort();
      document.body.classList.remove('marquee-active');
      if (box) {
        box.remove();
        box = null;
        swallowClick();
        if (!keep) pickOnly(kind, base);
      } else if (!adds) selection.clear();
    }

    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) =>
      addEventListener(type, fn, { capture: true, signal: listening.signal });
    on('pointermove', (e) => {
      if ((e.buttons & 1) === 0) return end(true);
      [x, y] = [e.clientX, e.clientY];
      if (!box) {
        if (Math.hypot(x - x0, y + scrollY - y0) < DRAG_START) return;
        box = document.body.appendChild(document.createElement('div'));
        box.className = 'marquee';
        // The press already started a text selection. The rectangle replaces it.
        getSelection()?.removeAllRanges();
        document.body.classList.add('marquee-active');
        requestAnimationFrame(roll);
      }
      draw();
    });
    on('scroll', draw);
    on('pointerup', () => end(true));
    on('pointercancel', () => end(false));
    on('keydown', (e) => {
      if (e.key !== 'Escape' || !box) return;
      e.stopPropagation();
      end(false);
    });
  }

  addEventListener('pointerdown', down);
  return { destroy: () => removeEventListener('pointerdown', down) };
}
