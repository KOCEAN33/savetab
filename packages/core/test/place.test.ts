import { describe, expect, it } from 'vitest';
import {
  afterOpen,
  createFolder,
  defaultSettings,
  editTab,
  emptyTrash,
  importGroups,
  isMadeId,
  ListView,
  makeGroup,
  MemoryStore,
  mergeRecords,
  moveItems,
  placeItems,
  restoreFromTrash,
  storeTabs,
  TOP,
  trashItems,
  undoChange,
  undoOf,
  updateItem,
  type ItemRecord,
  type Place,
  type Tx,
} from '../src/index';

const tab = (n: string) => ({ url: `https://${n}.example/`, title: n, favIconUrl: '' });

/** Groups in display order under the root, `a b | c`, with the ids of the groups and of every tab by title. */
async function listOf(text: string) {
  const s = new MemoryStore('dev1');
  const groups = await s.transact((tx) => importGroups(tx, text.split(' | ').map((g) => g.split(' ').map(tab))));
  const view = new ListView(s.all());
  const tabs = Object.fromEntries(groups.flatMap((g) => view.tabs(g).map((x) => [x.title, x.id])));
  const at = (...names: string[]) => names.map((n) => tabs[n]!);
  return { s, groups, at };
}

const shape = (s: MemoryStore, parent: string | null = null) => {
  const view = new ListView(s.all());
  return view
    .children(parent)
    .filter((i) => i.kind === 'group')
    .map((g) => view.tabs(g.id).map((x) => x.title).join(' '))
    .join(' | ');
};

/** What the user sees and what syncs, without the clocks, which an undo moves on. */
const content = (s: MemoryStore) =>
  s
    .all()
    .filter((r) => r.purged !== true)
    .map((r) => ({ ...r, clocks: {} }))
    .sort((a, b) => a.id.localeCompare(b.id));

const run = (s: MemoryStore, fn: (tx: Tx) => Promise<unknown>) =>
  s.transact(async (tx) => {
    await fn(tx);
    return undoOf(tx);
  });

describe('placeItems', () => {
  it('puts links of two groups between two links, in the order given', async () => {
    const { s, groups, at } = await listOf('a b c | d e');
    const out = await s.transact((tx) => placeItems(tx, at('a', 'c'), { parentId: groups[1]!, before: at('e')[0]! }, false));
    expect(shape(s)).toBe('b | d a c e');
    expect(out).toEqual({ ids: at('a', 'c'), locked: 0, group: null });
  });

  it('makes one group for the links at the place of the drop', async () => {
    const { s, groups, at } = await listOf('a b | c d | e');
    const place: Place = { parentId: null, before: groups[2]!, newGroup: true };
    const out = await s.transact((tx) => placeItems(tx, at('a', 'd'), place, false));
    expect(shape(s)).toBe('b | c | a d | e');
    expect(isMadeId(out.group!)).toBe(true);
  });

  it('leaves the links of a locked group behind and counts them', async () => {
    const { s, groups, at } = await listOf('a b | c d | e');
    await s.transact((tx) => updateItem(tx, groups[1]!, { locked: true }));
    const out = await s.transact((tx) => placeItems(tx, at('a', 'c', 'd'), { parentId: groups[2]!, before: null }, false));
    expect(shape(s)).toBe('b | c d | e a');
    expect(out.locked).toBe(2);
  });

  it('makes no group when every link stays behind', async () => {
    const { s, groups, at } = await listOf('a b');
    await s.transact((tx) => updateItem(tx, groups[0]!, { locked: true }));
    const out = await s.transact((tx) => placeItems(tx, at('a'), { parentId: null, before: TOP, newGroup: true }, false));
    expect(out).toEqual({ ids: [], locked: 1, group: null });
    expect(s.all().filter((r) => r.kind === 'group')).toHaveLength(1);
  });

  it('copies links out of a locked group', async () => {
    const { s, groups, at } = await listOf('a b | c');
    await s.transact((tx) => updateItem(tx, groups[0]!, { locked: true }));
    await s.transact((tx) => placeItems(tx, at('a'), { parentId: groups[1]!, before: null }, true));
    expect(shape(s)).toBe('a b | c a');
  });
});

