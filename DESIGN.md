---
version: alpha
name: savetab
description: A list of stored links that people sort into groups and later restore a whole group from.
colors:
  ground: "#ebebeb"
  panel: "#ffffff"
  hover: "#f1f1f1"
  held: "#dadada"
  float: "#ffffff"
  ink: "#161616"
  on-ink: "#ffffff"
  weak: "#595959"
  line: "#d6d6d6"
  control: "#7c7c7c"
  dark-ground: "#0e0e0e"
  dark-panel: "#1c1c1c"
  dark-hover: "#282828"
  dark-held: "#3a3a3a"
  dark-float: "#262626"
  dark-ink: "#ededed"
  dark-on-ink: "#141414"
  dark-weak: "#a8a8a8"
  dark-line: "#2e2e2e"
  dark-control: "#7c7c7c"
  dark-favicon-plate: "#dcdcdc"
typography:
  meta:
    fontFamily: system-ui
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
  body:
    fontFamily: system-ui
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  link-title:
    fontFamily: system-ui
    fontSize: 15px
    fontWeight: 400
    lineHeight: 20px
  group-title:
    fontFamily: system-ui
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
  page-title:
    fontFamily: system-ui
    fontSize: 20px
    fontWeight: 600
    lineHeight: 28px
rounded:
  sm: 4px
  md: 8px
  lg: 12px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  xxl: 32px
components:
  page:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  group-panel:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.lg}"
    padding: 8px
  link-row:
    textColor: "{colors.ink}"
    typography: "{typography.link-title}"
    rounded: "{rounded.sm}"
    height: 40px
  link-row-hover:
    backgroundColor: "{colors.hover}"
  link-row-selected:
    backgroundColor: "{colors.held}"
  meta-text:
    textColor: "{colors.weak}"
    typography: "{typography.meta}"
  sync-problem:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.lg}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.on-ink}"
    rounded: "{rounded.md}"
  field:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
  field-border:
    backgroundColor: "{colors.control}"
  divider:
    backgroundColor: "{colors.line}"
  menu:
    backgroundColor: "{colors.float}"
    rounded: "{rounded.lg}"
---

## Overview

The owner stores links, sorts them into groups, and later restores a whole group. Links are what shows. The interface around them is gray and white, and a site's favicon is the only color on the page. `apps/extension/e2e/shots.spec.ts` pictures the screens in `/tmp/savetab-shots`.

## Colors

- No hue. Why: every link brings its own favicon color, and a colored interface would compete with it.
- Three neutral steps carry structure: `ground` is the page, `panel` holds one group, `held` marks what is selected or open. `hover` is only for the row under the pointer.
- A large `ink` surface means a sync state that needs the user. Why: with no hue, inversion is the strongest mark, and it stays strong only while nothing else that size uses it. Small `ink` marks a primary button, a tick, the label at the pointer during a drag, and the drop line.
- Two text strengths: `ink` for titles and actions, `weak` for counts, times, addresses, and a label the user did not write.
- `control` is the border of an input or a button, at 3:1 or more. `line` only divides.
- Dark theme: the `dark-*` values replace their light counterparts one for one, and what floats is lighter than what it covers. A favicon sits on `dark-favicon-plate`, since sites draw icons for a light tab strip and a black one would vanish. They apply under `prefers-color-scheme: dark` when `<html>` has no `data-theme`, and always under `data-theme="dark"`.

## Typography

- Family: system-ui. Why: stored titles mix Korean and Latin, and the system font renders both at matched sizes with no font download.
- Weights: 400, and 600 for names the user gave and primary actions.
- Sizes: a link title is 15px, one step over the 14px interface around it, because links are what the page is for. 16px names a group, 20px the open folder or the sync state, 12px is for meta text.

## Layout

- Spacing scale: 4, 8, 12, 16, 20, 32. Rows in a panel touch, panels sit 16 apart, and the two columns 32.
- One frame for every screen, at most 1120px wide: the header, then a 220px tree beside the content. At 640px and below the tree sits on top. Why: it fills most of a laptop screen, so long titles show whole, and on a desktop a wider row would pull a title and its address apart.
- A link row is 40px, a tree row 32px, a settings row 44px.
- First thing the eye lands on: the link titles of the open place, or the inverted sync bar when there is one.

## Elevation & Depth

Two levels. The page and its panels are flat and separate by tone. A menu, a dialog, the filter panel, and the selection bar float with a 1px `line` ring and one shadow.

## Shapes

- Radius by size: 4px for a row inside a panel and a checkbox, 8px for a control and a tree row, 12px for a panel and anything that floats.

## Motion

- Nothing in the list moves, during a drag or after it. Why: a target that shifts under the pointer is what made the drag feel wrong.
- One animation: a dropped link holds the `held` tone, then fades to rest over 400ms, so the eye finds where it landed. `prefers-reduced-motion` removes it.

## Components

Svelte components in `apps/extension/components/`. Styles in `apps/extension/styles/`: `tokens.css` holds the raw values, `base.css` the elements and the page frame, and one file per screen the rest. `Icon.svelte` holds every icon as an inline SVG path.

## Do's and Don'ts

- Do say a state in words. Sync shows one only on a device that has an account. A device without one shows the action, "Sign in".
- Do keep search conditions inside the search field, with the number in use on their button.
- Do show row actions on hover and on keyboard focus, in the place of the address.
- Do draw the favicon as the row's checkbox: the pointer on it shows the box, a selected row a tick.
- Do give every icon button an accessible name and a tooltip with the same text.
- Don't put a border or a second panel inside a panel. Rows separate by height.
- Don't use an icon for an action that opens or removes many links. "Restore all" stays a word.
