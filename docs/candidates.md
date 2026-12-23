# Candidates

Deferred work, not scheduled.

## OneTab behaviors seen in the real extension but not built

- The first restore shows a modal asking "After restoring tabs: remove from list / keep in list", with remove preselected. Nothing restores until the user saves a choice.
- The first group delete shows a tip: hover the group title and click X to move it to trash.
- Install opens the OneTab help page in a tab.
- Export strips the trailing slash when the URL path is only `/`.
- Notes have an emoji picker shortcut. features.md does not say what the shortcut does or opens.
- Group date line format is `M/D/YY h:mm AM/PM - <relative time>`, such as `11/9/26 8:09 PM - just now`. savetab shows the month and day, with the full date and time in a tooltip.

## User requests not yet built

The user asked for these on 2026-11-12, to be done later.

- An option to leave extension pages (`chrome-extension://`, `moz-extension://`, and similar) out of a send. Today only savetab's own pages and the empty pages in `BLANK_PAGES` (`apps/extension/lib/capture.ts`) are skipped.

## UI review findings left open

- The send popup opens on a filter label, with no heading. It shows an empty box when 0 tabs qualify, and another under "Existing group" when the list has no group.
- On a 390px screen the tree takes up to 40% of the height, so the first link sits at half the screen. A screenshot review of every screen asked for a tree that folds into one row.
- The list page reads every record before it draws (`db.items.toArray()` in `entrypoints/onetab/App.svelte`). A per-folder query would cut the read. `apps/extension/scripts/first-open.mjs` measures the first paint.
- On a 390px screen the selection bar wraps its 7 actions into 2 or 3 lines and covers the last rows. Every action, "Move to trash" included, looks the same.
- Group heads use role `treeitem` for keyboard focus, but no element around them has role `tree`.
- A menu opened near the bottom of the page covers the result line and its "Undo".
- A trash row names no address and no folder, so a tab and a group that starts with it look alike.
- The import screen shows no count of links and groups before an import or an export.
- A selection holds links or groups, so folders move one at a time.
- Undo ignores a lock set after the change, and undoing a copy purges the copy even when another page moved it. No original link is lost.
- The device name can only be set at sign-in, since the server has no rename.
- The extension icon is blue, and the design has no hue.
- `mergeGroups` in core has no UI caller. A group dropped on another lands beside it, where OneTab merges the two.
- Importing 12,000 lines on the import screen did not finish within 2 minutes. Not measured since the screen was rebuilt.

## Open choices and code follow-ups

- features.md lists two `P1` items that are not built: export from a chosen location (the import and export screen exports the whole root) and an import destination (import always lands at the root).
- `e2e/account.spec.ts` "a removed device keeps its list" failed once in Chromium and passed the next 11 runs alone and a full run. Its error was not kept, and no cause is known.
- The Firefox GUI check has not covered P2 multi-select, sort, collapse, paging, or keyboard navigation. Chromium e2e covers them.

- An unnamed group reads as its first link and how many follow on the list, and as its tab count in the context menu, the HTML file, and a shared page (`lib/menus.ts`, `lib/save-html.ts`, `lib/share.ts`).
- Errors thrown by `@savetab/core`, such as a locked group refusing a change, reach `alert` in English. Core has no locale, so a translation needs error codes mapped to locale keys.
- Restoring a single tab ignores `discardOnOpen`. Only group and selection restores discard.
- "Import reading list" shows in every Chrome build, since `browser.readingList` is undefined until the optional permission is granted. No e2e or GUI run has imported a real reading list.
- A group's sticky `restoreTarget`, such as incognito, is not shown on the group, so "Restore all" opening a private window can surprise the user. `states` in `lib/names.ts` could name it.
- The rich text paste unit test covers anchor filtering only. `DOMParser` parsing is covered by the e2e paste, since vitest runs without a DOM.

## Sync server follow-ups

- A refresh token used twice answers 401 and nothing else. Revoking the device on a reused token would cut off a thief who refreshed first.
- `GET /v2/authorizations` stores one `logins` row per request without a bearer token or a rate limit. Rows expire after 10 minutes and the next start deletes them.
- The server logs in through one issuer and gives an account to anyone that issuer logs in. `identities` is keyed by `(issuer, subject)`, so a second issuer or an allow list can join.

Open questions for the owner about the `/v2` contract (`apps/server/api/openapi.yaml`):

- The contract states the 1024-byte bound of a wrap and the 32-byte key proof in prose. The schema bounds only the base64 text, so the handlers hold the byte bounds.
- The contract names 404, 405, 413, 499, 500, and 503 for every operation in prose, not as a response of each operation.
- The contract is silent on: an unknown refresh token or login code as against a spent one, which failure wins when a request has no token and a bad body, and whether "the same caller" of a page token is the user or the device. The server answers an unknown one as a spent one, checks the token first, and binds a page token to the user.

