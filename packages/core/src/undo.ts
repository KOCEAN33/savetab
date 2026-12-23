import { isLive, isSyncField, type Hlc, type Id, type Kind } from './model';
import { purge, restoreFromTrash } from './mutations';
import type { Tx } from './tx';

/** What one change replaced: per record, each field it wrote with the value before and the clock it wrote. */
export type Undo = {
  id: Id;
  /** The change created the record. */
  created: boolean;
  fields: Record<string, { value: unknown; clock: Hlc }>;
}[];

/** Read off how to undo what `tx` has written so far. Call it as the last step of a mutation. */
export async function undoOf(tx: Tx): Promise<Undo> {
  return (await tx.changes()).map(({ before, after }) => ({
    id: after.id,
    created: before === undefined,
    fields: Object.fromEntries(
      Object.entries(after.clocks)
        .filter(([field, clock]) => isSyncField(after.kind as Kind, field) && before?.clocks[field] !== clock)
        .map(([field, clock]) => [field, { value: before?.[field] ?? null, clock }]),
    ),
  }));
}

/**
 * Put back what a change replaced, as new writes that sync like any edit. A field written since by
 * another edit keeps that edit. A record that is live again brings back its trashed ancestors. A
 * record the change created is purged, unless something else has moved into it since.
 */
export async function undoChange(tx: Tx, undo: Undo): Promise<void> {
  const live: Id[] = [];
  for (const { id, created, fields } of undo) {
    if (created) continue;
    const rec = await tx.get(id);
    if (!rec || rec.purged === true) continue;
    const back = Object.entries(fields).filter(([field, { clock }]) => rec.clocks[field] === clock);
    if (back.length === 0) continue;
    if (isLive(await tx.write(id, Object.fromEntries(back.map(([field, { value }]) => [field, value]))))) live.push(id);
  }
  // The old parent may be in the trash or purged by now. This waits for the loop, since its writes
  // move the clocks the loop compares.
  await restoreFromTrash(tx, live);
  // Children come after their parent in `undo`, so the copy of a group empties before the group goes.
  for (const { id } of undo.filter((u) => u.created).reverse()) {
    const rec = await tx.get(id);
    if (!rec || rec.kind === 'link' || (await tx.children(id)).some(isLive)) continue;
    await purge(tx, rec);
  }
}
