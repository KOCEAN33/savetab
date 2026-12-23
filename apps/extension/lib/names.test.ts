import { afterEach, describe, expect, it } from 'vitest';
import { createFolder, importGroups, ListView, makeGroup, MemoryStore, updateItem, type Folder, type Group } from '@savetab/core';
import { dayTime, setLanguage } from './i18n';
import { allFolders, folderName, groupName, groupSince } from './names';

afterEach(() => setLanguage('en'));

const tab = (title: string) => ({ url: `https://${encodeURIComponent(title)}.example/`, title, favIconUrl: '' });

async function groupOf(...titles: string[]) {
  const s = new MemoryStore('dev1');
  const [id] = await s.transact((tx) => importGroups(tx, [titles.map(tab)]));
  return { s, id: id!, name: () => groupName(new ListView(s.all()), new ListView(s.all()).get(id!) as Group) };
}

describe('groupName', () => {
  it('reads an unnamed group by its first link and how many follow', async () => {
    expect((await groupOf('Alpha', 'Beta', 'Gamma')).name()).toBe('Alpha and 2 more');
    expect((await groupOf('Alpha')).name()).toBe('Alpha');
    const long = await groupOf('A title that runs well past the tree', 'Beta');
    expect(long.name()).toBe('A title that runs… and 1 more');
    setLanguage('ko');
    expect(long.name()).toBe('A title that runs… 외 1개');
  });

  it('is the name once the user gave one, and is stored nowhere before', async () => {
    const { s, id, name } = await groupOf('Alpha', 'Beta');
    expect(new ListView(s.all()).get(id)!.title).toBe('');
    await s.transact((tx) => updateItem(tx, id, { title: 'Reading' }));
    expect(name()).toBe('Reading');
  });
});

describe('groupSince', () => {
  it('says saved for stored tabs and made for a group of the user', async () => {
    const { s, id } = await groupOf('Alpha');
    const made = await s.transact((tx) => makeGroup(tx, null));
    const view = new ListView(s.all());
    expect(groupSince(view, view.get(id) as Group)).toMatch(/^Saved today \d\d:\d\d, 1 link$/);
    expect(groupSince(view, view.get(made) as Group)).toMatch(/^Made today \d\d:\d\d, 0 links$/);
    setLanguage('ko');
    expect(groupSince(view, view.get(made) as Group)).toMatch(/^오늘 \d\d:\d\d 만듦, 0개$/);
  });
});

describe('dayTime', () => {
  const now = new Date(2026, 11, 23, 9, 0).getTime();
  it('counts days by the calendar, and adds the year once it has passed', () => {
    expect(dayTime(new Date(2026, 11, 23, 0, 5).getTime(), now)).toBe('today 00:05');
    expect(dayTime(new Date(2026, 11, 22, 23, 50).getTime(), now)).toBe('yesterday 23:50');
    expect(dayTime(new Date(2026, 11, 21, 23, 50).getTime(), now)).toBe('Dec 21');
    expect(dayTime(new Date(2025, 10, 2).getTime(), now)).toBe('Nov 2, 2025');
    setLanguage('ko');
    expect(dayTime(new Date(2026, 11, 22, 22, 10).getTime(), now)).toBe('어제 22:10');
  });
});

describe('allFolders', () => {
  it('lists a folder kept inside another after its parent, as "Parent / Child"', async () => {
    const s = new MemoryStore('dev1');
    await s.transact(async (tx) => {
      await createFolder(tx, null, 'Z');
      await createFolder(tx, await createFolder(tx, null, 'Parent'), 'Child');
    });
    const view = new ListView(s.all());
    expect(allFolders(view).map((f: Folder) => folderName(view, f))).toEqual(['Parent', 'Parent / Child', 'Z']);
  });
});