- The outbox of a device with no account keeps every op since install and is never trimmed. Joining replaces it, so it could stay empty until the device joins.
- A share lives 30 days, fixed. A choice of the expiry at share time has no UI.
- A shared page is a copy. Showing later edits means "Stop sharing" and a new share, which changes the URL.
- A share uploaded just before its `setShare` write fails stays on the server until it expires, with no record that names it.
- The viewer page's text is English only.
- The Firefox e2e of sharing builds the URL from the record. Only the Chromium e2e reads the clipboard.
- Each device counts the 5,000 ops from the last snapshot it uploaded or read itself, so two devices that pull the same log both upload one. A pull answer that carried the snapshot's `seq` would let the second skip it.
- A snapshot holds the uploader's records with no receive time. A field the uploader wrote while its clock ran more than `MAX_SKEW_MS` ahead reaches a device that reads the snapshot, though every device skips that op in a pull.
- A snapshot is sealed and sent as one JSON body, base64 built in memory (`uploadSnapshot` in `apps/extension/lib/sync.ts`). No test measures it with a large list.
- A device that logs in on the settings screen and leaves the page before it holds the key stays in the account's device list. The login lives in the page's memory, so a reload starts over and the next login makes another device.
- `apps/extension/lib/account.ts` has no unit test. The e2e of `e2e/account.spec.ts` and `e2e-firefox/account.spec.ts` covers its flows.
- The recovery key shows at 16px and breaks where the line ends. A screenshot review asked for a larger key in rows of equal length.
- `meta` `skippedOps`, the `seq`s of pulled ops that did not open, has no size cap.
- `e2e-firefox/sync.spec.ts` "a device that joins uploads the tabs it already holds" once failed 5 runs in a row for about 5 minutes, with the joining profile holding 0 items right after the join, and passed more than 10 runs after on the same sources. No cause is confirmed.
- A snapshot that fails to open stops the sync cycle, unlike an op, by choice: skipping it would leave the device without the ops it replaced.
- A sync cycle that loaded the account key before this device's own reset can pull during the reset: ops sealed under the new generation land in `skippedOps`, and its cursor write can overwrite the one `saveResetKey` set.
- `ResetAccountKey` does not check the reset snapshot's header generation against the new one, as `PushOps` and `PutSnapshot` check theirs.
- A background worker stopped between a refresh answer and the write of the new tokens leaves the device with a spent refresh token, so it must log in again.

- The deployed server's Firefox redirect URI is computed as the SHA-1 of the add-on id. No login has checked it against `browser.identity.getRedirectURL()` in a real Firefox.

## Code review findings

Structure:

- `db` is exported from `lib/db.ts:38` and read in 10 files. Exporting read functions instead lets `no-restricted-imports` ban table access outside `lib/db.ts`. `scripts/lint-conventions.mjs` catches direct table writes until then.
- Tabs imported before import normalized URLs keep their raw `url`. Emptying trash can still purge a link such a tab shares, since `byUrl` looks up the normalized form. A one-time pass that rewrites stored tab URLs through a core mutation would close it.
- `sortGroups` reissues keys over live siblings only, so a trashed sibling can share a key with a live one. `orderKeys` re-keys the tie when something is inserted there.
- `mutations.ts` holds capture policy, tree edits, and trash. Its `max-lines` limit in `.oxlintrc.json` is 600 until it splits into `capture.ts`, `tree.ts`, `trash.ts`.
- A backup taken before database version 3 holds the excluded hosts as one `excludedDomains` array. `restoreSnapshot` drops that field, so a restore from such a backup loses the excluded hosts. The weekly backup replaces it within 7 days.

Lint rules not turned on:

- Type-aware oxlint rules such as `typescript/no-floating-promises` need the `oxlint-tsgolint` dependency.
- oxlint reads a `.svelte` file's script block only. Rules on template code, such as raw UI text outside `t` or an `e.currentTarget` read inside `act`, need eslint with `eslint-plugin-svelte`.

## Waiting on the user

- Review the Korean strings in `apps/extension/locales/ko.json` and `public/_locales/ko/messages.json`. Wording and terms are the user's call.
- P4 (sync server): whether the server gets a public name. It is tailnet-only, so a device syncs only on the tailnet, and a shared page opens only there. `GET /v2/authorizations` has no rate limit, which matters once it is public.

## More clients

- Safari through WXT's Safari build and Xcode, and a mobile client reusing `core` (P5 of `docs/plans/onetab-parity.md`). Starts when the owner asks for a client beyond Chrome and Firefox.
