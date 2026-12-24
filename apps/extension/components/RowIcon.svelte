<script lang="ts">
  import { browser } from 'wxt/browser';
  import type { Id, Tab } from '@savetab/core';
  import { t } from '@/lib/i18n';
  import { anchorAt, clickSelect, type RowKind } from '@/lib/row-select';
  import { openSelectMenu, pick, selection } from '@/lib/ui.svelte';
  import Icon, { type IconName } from './Icon.svelte';

  let {
    id,
    kind,
    name,
    tab,
    icon: standIn = 'globe',
  }: {
    id: Id;
    kind: RowKind;
    name: string;
    /** The link whose favicon the row shows. */
    tab?: Tab;
    /** Shown while there is no favicon. */
    icon?: IconName;
  } = $props();

  /**
   * A link that never was an open tab, such as an import, has no favicon, and Chrome's favicon
   * cache knows only pages it has shown. Such a link asks its site for `/favicon.ico`.
   */
  function iconUrl(t: Tab): string {
    if (!t.favIconUrl) return siteIcon(t.url);
    if (import.meta.env.FIREFOX) return t.favIconUrl;
    return browser.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(t.url)}&size=16` as '/');
  }

  function siteIcon(url: string): string {
    try {
      const u = new URL(url);
      return u.protocol === 'https:' || u.protocol === 'http:' ? `${u.origin}/favicon.ico` : '';
    } catch {
      return '';
    }
  }

  let iconFailed = $state(false);
  let iconLoaded = $state(false);
  const icon = $derived(iconFailed || !tab ? '' : iconUrl(tab));
</script>

<!-- The favicon is the row's checkbox: the pointer on it shows the box, a picked row a tick. -->
<label class="row-icon" oncontextmenu={(e) => openSelectMenu(e, id)}>
  {#if icon}
    <img
      class:loading={!iconLoaded}
      src={icon}
      alt=""
      draggable="false"
      loading="lazy"
      onload={() => (iconLoaded = true)}
      onerror={() => (iconFailed = true)}
    />
  {/if}
  {#if !icon || !iconLoaded}<Icon name={standIn} />{/if}
  <input
    type="checkbox"
    aria-label={t('selectItem', { name })}
    checked={selection.has(id)}
    onclick={(e) => (e.shiftKey ? clickSelect(e, kind, id) : anchorAt(id))}
    onchange={(e) => pick(kind, id, e.currentTarget.checked)}
  />
</label>
