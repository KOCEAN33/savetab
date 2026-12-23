# Plan: OneTab parity, then self-hosted sync

Status: draft

Goal: a Chrome and Firefox extension with OneTab 2.24's features (`docs/specs/features.md`), whose saved tabs sync across a user's devices through a multi-user server backed by Postgres. Safari and mobile clients follow.

## Invariants

- The local store is the source of truth on each device. The extension works fully offline and without an account.
- Every item has a client-generated UUIDv7 id. No id comes from the server.
- Every local write goes through `core` mutations, which also append to the outbox. UI code never writes to IndexedDB directly.
- Order is a fractional index string, so two devices that reorder concurrently both converge.
- Deleting moves an item to trash. Emptying trash leaves a tombstone, so a delete propagates to other devices.
- `core` has no browser API imports. The extension, the server tests, and future clients all reuse it.

## Data model

```ts
type Id = string;      // UUIDv7
type Hlc = string;     // hybrid logical clock, "<ms>-<counter>-<deviceId>", sorts lexically

interface ItemBase {
  id: Id;
  parentId: Id | null;            // null = root folder
  order: string;                  // fractional index within parent
  createdAt: number;
  modifiedAt: number;
  accessedAt: number | null;
  trashedAt: number | null;       // non-null = in trash
  purged: boolean;                // tombstone after trash is emptied
  title: string;                  // "" = default label
  notes: string;
  star: boolean;
  task: 'none' | 'pending' | 'done';
  archived: boolean;
  collapsed: boolean;
  quickOrder: string | null;      // fractional index in the quick list, null = not listed
  clocks: Record<string, Hlc>;    // last-writer-wins clock per field
}

interface Link {                  // title and notes shared by every tab with this URL
  id: string;                     // "link-" + hash of url, the same on every device
  kind: 'link';
  url: string;                    // normalized
  title: string;
  notes: string;
  purged: boolean;
}

interface Folder extends ItemBase { kind: 'folder'; pinnedTop: boolean }

interface Group extends ItemBase {
  kind: 'group';
  pinnedTop: boolean;
  locked: boolean;
  openAs: { mode: 'window' | 'tabGroup'; color?: string; collapsed?: boolean };
  restoreTarget: 'default' | 'current' | 'new' | 'incognito';
}

interface Tab extends ItemBase { kind: 'tab'; url: string; favIconUrl: string; pinOnOpen: boolean }

interface Op {                    // outbox entry, one per item write
  v: number;                        // format version, OP_VERSION
  opId: Id; itemId: Id; hlc: Hlc;
  kind: Kind;                       // on every op: a field op can arrive before the record's first op
  fields: Record<string, unknown>;  // syncable fields of the kind only, each merges on its own clock
}
```

Settings split in two. Synced settings (exclusions, duplicate rule, restore rules, display rules) are the record with id `settings` in the item store, so they merge like an item. Each excluded host is its own field, `exclude:<host>`, so hosts added on two devices both stay. Device settings (toolbar action, startup, context menu, theme) stay in `browser.storage.local`.

A tab's title and notes live on a `Link` record shared by every copy of its URL (features.md "Data hierarchy"). See P2 step 1.

Merge rule for incoming ops (`mergeRemote` in `core`): a field takes the op's value when the op's HLC is greater than the field's clock. A field outside the kind's syncable list is dropped. An op whose clock runs more than `MAX_SKEW_MS` ahead of the server's receive time is skipped on every device. A live item left under a purged parent moves to the root, a tab into a group there. Only clients run this rule. The server stores encrypted ops and never merges (`P4`).

## Stack

- pnpm workspace. `packages/core` (TypeScript, data model, mutations, merge, import and export parsing). `apps/extension` (WXT, Svelte 5, TypeScript).
- WXT builds MV3 for Chrome and Firefox from one source, and has a Safari build path for `P5`.
- IndexedDB through Dexie. `liveQuery` pushes changes to every open OneTab page.
- Drag and drop: the project's own pointer-event code, `apps/extension/lib/drag.svelte.ts` for the pointer and `drop-target.ts` for the rules.
- Tests: Vitest for `core` and extension logic, Playwright with a loaded extension for Chromium end to end, and a GUI run for Firefox (`docs/guides/firefox-check.md`).
- Lint and format: oxlint, oxfmt.
- Server (`P4`): Go and Postgres in `apps/server`.

## Phases

### P1: classic OneTab core

Built. Every `P1` item in `docs/specs/features.md` works in Chrome and Firefox.

### P2: v2 organization

Built, in Chrome and Firefox. The steps below record what each one built.