describe('undoChange', () => {
  it('restores a drop that emptied two groups and made one', async () => {
    const { s, at } = await listOf('a b | c | d');
    const before = content(s);
    const undo = await run(s, (tx) => placeItems(tx, at('a', 'b', 'c'), { parentId: null, before: TOP, newGroup: true }, false));
    expect(shape(s)).toBe('a b c | d');
    await s.transact((tx) => undoChange(tx, undo));
    expect(content(s)).toEqual(before);
  });

  it('removes the copies a drop made', async () => {
    const { s, groups } = await listOf('a b | c');
    const f = await s.transact((tx) => createFolder(tx, null, 'F'));
    const before = content(s);
    const undo = await run(s, (tx) => placeItems(tx, [groups[0]!], { parentId: f, before: null }, true));
    expect(shape(s, f)).toBe('a b');
    await s.transact((tx) => undoChange(tx, undo));
    expect(content(s)).toEqual(before);
  });

  it('restores trashed links with the group they emptied', async () => {
    const { s, at } = await listOf('a b | c');
    const before = content(s);
    const undo = await run(s, (tx) => trashItems(tx, at('a', 'b')));
    expect(shape(s)).toBe('c');
    await s.transact((tx) => undoChange(tx, undo));
    expect(content(s)).toEqual(before);
  });

  it('keeps an edit made after the change', async () => {
    const { s, groups, at } = await listOf('a | b | c');
    const undo = await run(s, (tx) => placeItems(tx, at('a'), { parentId: groups[1]!, before: null }, false));
    await s.transact((tx) => moveItems(tx, at('a'), groups[2]!, null));
    await s.transact((tx) => updateItem(tx, at('a')[0]!, { star: true }));
    await s.transact((tx) => undoChange(tx, undo));
    expect(shape(s)).toBe('b | c a');
    expect(new ListView(s.all()).get(at('a')[0]!)!.star).toBe(true);
  });

  it('keeps the made group when another link has moved into it', async () => {
    const { s, at } = await listOf('a b | c d');
    const undo = await run(s, (tx) => placeItems(tx, at('a'), { parentId: null, before: null, newGroup: true }, false));
    const made = undo.find((u) => u.created)!.id;
    await s.transact((tx) => moveItems(tx, at('d'), made, null));
    await s.transact((tx) => undoChange(tx, undo));
    expect(shape(s)).toBe('a b | c | d');
  });

  // A group that emptied, or that another page trashed, comes back with the link it is restored into.
  it('restores a deleted link when opening the last one has since emptied the group', async () => {
    const { s, at } = await listOf('a b | c');
    const undo = await run(s, (tx) => trashItems(tx, at('a')));
    await s.transact((tx) => afterOpen(tx, at('b'), 'remove'));
    expect(shape(s)).toBe('c');
    await s.transact((tx) => undoChange(tx, undo));
    expect(shape(s)).toBe('a | c');
    await s.transact((tx) => emptyTrash(tx));
    expect(shape(s)).toBe('a | c');
  });

  it('restores a moved link when opening the last one has since emptied its old group', async () => {
    const { s, groups, at } = await listOf('a b | c');
    const undo = await run(s, (tx) => placeItems(tx, at('a'), { parentId: groups[1]!, before: null }, false));
    await s.transact((tx) => afterOpen(tx, at('b'), 'remove'));
    expect(shape(s)).toBe('c a');
    await s.transact((tx) => undoChange(tx, undo));
    expect(shape(s)).toBe('a | c');
    await s.transact((tx) => emptyTrash(tx));
    expect(shape(s)).toBe('a | c');
  });

  it('restores a moved link when another device has since trashed its old group', async () => {
    const { s, groups, at } = await listOf('a b | c');
    await s.transact((tx) => updateItem(tx, groups[0]!, { title: 'Named' }));
    const undo = await run(s, (tx) => placeItems(tx, at('a'), { parentId: groups[1]!, before: null }, false));
    const other = new MemoryStore('dev2');
    await other.applyRemote(s.log);
    const seen = other.log.length;
    await other.transact((tx) => trashItems(tx, [groups[0]!]));
    await s.applyRemote(other.log.slice(seen));
    expect(shape(s)).toBe('c a');
    await s.transact((tx) => undoChange(tx, undo));
    expect(shape(s)).toBe('a b | c');
    await s.transact((tx) => emptyTrash(tx));
    expect(shape(s)).toBe('a b | c');
  });

  it('reaches a second device as ordinary ops', async () => {
    const { s, at } = await listOf('a b | c');
    const other = new MemoryStore('dev2');
    const undo = await run(s, (tx) => placeItems(tx, at('a', 'c'), { parentId: null, before: TOP, newGroup: true }, false));
    await other.applyRemote(s.log);
    expect(shape(other)).toBe('a c | b');
    const seen = s.log.length;
    await s.transact((tx) => undoChange(tx, undo));
    await other.applyRemote(s.log.slice(seen));
    expect(shape(other)).toBe('a b | c');
    expect(content(other)).toEqual(content(s));
  });
});

