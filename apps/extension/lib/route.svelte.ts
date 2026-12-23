import type { Id } from '@savetab/core';

/** The screens beside the tree that are not a place in the list. */
export const VIEWS = ['settings', 'trash', 'io'] as const;
export type View = (typeof VIEWS)[number];

const isView = (s: string): s is View => (VIEWS as readonly string[]).includes(s);

/**
 * What the page shows, kept in the URL hash: a view's name, or the id of the open folder or group.
 * No hash is "Unsorted", the groups at the root.
 */
class Route {
  hash = $state(location.hash.slice(1));

  constructor() {
    addEventListener('hashchange', () => (this.hash = location.hash.slice(1)));
  }

  get view(): View | null {
    return isView(this.hash) ? this.hash : null;
  }

  /** The id in the hash. It may name an item another page has trashed since. */
  get place(): Id | null {
    return this.view === null && this.hash ? this.hash : null;
  }

  go(to: View | Id | null): void {
    this.hash = to ?? '';
    history.pushState(null, '', to ? `#${to}` : location.pathname);
    scrollTo(0, 0);
  }
}

export const route = new Route();
addEventListener('popstate', () => (route.hash = location.hash.slice(1)));

/**
 * `asked` is set by the header's "Sign in", which the settings screen answers by opening the login
 * window. `underway` lasts from there until the device has joined or the user cancels.
 */
export const signIn = $state({ asked: false, underway: false });