Steps run in this order. Each step is done when its check passes plus `pnpm test`, `pnpm test:e2e`, `pnpm check`, and `pnpm lint`. A value marked *(savetab choice)* has no observed OneTab counterpart.

1. **Data model.** Shape changes land before any UI.
   - `Link` record: `{ id, kind: 'link', url, title, notes, purged }`. `url` is the normalized URL: `new URL(raw).href` for http, https, ftp, ws, wss, and file, and the raw string for any other scheme or when parsing fails, since engines serialize other schemes differently. `id` is `link-` plus a 106-bit hex hash of the normalized URL (two cyrb53 runs with different seeds). It is synchronous, since a Dexie transaction commits on any non-IndexedDB await. Two devices that store the same URL make the same id, so their writes merge.
   - A tab shows its `Link` title when the `Link` exists, else its own `Tab.title`. Storing a tab creates the `Link` with the tab's title when none exists. `titleOnDuplicate: 'update'` writes the `Link` title. Renaming or noting a tab writes the `Link`.
   - Emptying trash purges a `Link` when no live or trashed tab has its URL.
   - `ItemBase` adds `collapsed: boolean` and `quickOrder: string | null` (fractional key in the quick list, null = not listed).
   - Synced settings add `copyFormat: 'rich' | 'urlTitle' | 'titleUrl' | 'url' | 'markdown'` (default `rich`).
   - `NOTES_MAX = 5000` characters *(savetab choice)*.
   - Check: core tests show two copies of a URL sharing a renamed title and notes, two devices converging on one `Link`, and an orphan `Link` purged with the trash.
2. **Folders and navigation column.** The page shows one folder at a time: its folders, then its groups, in display order. A left column lists the folder tree, recent folders and groups (last 10 opened, device setting), and a filter: show everything, folders only, named only. A breadcrumb leads back to root. "New folder" creates a folder at the top of the current folder. Dragging a group onto a folder in the column moves it there. New stores still land at the root.
   - Check: e2e makes a folder, moves a group into it, opens it, and returns to root through the breadcrumb.
3. **Item menus and flags.** One menu component serves folder, group, and tab rows. A tab row gets a "More" button shown on hover and focus, like the delete cross.
   - Rename, notes (text area capped at `NOTES_MAX`, shown under the title), star, make task / mark done / remove task, mark archived (weak text on the border-color background: stylelint rejects striped gradients as a tell), pin to top, lock.
   - Create group or folder above, within, below. An empty new group gets the title "New group" and opens in edit mode, since an empty unnamed group is not shown.
   - Merge into parent (folder: children move to its parent, then the folder goes to trash). Merge with inner groups (folder: every group below it merges into its first group).
   - Remove duplicates: within here, here that exist elsewhere, elsewhere that exist here. Duplicates compare normalized URLs. The first copy in display order stays. Removed copies go to trash.
   - Copy links to clipboard in `copyFormat`: `URL | Title`, `Title URL`, URL only, Markdown `[Title](URL)`, or rich text (`text/html` links plus a plain-text fallback). The options page sets `copyFormat`.
   - The emoji picker shortcut on notes goes to `docs/candidates.md`: features.md does not say what it does.
   - Check: core tests for merge and each remove-duplicates variant, e2e for adding a tab note that shows on a second copy of the URL.
4. **Move and copy.** A location chooser dialog lists folders and groups with a search field. Move uses `moveItems`. Copy duplicates items and their subtrees with new ids. Dragging with Ctrl or Alt held copies instead of moving. Dropping a group on another group's entry in the folder column merges its tabs into that group. The main list reorders under the pointer, so a header there moves away before the drop lands.
   - Check: core tests for copy (new ids, same `Link`) and group merge, e2e for "Move" through the dialog.
5. **Multi-select and bulk actions.** A tick before each tab and group head toggles selection. Right-click on a tick opens: Select all, Deselect all, Invert selection, Select all except this, Select this and above, Select this and below, in the current view's order. A bar shows the count and actions: Restore, Move, Copy, Star, Archive, Make task, Copy links, Move to trash. Restoring more than 50 tabs asks "You are about to open {N} tabs". One open is capped at 500 tabs.
   - Check: unit tests for the selection commands, e2e for select all and bulk trash.
6. **Search.** A header field with a match count. Terms match the shown title, URL, and notes of tabs, groups, and folders. Filters: case sensitive, whole words, created on or after, created on or before, starred, tasks, has notes, named only, archived / non-archived / both, restrict to a folder. Results show matching tabs under their groups. Omnibox keyword `11` lists the top 6 matches as suggestions. Choosing a suggestion opens its URL. Pressing Enter on typed text opens the page with `?q=<text>`. The search function lives in `core`.
   - Check: core tests for each filter, e2e for typing a term and reading the count.
