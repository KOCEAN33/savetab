import { updateItem, type Id, type ListView } from '@savetab/core';
import { stepPlace } from './drop-target';
import { toggle, type RowKind } from './row-select';
import { act, placeAt } from './ui.svelte';

/** Rows the arrow keys move between, in page order: the tree's names, or the list's group heads and links. */
function rows(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('[data-nav]')].filter((el) => el.offsetParent !== null);
}

const rowOf = (id: Id, kind: string) => document.querySelector<HTMLElement>(`[data-nav="${kind}"][data-id="${CSS.escape(id)}"]`);

/** Focus a row again once the stored move has redrawn it. A redraw drops the focus of a row that changed its place. */
function refocus(id: Id, kind: string) {
  const list = document.querySelector('.columns')!;
  const seen = new MutationObserver(() => {
    if (document.activeElement !== document.body) return;
    rowOf(id, kind)?.focus();
  });
  seen.observe(list, { childList: true, subtree: true });
  setTimeout(() => seen.disconnect(), 1000);
}

function step(view: ListView, row: HTMLElement, by: -1 | 1) {
  const id = row.dataset.id!;
  const groups = [...document.querySelectorAll<HTMLElement>('[data-group]')].map((g) => g.dataset.group!);
  const place = stepPlace(view, id, by, groups);
  if (!place) return;
  refocus(id, row.dataset.nav!);
  void placeAt(view, [id], place, false);
}

/**
 * Keyboard navigation inside the tree and the list, handled for a focused row or its link so keys
 * typed into a field or pressed on a button keep their usual meaning. Returns true when it took the key.
 */
export function navigate(e: KeyboardEvent, view: ListView, toParent: () => void): boolean {
  const target = e.target as HTMLElement;
  const row = target.matches('[data-nav]') ? target : target.matches('.tab-link') ? target.closest<HTMLElement>('[data-nav]') : null;
  const root = row?.closest('.tree, .list-page');
  if (!row || !root || e.ctrlKey || e.metaKey) return false;
  const id = row.dataset.id as Id;
  const kind = row.dataset.nav!;
  if (e.altKey) {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return false;
    if (id && kind !== 'trash') step(view, row, e.key === 'ArrowUp' ? -1 : 1);
    return true;
  }
  const all = rows(root);
  const i = all.indexOf(row);
  switch (e.key) {
    case 'ArrowDown':
      all[i + 1]?.focus();
      return true;
    case 'ArrowUp':
      all[i - 1]?.focus();
      return true;
    case 'Enter':
      if (kind !== 'group' && target !== row) return false;
      if (kind === 'tab') row.querySelector<HTMLElement>('.tab-link')?.click();
      else if (kind === 'group') row.querySelector<HTMLElement>('.restore-all')?.click();
      else return false;
      return true;
    case ' ':
      if (target !== row || !['tab', 'group', 'trash'].includes(kind)) return false;
      toggle(kind as RowKind, id);
      return true;
    case 'ArrowLeft':
    case 'ArrowRight': {
      if (kind === 'tab') {
        if (e.key === 'ArrowLeft') row.closest('.group')?.querySelector<HTMLElement>('[data-nav="group"]')?.focus();
        return true;
      }
      if (kind !== 'group' && kind !== 'folder') return true;
      const collapsed = e.key === 'ArrowLeft';
      void act((tx) => updateItem(tx, id, { collapsed }));
      return true;
    }
    case 'Backspace':
      toParent();
      return true;
    case 'Escape':
      row.blur();
      return true;
  }
  return false;
}
