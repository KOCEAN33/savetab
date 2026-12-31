import { storage } from 'wxt/utils/storage';
import { readSettings, SETTINGS_ID, updateSettings, type Settings, type SettingsFields } from '@savetab/core';
import { db, transact } from './db';

/** Settings that describe this browser rather than the list. They never sync. */
export interface DeviceSettings {
  toolbarAction: 'sendWindow' | 'sendWholeWindow' | 'sendCurrent' | 'popup';
  openAtStartup: boolean;
  contextMenu: boolean;
  openAfterStore: boolean;
  /** Extensions differ by browser. "Send only this tab" ignores it, as it does the excluded hosts. */
  skipExtensionPages: boolean;
  openOneTabMode: 'switch' | 'move';
  theme: 'auto' | 'light' | 'dark';
  /** 'auto' follows the browser UI language. */
  language: 'auto' | 'en' | 'ko';
}

export const defaultDeviceSettings: DeviceSettings = {
  toolbarAction: 'sendWindow',
  openAtStartup: false,
  contextMenu: true,
  openAfterStore: true,
  skipExtensionPages: false,
  openOneTabMode: 'switch',
  theme: 'auto',
  language: 'auto',
};

export const deviceSettingsItem = storage.defineItem<Partial<DeviceSettings>>('local:deviceSettings', {
  fallback: {},
});

export async function getDeviceSettings(): Promise<DeviceSettings> {
  return { ...defaultDeviceSettings, ...(await deviceSettingsItem.getValue()) };
}

export async function setDeviceSettings(patch: Partial<DeviceSettings>): Promise<void> {
  await deviceSettingsItem.setValue({ ...(await deviceSettingsItem.getValue()), ...patch });
}

export async function getSettings(): Promise<Settings> {
  return readSettings(await db.items.get(SETTINGS_ID));
}

export function setSettings(patch: Partial<Omit<SettingsFields, 'kind'>>): Promise<void> {
  return transact((tx) => updateSettings(tx, patch));
}
