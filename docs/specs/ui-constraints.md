# UI constraints

What any savetab UI must respect because the browser, the data, or accessibility forces it. Everything else (layout, navigation, color, type, density, components) is a design choice and belongs in `DESIGN.md`. Read this before planning a screen. The API facts behind the browser rules are in `browser-apis.md`, except the ones linked here.

## Browser

- A toolbar popup measures at most 800x600px in Chrome and closes when focus leaves it. Sign-in, the passphrase, the recovery key, and file import therefore live in a tab page. ([Chrome action](https://developer.chrome.com/docs/extensions/reference/api/action), [Chrome popup](https://developer.chrome.com/docs/extensions/develop/ui/add-popup))
- With no savetab page open, the toolbar icon is the only surface that can show a state. Its badge fits about four characters.
- Sign-in opens a separate browser window that the user can close. The page behind it needs a waiting state and a canceled state.
- A browser permission prompt opens only from a click, so each optional import has its own button and a refused state.
- A side panel is possible in both browsers through different APIs: `sidePanel` in Chrome, with its own permission, and `sidebar_action` in Firefox, which opens the sidebar on install. Chrome opens it only on a user action. ([Chrome sidePanel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [MDN Sidebars](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/user_interface/Sidebars))
- A control for something one browser lacks is absent there, not disabled: the reading list import, and the link to the shortcuts page, are Chrome only.

## Data

- The list works in full without an account. Sync is optional, and no sync state blocks the list.
- Every page can be open more than once and beside the background worker. A screen shows stored state live and keeps none of its own that another page could change.
- Some settings apply to this device and the rest sync to every device. The settings screen tells the two apart.
- The account has no name or email on the client. A screen identifies it by server and device name.
- The recovery key exists only in the page that made it. Leaving that page loses it, so the step ends with the user's confirmation.
- The server is reachable only on the tailnet, and a device syncs by polling. "Cannot reach the server" is an ordinary state that heals itself, and no screen promises instant sync.

## Sync states

Every surface that shows sync tells these apart in words, not by color alone. "Not signed in" is no fault, so it shows as the offer to sign in:

| State | User action |
|---|---|
| Not signed in | Sign in, optional |
| Signed in, passphrase not entered | Enter the passphrase |
| Synced | None |
| Changes waiting to upload | None |
| Server unreachable or failing | None, it retries |
| Signed out by the server | Sign in again |
| Encryption reset on another device | Enter the new passphrase |

A state that needs the user is visible on the list page without opening settings.

## Accessibility and language

- Text contrast is 4.5:1 or more in the light and the dark theme, and keyboard focus is visible.
- Each action reachable by hover or drag is also reachable by keyboard.
- `prefers-reduced-motion` turns off non-essential motion.
- English and Korean both fit every layout. Stored titles mix scripts and run long.