7. **Sort, collapse, paging.** A "Sort groups" control in the folder bar sorts the current folder's groups, root included: A-Z, recently created, recently modified, recently accessed, each with reverse. Sorting rewrites order keys, so it syncs. Tabs keep their order. The collapse toggle on a group or folder head writes `collapsed`. A collapsed group hides its tabs. A collapsed folder hides its subtree in the folder column. A folder shows 50 groups per page with "Next {N}" and "Previous {N}" *(savetab choice: page size)*.
   - Check: core test for each sort key, e2e for collapse and paging.
8. **Keyboard navigation.** Tab enters the list on the first row. Up and Down move between rows, Enter opens a tab or restores a group, Left collapses and Right expands, Backspace goes to the parent folder, Esc leaves the list. `/` focuses search, `Alt+/` focuses search restricted to the current folder *(savetab choice: the key)*.
   - Check: e2e drives each key.
9. **Tasks view and quick list.** A header link "Tasks ({pending} pending, {done} done)" opens a view of tasks, pending first, each with a done toggle. Tab and group menus get "Add to quick list" and "Remove from quick list", since the quick list holds tabs and groups (features.md). The quick list shows in the navigation column under the folder tree, in `quickOrder`. Removing an entry clears `quickOrder` and leaves the item.
   - Check: e2e marks a task done and adds and removes a quick list entry.
10. **Send to a group from the context menu.** A "Send this tab to" submenu lists the 5 most recent destination groups, then named groups that are not locked, up to 20 entries. Recent folders and locked groups are skipped. The menu rebuilds when an entry changes, such as a group title. The recent destination list is a device setting, updated by each send and each move through the location dialog.
    - Check: e2e sends a tab to a named group through the menu click handler.

### P3: v2 capture and restore extras

Built, in Chrome and Firefox. The steps below record what each one built.

Steps run in this order. Each step is done when its check passes plus `pnpm test`, `pnpm test:e2e`, `pnpm check`, and `pnpm lint`. A value marked *(savetab choice)* has no observed OneTab counterpart. Locales land before the steps that add UI, so new strings go straight into both message files. The Chrome and Firefox API differences each step relies on are in `docs/specs/browser-apis.md`.

1. **Data model and settings.** Shape changes land before any UI.
   - `GroupFields` adds `openAs: { mode: 'window' | 'tabGroup'; color: TabGroupColor; collapsed: boolean }` (default `{ mode: 'window', color: 'grey', collapsed: false }`) and `restoreTarget: 'default' | 'current' | 'new' | 'incognito'` (default `'default'`). `TabGroupColor` is `'grey' | 'blue' | 'red' | 'yellow' | 'green' | 'pink' | 'purple' | 'cyan' | 'orange'`, Chrome's set. A record without these fields reads as the default.
   - Synced settings add `tabGroupRestore: 'current' | 'new'` (default `'current'`) and `discardOnOpen: boolean` (default `false`).
   - `DeviceSettings` adds `theme: 'auto' | 'light' | 'dark'` (default `'auto'`) and `language: 'auto' | 'en' | 'ko'` (default `'auto'`). `toolbarAction` adds `'popup'`.
   - `NewTab` adds optional `pinned`. Storing a pinned tab writes `pinOnOpen: true`.
   - `ListView` fills a group record's missing `openAs` and `restoreTarget` with the defaults, so every reader sees both fields.
   - Check: core tests show a stored pinned tab with `pinOnOpen`, and an old group record reading as the default `openAs` and `restoreTarget`.
2. **Locales.** `apps/extension/locales/en.json` and `ko.json` hold every UI string as flat camelCase keys with `{name}` placeholders. A count string has `_one` and `_other` keys, picked by `Intl.PluralRules`. `lib/i18n.ts` exports `t(key, vars?)` and `tn(key, n, vars?)`, reads the device `language`, and resolves `'auto'` from `browser.i18n.getUILanguage()`: `ko*` maps to `ko`, everything else to `en`. A missing `ko` key falls back to `en`. `browser.i18n.getMessage` is not used for page text, because the browser does not let an extension switch its language at runtime.
   - Pages, context menus, the omnibox, and dialogs all call `t`. The background rebuilds menus when `language` changes.
   - The manifest name, description, and command descriptions use `__MSG_*__` from `public/_locales/{en,ko}/messages.json`, with `default_locale: 'en'`. These follow the browser language only.
   - The options page gets a Language choice: Automatic, English, 한국어.
   - A unit test checks that `en.json` and `ko.json` have the same keys.
   - Check: e2e sets `language: 'ko'` and reads the Korean page total and a Korean group menu entry.
