<script lang="ts">
  import { liveQuery } from 'dexie';
  import { browser } from 'wxt/browser';
  import { readSettings, SETTINGS_ID, type ItemRecord } from '@savetab/core';
  import { backupItem, takeBackup, type Backup } from '@/lib/backup';
  import { db } from '@/lib/db';
  import { t } from '@/lib/i18n';
  import {
    defaultDeviceSettings,
    deviceSettingsItem,
    getDeviceSettings,
    setDeviceSettings,
    setSettings,
    type DeviceSettings,
  } from '@/lib/settings';
  import { dateTime } from '@/lib/sync-text';
  import AccountPanel from './AccountPanel.svelte';
  import Choice from './Choice.svelte';
  import ExcludedSites from './ExcludedSites.svelte';
  import Toggle from './Toggle.svelte';

  const record = liveQuery(() => db.items.get(SETTINGS_ID));
  const s = $derived(readSettings($record as ItemRecord | undefined));

  let device = $state<DeviceSettings>(defaultDeviceSettings);
  let backup = $state<Backup | null>(null);
  $effect(() => {
    const readDevice = () => void getDeviceSettings().then((d) => (device = d));
    readDevice();
    void backupItem.getValue().then((b) => (backup = b));
    const unwatch = [deviceSettingsItem.watch(readDevice), backupItem.watch((b) => (backup = b))];
    return () => unwatch.forEach((stop) => stop());
  });

  const shortcutsUrl = import.meta.env.FIREFOX ? null : 'chrome://extensions/shortcuts';
</script>

<div class="settings">
  <AccountPanel />

  <h2>{t('options')}</h2>
  <Choice
    device
    label={t('toolbarActionLegend')}
    value={device.toolbarAction}
    options={[
      ['sendWindow', t('toolbarSendWindow')],
      ['sendWholeWindow', t('toolbarSendWholeWindow')],
      ['sendCurrent', t('toolbarSendCurrent')],
      ['popup', t('toolbarPopup')],
    ]}
    onchange={(v) => setDeviceSettings({ toolbarAction: v })}
  />
  <Choice
    label={t('afterRestoreLegend')}
    value={s.afterRestore}
    options={[
      ['remove', t('afterRestoreRemove')],
      ['keep', t('afterRestoreKeep')],
    ]}
    onchange={(v) => setSettings({ afterRestore: v })}
  />
  <Choice
    label={t('restoreGroupLegend')}
    value={s.restoreGroupTarget}
    options={[
      ['newUnlessAlone', t('restoreNewUnlessAlone')],
      ['new', t('restoreNew')],
      ['current', t('restoreCurrent')],
    ]}
    onchange={(v) => setSettings({ restoreGroupTarget: v })}
  />
  <ExcludedSites hosts={s.excludedDomains} onchange={(hosts) => setSettings({ excludedDomains: hosts })} />
  <Choice
    device
    label={t('themeLegend')}
    value={device.theme}
    options={[
      ['auto', t('themeAuto')],
      ['light', t('themeLight')],
      ['dark', t('themeDark')],
    ]}
    onchange={(v) => setDeviceSettings({ theme: v })}
  />
  <Choice
    device
    label={t('languageLegend')}
    value={device.language}
    options={[
      ['auto', t('languageAuto')],
      ['ko', t('languageKo')],
      ['en', t('languageEn')],
    ]}
    onchange={(v) => setDeviceSettings({ language: v })}
  />

  <details class="disclosure">
    <summary>{t('moreSettings')}</summary>
    <h3 class="meta">{t('storingTabs')}</h3>
    <Toggle
      label={t('pinnedAllow')}
      on={s.pinnedTabs === 'allow'}
      onchange={(on) => setSettings({ pinnedTabs: on ? 'allow' : 'skip' })}
    />
    <Toggle
      device
      label={t('extensionPagesSkip')}
      on={device.skipExtensionPages}
      onchange={(on) => setDeviceSettings({ skipExtensionPages: on })}
    />
    <Toggle
      label={t('duplicatesReject')}
      on={s.duplicates === 'reject'}
      onchange={(on) => setSettings({ duplicates: on ? 'reject' : 'allow' })}
    />
    <Toggle
      label={t('titleUpdate')}
      on={s.titleOnDuplicate === 'update'}
      onchange={(on) => setSettings({ titleOnDuplicate: on ? 'update' : 'keep' })}
    />
    <Toggle
      device
      label={t('afterStoreShow')}
      on={device.openAfterStore}
      onchange={(on) => setDeviceSettings({ openAfterStore: on })}
    />
    <h3 class="meta">{t('restoringTabs')}</h3>
    <Toggle
      label={t('restoreTabSwitch')}
      on={s.switchToRestored}
      onchange={(on) => setSettings({ switchToRestored: on })}
    />
    <Toggle label={t('discardOn')} on={s.discardOnOpen} onchange={(on) => setSettings({ discardOnOpen: on })} />
    <Choice
      label={t('groupTitleClickLegend')}
      value={s.groupTitleClick}
      options={[
        ['edit', t('groupTitleEdit')],
        ['restore', t('groupTitleRestore')],
      ]}
      onchange={(v) => setSettings({ groupTitleClick: v })}
    />
    <h3 class="meta">{t('display')}</h3>
    <Choice
      label={t('urlDisplayLegend')}
      value={s.urlDisplay}
      options={[
        ['domain', t('urlDomain')],
        ['none', t('urlNone')],
        ['abbreviated', t('urlAbbreviated')],
        ['full', t('urlFull')],
      ]}
      onchange={(v) => setSettings({ urlDisplay: v })}
    />
    <Choice
      label={t('copyFormatLegend')}
      value={s.copyFormat}
      options={[
        ['rich', t('copyRich')],
        ['urlTitle', t('copyUrlTitle')],
        ['titleUrl', t('copyTitleUrl')],
        ['url', t('copyUrl')],
        ['markdown', t('copyMarkdown')],
      ]}
      onchange={(v) => setSettings({ copyFormat: v })}
    />
    <Toggle
      device
      label={t('startupYes')}
      on={device.openAtStartup}
      onchange={(on) => setDeviceSettings({ openAtStartup: on })}
    />
    <Choice
      device
      label={t('displayActionLegend')}
      value={device.openOneTabMode}
      options={[
        ['switch', t('displaySwitch')],
        ['move', t('displayMove')],
      ]}
      onchange={(v) => setDeviceSettings({ openOneTabMode: v })}
    />
    <Toggle
      device
      label={t('contextMenuLegend')}
      on={device.contextMenu}
      onchange={(on) => setDeviceSettings({ contextMenu: on })}
    />
  </details>

  <h2>{t('backupTitle')}</h2>
  <div class="setting">
    <span role="status">{backup ? t('backupLast', { date: dateTime(backup.takenAt) }) : t('backupNone')}</span>
    <button class="link-button" onclick={takeBackup}>{t('backupNow')}</button>
  </div>
  <div class="setting">
    {#if shortcutsUrl}
      <span>{t('keyboardShortcuts')}</span>
      <button class="link-button" onclick={() => browser.tabs.create({ url: shortcutsUrl })}>{t('configureShortcuts')}</button>
    {:else}
      <span>{t('keyboardShortcuts')}<span class="setting-hint meta">{t('firefoxShortcuts')}</span></span>
    {/if}
  </div>
</div>