describe('restoreFromTrash', () => {
  it('brings back the links of an unnamed group that emptied', async () => {
    const { s, groups, at } = await listOf('a b | c');
    await s.transact((tx) => trashItems(tx, at('a')));
    await s.transact((tx) => trashItems(tx, at('b')));
    await s.transact((tx) => restoreFromTrash(tx, [groups[0]!]));
    expect(shape(s)).toBe('a b | c');
    expect(await s.trashed()).toEqual([]);
  });

  it('leaves the deleted links of a named group in the trash', async () => {
    const { s, groups, at } = await listOf('a b | c');
    await s.transact((tx) => updateItem(tx, groups[0]!, { title: 'Named' }));
    await s.transact((tx) => trashItems(tx, at('a', 'b')));
    await s.transact((tx) => trashItems(tx, [groups[0]!]));
    await s.transact((tx) => restoreFromTrash(tx, [groups[0]!]));
    expect(shape(s)).toBe(' | c');
    expect((await s.trashed()).map((r) => r.title).sort()).toEqual(['a', 'b']);
  });
});

describe('a made group', () => {
  const madeIn = async (s: MemoryStore) => s.transact((tx) => makeGroup(tx, null));

  it('is told apart from one that tabs were saved into', async () => {
    const { s, groups } = await listOf('a');
    const saved = await s.transact((tx) => storeTabs(tx, [tab('b')], { ...defaultSettings, id: 'settings' }));
    expect([groups[0]!, saved!].map(isMadeId)).toEqual([false, false]);
    expect(isMadeId(await madeIn(s))).toBe(true);
  });

  // The released build merges with the same op format and field list (op-format.test.ts holds both),
  // so what it can lose is a field, never an id.
  it('is still told apart after a round trip through a device that copies only sync fields', async () => {
    const { s, at } = await listOf('a b');
    const { group } = await s.transact((tx) => placeItems(tx, at('a'), { parentId: null, before: null, newGroup: true }, false));
    const released = new MemoryStore('released');
    await released.applyRemote(JSON.parse(JSON.stringify(s.log)));
    await released.transact((tx) => updateItem(tx, group!, { title: 'Named there' }));
    await released.transact((tx) => editTab(tx, at('a')[0]!, { notes: 'n' }));

    const back = new MemoryStore('dev3');
    await back.transact((tx) => mergeRecords(tx, JSON.parse(JSON.stringify(released.all())) as ItemRecord[]));
    const g = new ListView(back.all()).children(null).find((i) => i.title === 'Named there')!;
    expect(isMadeId(g.id)).toBe(true);
    await s.applyRemote(released.log);
    expect(new ListView(s.all()).get(group!)!.title).toBe('Named there');
  });
});
