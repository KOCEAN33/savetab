import { describe, expect, it } from 'vitest';
import { createFolder, importGroups, ListView, MemoryStore, moveItems, TOP, updateItem } from '@savetab/core';
import { dropSpot, stepPlace, type Dragged, type Hit } from './drop-target';

/**
 * Root: g1 (a b), g2 (c), folder F (f1 (d e), f2 (x)), folder P with the older folder Child inside,
 * and folder Q. Every name is the title of a link, a group, or a folder.
 */
async function setup(patch: Record<string, Parameters<typeof updateItem>[2]> = {}) {
  const s = new MemoryStore('dev1');
  const tab = (n: string) => ({ url: `https://${n}.example/`, title: n, favIconUrl: '' });
  const id: Record<string, string> = {};
  await s.transact(async (tx) => {
    for (const f of ['Q', 'P', 'F']) id[f] = await createFolder(tx, null, f);
    id.Child = await createFolder(tx, id.P!, 'Child');
    const root = await importGroups(tx, [['a', 'b'].map(tab), [tab('c')]]);
    const inF = await importGroups(tx, [['d', 'e'].map(tab), [tab('x')]], id.F);
    Object.assign(id, { g1: root[0], g2: root[1], f1: inF[0], f2: inF[1] });
    for (const [name, p] of Object.entries(patch)) await updateItem(tx, id[name]!, p);
  });
  const view = new ListView(s.all());
  for (const g of view.groups(null)) for (const t of view.tabs(g.id)) id[t.title] = t.id;
  const drag = (kind: Dragged['kind'], ...names: string[]): Dragged => ({ kind, ids: names.map((n) => id[n]!), copy: false });
  return { s, view, id, drag };
}

const tree = (id: string | null, after = false): Hit => ({ on: 'tree', id, after });
const panel = (id: string, rest: Partial<Extract<Hit, { on: 'group' }>> = {}): Hit => ({
  on: 'group',
  id,
  after: false,
  head: false,
  tab: null,
  ...rest,
});

describe('dropSpot for links', () => {
  it('lands before or after the link by the half the pointer is on', async () => {
    const { view, id, drag } = await setup();
    const at = (after: boolean) => dropSpot(view, drag('tab', 'c'), { on: 'tab', id: id.a!, after }, null);
    expect(at(false)).toEqual({ place: { parentId: id.g1, before: id.a }, mark: { on: 'tab', id: id.a, edge: 'before' } });
    expect(at(true)).toEqual({ place: { parentId: id.g1, before: id.b }, mark: { on: 'tab', id: id.a, edge: 'after' } });
  });

  it('skips the moving links when it names the link to land before', async () => {
    const { view, id, drag } = await setup();
    const spot = dropSpot(view, drag('tab', 'b', 'c'), { on: 'tab', id: id.a!, after: true }, null);
    expect(spot).toMatchObject({ place: { parentId: id.g1, before: null } });
    const copy = dropSpot(view, { ...drag('tab', 'b', 'c'), copy: true }, { on: 'tab', id: id.a!, after: true }, null);
    expect(copy).toMatchObject({ place: { before: id.b } });
  });

  it('goes to the end of a group named in the tree, and to the top from its head in the list', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('tab', 'a'), tree(id.f1!), null)).toMatchObject({ place: { parentId: id.f1, before: null } });
    expect(dropSpot(view, drag('tab', 'a'), panel(id.f1!, { head: true, tab: id.d! }), id.F!)).toEqual({
      place: { parentId: id.f1, before: id.d },
      mark: { on: 'tab', id: id.d, edge: 'before' },
    });
  });

  it.each([
    ['a folder', 'F'],
    ['"Unsorted"', null],
  ])('makes a new group on %s in the tree', async (_, name) => {
    const { view, id, drag } = await setup();
    const parentId = name ? id[name]! : null;
    expect(dropSpot(view, drag('tab', 'd'), tree(parentId), null)).toEqual({
      place: { parentId, before: TOP, newGroup: true },
      mark: { on: 'tree', id: parentId, edge: 'into' },
    });
  });

  it('makes a new group in the gap above a group, and at the end below the last one', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('tab', 'd'), { on: 'blank', next: id.g2!, below: false }, null)).toEqual({
      place: { parentId: null, before: id.g2, newGroup: true },
      mark: { on: 'group', id: id.g2, edge: 'before' },
    });
    expect(dropSpot(view, drag('tab', 'a'), { on: 'blank', next: null, below: true }, id.F!)).toEqual({
      place: { parentId: id.F, before: null, newGroup: true },
      mark: { on: 'blank', id: null, edge: 'into' },
    });
  });

  it('adds to the group on the empty space of its own page', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('tab', 'a'), { on: 'blank', next: null, below: true }, id.f1!)).toMatchObject({
      place: { parentId: id.f1, before: null },
    });
  });

  it('refuses a locked group wherever the pointer meets it', async () => {
    const { view, id, drag } = await setup({ f1: { locked: true } });
    const hits: Hit[] = [tree(id.f1!), panel(id.f1!), { on: 'tab', id: id.d!, after: true }];
    for (const hit of hits) expect(dropSpot(view, drag('tab', 'a'), hit, id.F!)).toEqual({ locked: true });
    expect(dropSpot(view, drag('tab', 'a'), { on: 'blank', next: null, below: true }, id.f1!)).toEqual({ locked: true });
  });
});