3. **Themes.** `DESIGN.md` and `tokens.css` add a dark palette *(savetab choice)*: surface `#202124`, on-surface `#e3e3e3`, on-surface-weak `#9aa0a6`, border `#3c4043`, primary `#8ab4f8`, primary-tint `#2a3243`, danger `#f28b82`. Each text color keeps 4.5:1 on its surface. The dark values apply under `prefers-color-scheme: dark` when `<html>` has no `data-theme`, and always under `data-theme="dark"`. `lib/theme.ts` sets `data-theme` on every extension page from the device `theme`, and removes it for `'auto'`. A header button in the list page cycles Automatic, Light, Dark and shows the current one as text.
   - Check: e2e switches to Dark and reads the computed `--color-surface` on the list page.
4. **Restore targets, pinned and discarded tabs, placeholder page.**
   - The group menu gets Restore in this window, Restore in a new window, Restore in a new incognito window. Choosing one writes the group's `restoreTarget`. Restore all and a title click on that group then use `restoreTarget` instead of `restoreGroupTarget`, until the group menu's "Use default restore" sets it back to `'default'`.
   - Incognito: `browser.extension.isAllowedIncognitoAccess()` runs first. When false, the page shows "Allow savetab in private windows on the browser's extensions page" and opens nothing. When true, `browser.windows.create({ incognito: true, url: urls })` opens the tabs. A stored tab from an incognito window is stored like any other tab, once the user allows the extension there.
   - The tab menu gets "Pin tab when opened", a toggle on `pinOnOpen`. `restore.ts` already passes `pinned: t.pinOnOpen`.
   - Discard on open: with `discardOnOpen`, each restored tab except the active one opens unloaded. Firefox passes `discarded: true` and `title` to `tabs.create`. Chrome creates the tab with `active: false`, waits for its first `tabs.onUpdated` with a `url`, then calls `tabs.discard`. A failed discard leaves the tab loaded and logs a warning. The options page gets "Discard tabs on open".
   - Placeholder page: a new `placeholder` entrypoint shows the URL in a read-only field, a Copy button, and "Your browser does not let extensions open this address. Copy it into the address bar." When `tabs.create` rejects a URL, `restore.ts` opens `placeholder.html?url=<encoded>` in its place. The tab stays listed: the after-restore rule applies only to tabs that opened their own URL *(savetab choice)*.
   - Check: unit test for the choice between `restoreTarget` and `restoreGroupTarget`, e2e for "Restore in a new window" sticking to the group and for `about:config` or `chrome://crash` opening the placeholder page.
