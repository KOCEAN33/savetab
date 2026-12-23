# Plan: list, settings, and sync screens redesigned

Status: doing
Branch: list-redesign

Goal: the list, settings, and sync screens rebuilt on the wireframe the owner approved (owner dd2cacdd 2026-12-23 20:08), with a new monotone visual design and drag and drop that follows the pointer.

- `list-redesign/wireframe.html` is the approved structure and the working model of every drag rule. Open it in a browser. `node docs/plans/list-redesign/check.mjs` drives its rules and prints `errors []`.
- `docs/specs/ui-constraints.md` holds what any design must respect.
- `DESIGN.md` holds the visual design the owner chose, and `list-redesign/design.html` is the wireframe rendered with it (owner bbbae712 2026-12-23 20:17). Where the two pages differ, the design page wins.

## What the owner asked for

- The base design starts over, with only the constraints the browser API forces. The settings screen copies OneTab too closely and reads oddly. Whether the device is signed in, and whether sync failed, must catch the eye (owner dd2cacdd 2026-12-23 19:15).
- Simple and monotone, with the links as what shows. A wide layout has no use. The owner stores links, sorts them into groups, and later restores a whole group (owner dd2cacdd 2026-12-23 19:23).
- No rearranging of the old UI's parts (owner dd2cacdd 2026-12-23 19:26).
- Every feature of today's extension stays. Folders are in daily use and differ from groups. Links are blocks that move by drag and drop, which felt unnatural before (owner dd2cacdd 2026-12-23 19:33).
- Folders have one level. A group without a name gets no numbered placeholder. Links picked with the mouse across several groups move together (owner dd2cacdd 2026-12-23 19:51).
- Links dropped on empty space on a folder's page or the root page make a new group (owner dd2cacdd 2026-12-23 20:00).

## Structure

- Left: "Unsorted" (the root's groups), then folders with their groups, then trash, import and export, and settings. Right: the links of the place chosen on the left. A folder shows all its groups open. At 640px and below the left part sits on top.
- The header holds search and the sync state in words. The search conditions open from a button inside the search field. A device without an account shows a "Sign in" button and no state, in the header and in settings, since using the list without an account is a full use of it. A failed or stopped sync adds an inverted bar with one action on every screen but settings, which opens with the state itself.
- An unnamed group shows its save time and count where its links are visible, and its first link's title plus "and N more" where they are not. The label is never stored. A group the user made says "made", not "saved".
- An existing folder inside a folder shows at the top level as "Parent / Child". Its record stays as it is. The bookmark import makes no nested folder. "Create folder within" and "Merge into parent" have no place in a one-level tree.
- Settings and sync are one page: sync state, devices and encryption, six settings in view (toolbar click, after restore, where a group opens, excluded sites, theme, language), the other 12 behind one disclosure, backup, and shortcuts. The wireframe does not mark which settings apply to this device only. The build does, as `ui-constraints.md` requires.

## Drag and drop

The old drag used `svelte-dnd-action`. It reads the pointer on a timer, 150 ms here because the interval follows the reflow duration, and ignores moves under 10px. Rows moved 6 to 136 ms after the pointer, and the dragged row pushed the others aside, so the target moved away. The replacement is the project's own pointer-event code:

- Nothing in the list moves during a drag. The source dims, and a line or an outline marks the target on each pointer move.
- A label at the pointer names the result before the drop. Alt or Ctrl copies, Escape cancels, and one undo restores everything the drop changed.
- Links dropped on a group or between links land there in list order. On a folder's name, "Unsorted", "+ New group", or the empty space of a folder's or the root's page they make one new group, at the place of the drop. A single group's page has no such space: a drop there adds to the group.
- A reserved area under the last group keeps empty space in reach on a long list. It shows its outline only during a link drag.
- Holding over a folder or group on the left for 0.7 s opens it.
- Links of a locked group stay behind, and the result says how many.
- A drag from empty space selects with a rectangle, and Shift, Ctrl, or Cmd adds to the selection. A drag on an unselected link moves that link alone.
- A group's title drags the group, and a folder reorders.

The wireframe leaves these out, and the build keeps them: selecting several groups and moving them together, links dropped from other pages, paging, keyboard navigation and a keyboard way to move items, the send popup, and the placeholder page.

## Steps

Every screen is built, merged, and reviewed on `list-redesign`, and the docs and the vault page describe it.

1. Show the owner the built screens, with the choices below. `pnpm test:e2e` writes a picture of each screen to `/tmp/savetab-shots` (`e2e/shots.spec.ts`).
2. Edit `CLAUDE.md` with the owner's approval: `ListLayer` mounts `ItemMenu`, and every menu goes through `Menu.svelte`.
3. Merge to `main` and push, which releases. Then remove the test Postgres, the container `savetab-test-pg` on `127.0.0.1:55440`.

## Choices the owner has not seen

Made while building, open to change at the last step:

- A made group's id starts with `made-`, since a new stored field would raise `OP_VERSION` and stop released devices. A copied group reads "made".
- A selection holds links or groups, never both. Alt+Up/Down moves the focused link, group, or folder.
- Sort and "Remove duplicates" for "Unsorted" sit behind the "..." of its row. "Delete all" is in the group menu, and a group's head no longer sticks while scrolling.
- Root groups reorder by drag and have the full group menu. The wireframe drops both, the old screens had them.
- Times read "today 14:05" and the last sync a date and time, where the wireframe says "just now" and "1 minute ago".
- A save with settings, trash, or import open puts the list in a tab of its own, since settings may show a recovery key that appears once.
- The device name can only be set at sign-in, since the server has no rename.
- The extension icon is still blue. The design has no hue.
- On a 390px screen the tree stays above the links, as in the wireframe, and takes up to 40% of the height. Every screenshot judge asked for a tree that folds into one row.
- Undo of a link's move or delete brings back the group it was in, with the other links that group still held, when the group was trashed in between. "Move back" on an unnamed group that emptied brings its links too.

## Known gaps

- Undo ignores a lock set after the change, and undoing a copy purges the copy even when another page moved it. No original link is lost.
- `docs/candidates.md` holds the open UI review findings.

## Stops

- The owner sees the built screens before a push to `main`, which releases and deploys.

## Done when

The built screens follow the wireframe's rules in both browsers, and `pnpm test`, `pnpm test:e2e`, `pnpm test:e2e:firefox`, `pnpm check`, and `pnpm lint` pass. The server tests and the sync e2e need `TEST_DATABASE_URL` (`apps/server/README.md`).