describe('dropSpot for groups', () => {
  it('lands beside a group of the tree, and at the end of a folder', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('group', 'g1'), tree(id.f1!, true), null)).toEqual({
      place: { parentId: id.F, before: id.f2 },
      mark: { on: 'tree', id: id.f1, edge: 'after' },
    });
    expect(dropSpot(view, drag('group', 'g1'), tree(id.P!), null)).toMatchObject({ place: { parentId: id.P, before: null } });
  });

  it('lands on "Unsorted" only from a folder, or as a copy', async () => {
    const { view, drag } = await setup();
    expect(dropSpot(view, drag('group', 'g1', 'g2'), tree(null), null)).toBeNull();
    expect(dropSpot(view, drag('group', 'f1'), tree(null), null)).toMatchObject({ place: { parentId: null, before: TOP } });
    expect(dropSpot(view, { ...drag('group', 'g1'), copy: true }, tree(null), null)).not.toBeNull();
  });

  it('never lands on itself', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('group', 'g1', 'g2'), panel(id.g2!), null)).toBeNull();
  });

  it('stays below the pinned groups when it is not pinned', async () => {
    const { view, id, drag } = await setup({ f1: { pinnedTop: true } });
    expect(dropSpot(view, drag('group', 'g1'), tree(id.f1!), null)).toEqual({
      place: { parentId: id.F, before: id.f2 },
      mark: { on: 'tree', id: id.f2, edge: 'before' },
    });
  });
});

describe('dropSpot for folders', () => {
  it('lands beside a folder, never in one', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('folder', 'Q'), tree(id.F!), null)).toEqual({
      place: { parentId: null, before: id.F },
      mark: { on: 'tree', id: id.F, edge: 'before' },
    });
    expect(dropSpot(view, drag('folder', 'Q'), { on: 'newGroup', id: id.F! }, null)).toBeNull();
    expect(dropSpot(view, drag('folder', 'Q'), tree(id.f1!), null)).toBeNull();
  });

  it('lands beside the parent of an older folder kept inside another', async () => {
    const { view, id, drag } = await setup();
    expect(dropSpot(view, drag('folder', 'F'), tree(id.Child!, true), null)).toMatchObject({
      place: { parentId: null, before: id.Q },
    });
    expect(dropSpot(view, drag('folder', 'P'), tree(id.Child!, true), null)).toBeNull();
  });
});

describe('stepPlace', () => {
  /** The tabs of g1 and g2 after moving `name` one step. */
  async function stepped(name: string, step: -1 | 1) {
    const { s, view, id } = await setup();
    const place = stepPlace(view, id[name]!, step, [id.g1!, id.g2!]);
    if (!place) return null;
    await s.transact((tx) => moveItems(tx, [id[name]!], place.parentId, place.before));
    const now = new ListView(s.all());
    return [id.g1!, id.g2!].map((g) => now.tabs(g).map((x) => x.title).join(' ')).join(' | ');
  }

  it('moves a link past its neighbour, then into the next group', async () => {
    expect(await stepped('a', 1)).toBe('b a | c');
    expect(await stepped('b', -1)).toBe('b a | c');
    expect(await stepped('b', 1)).toBe('a | b c');
    expect(await stepped('c', -1)).toBe('a b c | ');
    expect(await stepped('a', -1)).toBeNull();
  });

  it('moves a group past its neighbour, and a folder past a folder', async () => {
    const { view, id } = await setup();
    expect(stepPlace(view, id.g2!, -1, [])).toEqual({ parentId: null, before: id.g1 });
    expect(stepPlace(view, id.F!, 1, [])).toEqual({ parentId: null, before: id.Q });
    expect(stepPlace(view, id.Q!, 1, [])).toBeNull();
    expect(stepPlace(view, id.Child!, 1, [])).toEqual({ parentId: null, before: id.Q });
  });
});
