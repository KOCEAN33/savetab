import { browser } from 'wxt/browser';
import en from '@/locales/en.json';
import ko from '@/locales/ko.json';
import { deviceSettingsItem, getDeviceSettings, type DeviceSettings } from './settings';

export type Lang = 'en' | 'ko';
type Key = keyof typeof en;
/** A count string: the key without its `_one` / `_other` suffix. */
type CountKey = { [K in Key]: K extends `${infer B}_other` ? B : never }[Key];

const MESSAGES: Record<Lang, Partial<Record<Key, string>>> = { en, ko };

let lang: Lang = 'en';

export function resolveLanguage(setting: DeviceSettings['language'], uiLanguage: string): Lang {
  if (setting !== 'auto') return setting;
  return uiLanguage.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function setLanguage(next: Lang): void {
  lang = next;
}

/** Read the device language. The browser does not let an extension switch `i18n.getMessage` at runtime, so page text goes through `t`. */
export async function loadLanguage(): Promise<Lang> {
  lang = resolveLanguage((await getDeviceSettings()).language, browser.i18n.getUILanguage());
  return lang;
}

const CACHE_KEY = 'lang';

/** True when this page can show text in the device language before extension storage answers. */
export function pageLanguageCached(): boolean {
  return localStorage.getItem(CACHE_KEY) !== null;
}

/**
 * Load the language for an extension page, and reload the page when the device language changes.
 * The last language is kept in localStorage and applied at once, so the page can render before storage answers.
 */
export async function loadPageLanguage(): Promise<void> {
  const cached = localStorage.getItem(CACHE_KEY);
  if (cached === 'en' || cached === 'ko') document.documentElement.lang = lang = cached;
  const next = await loadLanguage();
  document.documentElement.lang = next;
  localStorage.setItem(CACHE_KEY, next);
  if (cached !== null && cached !== next) location.reload();
  deviceSettingsItem.watch((next, prev) => {
    if (next?.language !== prev?.language) location.reload();
  });
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  const text = MESSAGES[lang][key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

/** A count string, with `{n}` set to `n` and the plural form picked for the current language. */
export function tn(key: CountKey, n: number, vars: Record<string, string | number> = {}): string {
  const form = new Intl.PluralRules(lang).select(n);
  const full = `${key}_${form}`;
  return t((full in en ? full : `${key}_other`) as Key, { n, ...vars });
}

/** Day and time in the page language: "today 14:05", "yesterday 09:30", then the date alone, with its year once that has passed. */
export function dayTime(ms: number, now = Date.now()): string {
  const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(ms)) / 86_400_000);
  const at = new Date(ms);
  if (days === 0 || days === 1) {
    const day = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(-days, 'day');
    return `${day} ${at.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
  }
  const year = at.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric';
  return at.toLocaleDateString(lang, { year, month: 'short', day: 'numeric' });
}

/** Month and day in the page language, such as "Nov 12". */
export function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString(lang, { month: 'short', day: 'numeric' });
}
