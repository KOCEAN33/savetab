import { isMadeId, type Folder, type Group, type Id, type Item, type ListView, type Place, type Placed } from '@savetab/core';
import { dayTime, shortDate, t, tn } from './i18n';
import { activeShare } from './share';
import type { Spot } from './drop-target';

/** Characters of a link's title in the label of its unnamed group, so the count after it stays in view. */
const TITLE_MAX = 18;

function cut(text: string): string {
  const chars = [...text];
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('').trim()}…` : text;
}

/** A folder's name. One kept inside another reads "Parent / Child", since the tree has one level. */
export function folderName(view: ListView, folder: Folder): string {
  return [...view.path(folder.id), folder].map((f) => f.title || t('untitledFolder')).join(' / ');
}

/** Every folder in display order, one kept inside another right after its parent. */
export function allFolders(view: ListView, parentId: Id | null = null): Folder[] {
  return view.children(parentId).flatMap((i) => (i.kind === 'folder' ? [i, ...allFolders(view, i.id)] : []));
}

/** A group's name where its links are not in view: its own, or its first link's title and how many follow. */
export function groupName(view: ListView, group: Group): string {
  if (group.title) return group.title;
  const [first, ...rest] = view.tabs(group.id);
  if (!first) return t('emptyGroup');
  const title = cut(view.title(first) || first.url);
  return rest.length > 0 ? `${title} ${t('andMore', { n: rest.length })}` : title;
}

/** The two parts of an unnamed group's label, for a row that shortens the title and keeps the count. */
export function groupLabel(view: ListView, group: Group): { title: string; more: string } | null {
  const [first, ...rest] = view.tabs(group.id);
  if (group.title || !first || rest.length === 0) return null;
  return { title: view.title(first) || first.url, more: ` ${t('andMore', { n: rest.length })}` };
}

/** When a group came to be, and its size, such as "Saved today 14:05, 4 links". */
export function groupSince(view: ListView, group: Group): string {
  return t(isMadeId(group.id) ? 'groupMade' : 'groupSaved', { when: dayTime(group.createdAt), links: linksIn(view, group) });
}

const linksIn = (view: ListView, group: Group) => tn('linkCount', view.tabs(group.id).length);

/** The same beside a name, such as "today 14:05, 4 links". */
export function sinceAndSize(view: ListView, group: Group): string {
  return `${dayTime(group.createdAt)}, ${linksIn(view, group)}`;
}

/** The states of a folder or group in words. */
export function states(item: Folder | Group): string[] {
  const share = activeShare(item);
  return [
    item.pinnedTop && t('pinned'),
    item.kind === 'group' && item.star && t('starred'),
    item.kind === 'group' && item.locked && t('locked'),
    share && t('sharedUntil', { date: shortDate(share.expiresAt) }),
  ].filter((s) => typeof s === 'string');
}

export function itemName(view: ListView, item: Item): string {
  if (item.kind === 'folder') return folderName(view, item);
  return item.kind === 'group' ? groupName(view, item) : view.title(item) || item.url;
}

export function countOf(kind: Item['kind'], n: number): string {
  return tn(kind === 'tab' ? 'linkItems' : kind === 'group' ? 'groupCount' : 'folderCount', n);
}

/** A place as the user knows it. The groups of the root all read "Unsorted". */
function placeName(view: ListView, id: Id | null, kind: Item['kind']): string {
  const item = id === null ? undefined : view.get(id);
  if (item?.kind === 'folder') return t('folderPlace', { name: folderName(view, item) });
  if (item?.kind === 'group' && item.parentId !== null) return t('groupPlace', { name: groupName(view, item) });
  return kind === 'folder' ? t('topLevel') : t('unsorted');
}

/** What a drop here would do, for the label at the pointer. */
export function spotText(view: ListView, spot: Spot | null, kind: Item['kind'], copy: boolean): string {
  if (!spot) return t('dropNowhere');
  if ('locked' in spot) return t('dropLocked');
  const where = placeName(view, spot.place.parentId, kind);
  if (spot.place.newGroup) return t(copy ? 'dropCopyNew' : 'dropNew', { where });
  return t(copy ? 'dropCopy' : 'dropMove', { where });
}

/** What a move or copy did. */
export function placedText(view: ListView, place: Place, kind: Item['kind'], copy: boolean, done: Placed): string {
  const stayed = done.locked > 0 ? tn('lockedStayed', done.locked) : '';
  if (done.ids.length === 0) return stayed;
  const name = placeName(view, place.parentId, kind);
  const where = place.newGroup ? t('newGroupPlace', { where: name }) : name;
  const text = t(copy ? 'copiedTo' : 'movedTo', { what: countOf(kind, done.ids.length), where });
  return stayed ? `${text} ${stayed}` : text;
}