5. **Browser tab groups.** The manifest adds the `tabGroups` permission. Code that touches `browser.tabGroups` checks that it exists first, and treats a missing API as no tab groups.
   - `NewTab` adds optional `browserGroup: { title: string; color: TabGroupColor; collapsed: boolean } | null`.
   - Storing: `capture.ts` reads each tab's `groupId`, and `tabGroups.get` for its title, color, and collapsed state. Tabs in one browser tab group become one savetab group with that title and `openAs: { mode: 'tabGroup', ... }`. The ungrouped tabs of the same store become one plain group. The groups keep the window's tab order, the first at the top *(savetab choice: OneTab's split is not observed)*. A single-tab send ignores browser tab groups.
   - Restoring a group with `openAs.mode === 'tabGroup'` opens its tabs, calls `tabs.group({ tabIds, createProperties: { windowId } })`, then `tabGroups.update` with title, color, and collapsed. `tabGroupRestore` picks the current window or a new one.
   - The group menu gets "Open as browser tab group", a toggle on `openAs.mode`, with a color choice from `TabGroupColor` and a "Collapsed" toggle.
   - Check: unit test for splitting a window's tabs by `groupId`, e2e that stores a window with one browser tab group and restores it as a tab group with its title and color.
6. **Rich text, dropped links, bookmarks, reading list.**
   - `lib/links-in.ts` turns `text/html` into `LinkLine[]` with `DOMParser` (every `<a href>` with an `http`, `https`, or `ftp` scheme, its text as the title), and `text/uri-list` or plain text into lines through `parseImportText`.
   - The import page's text area takes a rich text paste: when the clipboard has `text/html`, its links replace the pasted text as `URL | Title` lines.
   - The list page takes a drop of text or links from outside the extension: the links become a new group at the top of the current folder. A drop that carries savetab's own drag data keeps its P2 meaning.
   - Bookmarks: the import page gets "Import bookmarks". `bookmarks` is an optional permission, requested in the button's click handler. A folder picker lists the bookmark tree. Each chosen bookmark folder becomes a savetab folder at the root, its sub-folders become sub-folders, and the bookmarks directly inside a folder become one group in it.
   - Reading list (Chrome only, hidden where `browser.readingList` is missing): "Import reading list", behind the optional `readingList` permission, stores every entry as one group at the root.
   - Check: unit tests for HTML and uri-list parsing, e2e for a rich text paste and a bookmark folder import. Permission prompts cannot be clicked in Playwright, so the e2e build grants `bookmarks` as a required permission.
7. **Save as HTML.** The folder and group menus get "Save as HTML file". `core` `exportHtml(view, id)` returns one standalone HTML page: the item's title as `<h1>`, each group as an `<h2>` with its title or "{N} tabs", each tab as a link with its shown title, notes as text under it, and inline styles only. The page downloads it as `<title or savetab>.html` through a Blob URL and an `<a download>` click, then revokes the URL.
   - Check: core test for `exportHtml` escaping and nesting, e2e catching the download and reading its links. The Firefox check confirms the file downloads instead of opening. When it opens instead, stop and ask: the fallback is the `downloads` permission.
8. **Action popup.** With `toolbarAction: 'popup'`, the background calls `browser.action.setPopup({ popup: 'send.html' })`, and an empty popup for every other value. The `send` entrypoint lists the current window's tabs with ticks, all ticked except the ones the filters hide.
   - Filters, each a checkbox: include pinned (off), include grouped in a browser tab group (on), include already stored (on), and per-domain lines that untick every tab of a host.
   - Destination: "New group" (default) with a group title field, or an existing group chosen from a search field over group titles, showing the recent destinations from P2 step 10 first. `/` focuses the destination search.
   - Actions: "Send N tabs" stores the ticked tabs into the destination and closes them. "Close tabs already stored in savetab" closes open tabs whose normalized URL is already listed. "Close these duplicates" closes every open tab whose normalized URL repeats an earlier open tab. "Merge open tabs here", shown when the destination is an existing group, stores the ticked tabs into it.
   - The entrypoint is not named `popup`: WXT would make a `popup` entrypoint the manifest's `default_popup`, and `action.onClicked` would never fire.
   - Check: e2e opens `send.html` in a tab with a window id query parameter for the e2e build, unticks one tab, sends to a named group, and reads the list.
9. **Weekly local backup.** The manifest adds `alarms`. An alarm `weekly-backup` every 7 days writes `{ takenAt, records }` (every item record, links and settings included) to `browser.storage.local` under `backup`. Startup checks for data loss: when `db.items` holds no record and `backup` holds records, `core` `restoreSnapshot(tx, records)` writes them back inside `transact`, and the list page shows "Your list was restored from the backup of {date}". The options page shows the last backup time and a "Back up now" button. Uninstall clears both stores, so the backup covers lost IndexedDB data, not a reinstall.
   - Check: unit test for `restoreSnapshot`, e2e that backs up, clears `db.items`, stops the background worker through CDP, and reads the restored list. `chrome.runtime.reload()` would unload an extension loaded with `--load-extension`.
10. **Firefox check.** Run `docs/guides/firefox-check.md` over the P3 pages: Korean locale, dark theme, the three restore targets, discard on open, the placeholder page, storing and restoring a browser tab group (Firefox 139 or later), a rich text paste, a bookmark import with the real permission prompt, Save as HTML, the popup, and Back up now. Done when each works in Firefox or a failure is written down.

### P4: sync server

Multi-user accounts, device registration, op push and pull with HLC merge, Postgres schema, share as a web page.

Login is OIDC. The server is the relying party for any configured issuer, and maps `(issuer, sub)` to a user in its own table so other login methods can join later. The extension runs authorization code with PKCE through `browser.identity.launchWebAuthFlow`. The server then issues its own per-device access and refresh tokens. IdP tokens never reach the extension.

Ops are end-to-end encrypted. The server stores ciphertext and never sees an item id, a URL, a key, or the sync passphrase. The server, its database, and its backups are untrusted for confidentiality and trusted for availability. The issuer sees the login password and never the passphrase. Why every data path is symmetric: `docs/adr/0001-symmetric-passphrase-key-hierarchy.md`.
- The first device makes a random account key and a random recovery key, and the user sets a sync passphrase. The server stores the account key wrapped twice, under the passphrase and under the recovery key. The recovery key is shown once.
- A new device joins by the passphrase or the recovery key: it unwraps the account key and shows the server the key proof, and only then may it sync. After a recovery key join the sync page offers a new passphrase.
- A joined device can change the passphrase, make a new recovery key, which the old one stops opening, and reset encryption: a new account key and generation, a new passphrase and recovery key, and the server's log replaced by a snapshot of this device's list. Every other device then answers `rejoin` and joins again.
- The server keeps an append-only log and never merges. Clients decrypt and merge. A pull returns each op's receive time, which the skew rule compares against. A device whose own clock runs more than `MAX_SKEW_MS` ahead of the server's does not push, since every other device would skip its ops.
- A pulled op that fails to open with `CryptoError` is skipped: its `seq` is appended to `meta` `skippedOps` and the cursor moves past it, so one bad blob does not hold the log. Any other failure, a snapshot that does not open included, stops the cycle.
- A shared web page uses its own random key in the URL fragment. The page is a copy taken when the user shares: later edits to the list do not change it.

Formats:

- Every HKDF here is HKDF-SHA256 with an empty salt and a 32-byte output unless stated.
- Account key: 32 random bytes, with a generation, a u32 that is 1 for an account's first key and rises by 1 with each reset. The data key that seals ops and snapshots is HKDF of it with info `savetab-data-v2`. The key proof is HKDF of it with info `savetab-auth-v2|<generation>`. The server stores only the SHA-256 of the proof.
- Sync blob: `0x02 | generation (4 bytes, big-endian) | nonce (12 bytes) | AES-256-GCM ciphertext and tag`. Ops, snapshots, and wraps use it, and opening refuses a blob whose version byte or generation differs from the key's. Version 1 blobs are not read.
- Op blob: a sync blob under the data key. The plaintext is the op as UTF-8 JSON. AAD is `savetab-op-v2|<user_id>|<generation>|<op_id>`. The item id stays inside the ciphertext: a link id is a non-cryptographic hash of its URL, so a plaintext item id would let the server test URLs against it.
- Snapshot blob: a sync blob under the data key. The plaintext is the JSON array of every item record the device holds, each with its field clocks, purged records included. AAD is `savetab-snapshot-v2|<user_id>|<generation>|<seq>`, so the server cannot hand out an older snapshot under a newer `seq`.
- Share blob: `0x01 | nonce (12 bytes) | AES-256-GCM ciphertext and tag`, under a random 32-byte key made for that share. AAD is `savetab-share-v1`. The plaintext is UTF-8 JSON `{ v: 1, title, notes, items }`, the shared folder or group. An item is `{ kind: 'group', title, notes, tabs: [{ url, title, notes }] }` or `{ kind: 'folder', title, notes, items }`. A shared group is a root with that one group in `items` and empty `notes`. A title is the text the list shows, so a group with no title carries its tab count label. The share URL is `<server>/v2/shares/<share id>/view#<key as unpadded base64url>`.
- Recovery key: 32 random bytes, shown as Crockford base32 in 13 groups of 4, the last character carrying one bit. Reading it ignores case, hyphens, and spaces, and takes O as 0 and I or L as 1. Its key-encryption key is HKDF of it with info `savetab-kek-recovery-v2`.
- Passphrase: 12 to 1024 code points after NFKC, with no other rule. A passphrase outside the bounds throws `PassphraseLengthError`. Its key-encryption key is Argon2id of its NFKC UTF-8 bytes with a 16-byte salt made with each wrap, t=3, m=65536 KiB, p=4, 32 bytes out, the second recommended setting of RFC 9106. The wrap stores `{ alg: 'argon2id', t, m, p, salt }` beside it, and unwrapping refuses any other setting, so a server can neither weaken nor inflate the work. It lives in `packages/core/src/passphrase.ts`, the package entry `@savetab/core/passphrase`, on `hash-wasm`. Only the sync page imports it (`.oxlintrc.json`), and the extension pages' CSP adds `'wasm-unsafe-eval'` for it (`apps/extension/wxt.config.ts`).
- Wrap: a sync blob of the account key under a key-encryption key, AAD `savetab-wrap-v2|<user_id>|<generation>|<kind>`, `kind` being `passphrase` or `recovery`.

Postgres schema. Each step adds the tables it uses in its own migration:

```sql
users(id uuid PK, next_seq bigint, key_generation integer, key_proof_hash bytea, created_at)   -- key_generation null before the first key
identities(issuer text, subject text, user_id, PK (issuer, subject))
devices(id uuid PK, user_id, name text, key_generation integer, created_at, revoked_at)   -- key_generation null until the device proves a key
sessions(token_hash bytea PK, device_id, kind 'access' | 'refresh', expires_at)   -- SHA-256 of an opaque random token
logins(state_hash bytea PK, redirect_uri, client_state, code_challenge, nonce, issuer_verifier, code_hash bytea, user_id, expires_at)   -- one login in flight
ops(user_id, seq bigint, op_id uuid, device_id, ciphertext bytea, received_at timestamptz, PK (user_id, seq), UNIQUE (user_id, op_id))
key_wraps(user_id, kind 'passphrase' | 'recovery', kdf jsonb, wrapped_key bytea, created_at, PK (user_id, kind))   -- the current generation's wraps
snapshots(user_id PK, seq bigint, ciphertext bytea, created_at)
shares(id uuid PK, user_id, ciphertext bytea, created_at, expires_at)
```

A push takes `users.next_seq` under a row lock, so one user's ops commit in `seq` order and a pull by `seq` never skips one.

HTTP API: `apps/server/api/openapi.yaml` is the contract, JSON under `/v2` with `Authorization: Bearer <access token>`. It holds every path, field, limit, and status. What it leaves to this plan:

- A device that gets 409 from `GET /v2/ops` reads the snapshot and pulls from its `seq`. A `PUT /v2/snapshot` deletes the user's ops with `seq` at or below the snapshot's. An op a device pushes again after a snapshot covered it is stored again, and the merge rule makes it a no-op. The 64 MiB snapshot limit is a savetab choice.
- Access. Each operation declares `x-savetab-access`: `open` takes no token, `signed-in` the token of a device that is not revoked, and `keyed` a signed-in device whose `key_generation` equals its user's. A keyed operation answers any other device 403 `/problems/key-generation`. A push, a snapshot upload, and a reset read the user's generation again under the user's row lock, since a reset may have raised it after the token check. A push and a snapshot upload also read the generation in each blob's header and answer 403 `/problems/key-generation` for one that is not the user's, and 400 for data without a sync blob header, so ops a device sealed under its old key before its own reset never reach the log. A device may revoke itself while only signed in, and revoking another device takes a keyed caller.
- Account key. `GET /v2/account-key` answers 404 before the first key. `PUT /v2/account-key` takes the first key only, 409 after, and keys its caller at generation 1. `POST /v2/devices/current/key-proof` keys its caller at the generation whose stored proof hash matches, else 403 `/problems/key-proof`. `PUT /v2/account-key/wraps/{kind}` replaces one wrap of the current generation.
- Reset. The device pushes its outbox, pulls to the end of the log, and seals its snapshot for `seq` = its cursor + 1, since the AAD binds the seq. `POST /v2/account-key/reset` checks, under the user's row lock, that the generation is the current one plus 1 and `seq` is `next_seq`, else 409 with nothing changed. It then deletes the user's ops and snapshot, stores the new snapshot at `seq`, sets `next_seq` to `seq + 1`, stores the new wraps and proof hash, and keys the caller. On 409 the device pulls again and retries, 3 tries in all. The snapshot's `seq` is above every device's cursor, so each device's next pull is sent to it.
- A revoked device's access and refresh tokens answer 401 from then on. A device revokes itself to sign out. An already revoked device and another user's device answer 404.
- Shares. A share lives 30 days *(savetab choice)*. `POST /v2/shares` also deletes every expired share. An expired share and, on delete, another user's share answer 404.
- The viewer page, `GET /v2/shares/{share_id}/view`, is the same HTML for every id, with its style and script inline. The script reads the key from the fragment, fetches the share one path segment up, opens the blob with WebCrypto, and builds the page with DOM text nodes, never `innerHTML`. A link gets an `href` only when its URL is `http:` or `https:`. A missing share, a missing key, and a blob that does not open each show a message in place of the list. The answer carries `Content-Security-Policy: default-src 'none'; script-src '<hash of the script>'; style-src '<hash of the style>'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and `X-Robots-Tag: noindex`.
- Every answer carries `Access-Control-Allow-Origin: *`, and an `OPTIONS` request answers 204 with the allowed methods and headers, so an extension calls the API from its own origin without a host permission. A request carries a bearer token and never a cookie.
- Login. The server talks to one issuer, set by `OIDC_ISSUER` *(savetab choice)*. Anyone the issuer logs in gets an account. `GET /v2/authorizations` is the URL the extension opens in its login window, with the S256 challenge of a verifier the extension keeps. The server redirects to the issuer with its own state, nonce, and PKCE pair, and a state older than 10 minutes counts as unknown.
- An access token lives 1 hour, a refresh token 90 days and is replaced on each use.

Steps run in this order. Each step is done when its check passes plus the five commands in `CLAUDE.md`. `pnpm test` and `pnpm check` include the server through `apps/server/package.json`. Server tests run against a real Postgres named by `TEST_DATABASE_URL`, in a database each test creates and drops (`apps/server/README.md`).

1. **Server skeleton and op log.** `apps/server`: Go module, embedded SQL migrations, the `users`, `devices`, `sessions`, and `ops` tables, bearer-token auth against `sessions`, `POST` and `GET /v2/ops`, `GET /livez` and `GET /readyz`.
   - Check: Go tests show a push read back in `seq` order by a second device, a repeated push stored once, one user unable to read another's ops, a request without a valid token answered 401, and concurrent pushes giving gapless `seq`.
2. **Account key and snapshot endpoints.** The access classes, the account key, its wraps, the key proof, and the reset.
   - Check: Go tests for each access class, a wrong proof, the 409 on a second key, a reset that leaves only the new snapshot and turns the other devices' keyed calls into 403 `/problems/key-generation`, a snapshot dropping older ops, and a stale `after` answered 409.
3. **OIDC login and device tokens.** Authorization code with PKCE. The extension's redirect URI comes from `browser.identity.getRedirectURL()`.
   - Check: Go tests against a fake issuer run in the test: a login makes a user and a device, a second login with the same `(issuer, sub)` makes a second device of the same user, and a used refresh token is rejected.
4. **Client crypto in `core`.** `sealOp`, `openOp`, snapshots, recovery key encode and decode, the key proof, and both wraps, on WebCrypto, which Node, browsers, and extension workers share, in `packages/core/src/crypto.ts`. The passphrase wrap is in `packages/core/src/passphrase.ts`.
   - Check: core tests with fixed keys and nonces against vectors computed with another tool, a tampered blob, wrong AAD, or another generation rejected, and a wrong passphrase or recovery key failing with `CryptoError`.
5. **Sync client in the extension.** A background loop runs one cycle at a time (`apps/extension/lib/sync.ts`): it pulls into `mergeRemote` inside `transact`, then pushes the outbox unless the device's clock runs more than `MAX_SKEW_MS` ahead of the pull's `serverTime`. A cycle starts when the outbox gains a row, when the account changes, and on a 1-minute alarm that exists only while the device has an account. A device that joins an account replaces its outbox with one op per record and clock, so it uploads the records it holds and not its edit history. The account, its tokens, the raw account key with its generation, and the pull cursor live in the `meta` table. Encryption runs outside `transact`.
   - Check: e2e with two browser profiles against a local server: a tab stored in one shows in the other. The server is `apps/server/cmd/savetab-e2e`, and the test logs in through the login endpoints.
6. **Account UI.** Sign in, set the passphrase and show the recovery key once, join by passphrase or recovery key, change the passphrase, make a new recovery key, reset encryption, list and revoke devices, sign out.
   - Check: e2e in Chromium and Firefox for each of these, a wrong passphrase or recovery key, and a reset that sends the other device to `rejoin` and back.
7. **Snapshots from the client.** A device uploads a snapshot when the log passes 5,000 ops since the last one *(savetab choice)*: at the end of a cycle that pushed, when its pull cursor is 5,000 or more above the `seq` of the last snapshot it uploaded or read. The snapshot's `seq` is the cursor. A 409 `stale_snapshot` counts as uploaded. A device whose pull answers 409 `snapshot_required` reads the snapshot, merges each field under its clock without queueing it for upload, moves its cursor to the snapshot's `seq`, and pulls on. Its own outbox stays and is pushed after.
   - Check: e2e with two browser profiles: the test pushes 5,000 ops as a third device, the first profile runs a cycle and `GET /v2/snapshot` then answers a `seq` of 5,000 or more, and the second profile joins after that and shows the tabs. Unit tests for the 5,000 threshold, a local tab kept and uploaded by a device that reads a snapshot, and a snapshot read queueing no upload.
8. **Share as a web page.** The menu of a folder or group has "Share as a web page" on a device with an account. It uploads the share, stores `share: { id, key, expiresAt }` on the record as a synced field, and copies the URL. While that share has not expired, the item's meta line shows "Shared until {date}" and the menu has "Copy share link" and "Stop sharing" instead. Stop sharing deletes the share on the server, taking 404 as deleted, and sets `share` to null. The key in the record is the base64url text of the URL. The viewer page's text is English.
   - Check: e2e that shares a group from the list page, opens the copied URL in a tab with no extension context, and reads the group's link titles and URLs there, then stops sharing and reads the page's "not found" message after a reload. Go tests for a share read back without a token, an expired share answered 404 and deleted by the next `POST`, a delete by another user answered 404, and the viewer's three answers with their headers. Core tests for the share blob and for the content of a folder with a sub-folder.
9. **Deployment.** Built ahead of steps 6 to 8: the container image, the homelab database, and the tailnet URL are in `apps/server/README.md` "Deployment". A public URL waits on the owner.

### P5: more clients

Safari through WXT's Safari build and Xcode. Mobile client reusing `core`.
