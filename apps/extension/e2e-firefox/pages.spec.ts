import { By } from 'selenium-webdriver';
import { EXT, expect, find, test, texts } from './fixtures';

test('a setting applies at once and persists across a reload', async ({ ff: { driver } }) => {
  await driver.get(`${EXT}/options.html`);
  const more = async () => (await find(driver, By.xpath(`//summary[normalize-space()='12 more settings']`))).click();
  const address = () => find(driver, By.xpath(`//label[starts-with(normalize-space(), 'Address beside a link')]/select`));
  await more();
  expect(await (await address()).getAttribute('value')).toBe('domain');

  await (await find(driver, By.xpath(`//option[normalize-space()='Full']`))).click();
  await driver.navigate().refresh();
  await more();
  await expect.poll(async () => (await address()).getAttribute('value')).toBe('full');
});

test('Firefox shows how to set the shortcuts, with no button for it', async ({ ff: { driver } }) => {
  await driver.get(`${EXT}/onetab.html#settings`);
  await expect.poll(async () => (await texts(driver, '.setting')).join()).toContain('Manage Extension Shortcuts');
  expect(await texts(driver, 'main button')).not.toContain('Set in the browser');
});

test('imports "URL | Title" text and exports it back', async ({ ff: { driver } }) => {
  await driver.get(`${EXT}/onetab.html#io`);
  const text = 'https://a.example/ | A\nhttps://b.example/\n\nhttps://c.example/ | C\n';
  await (await find(driver, By.css('textarea[aria-label="Links to import"]'))).sendKeys(text);
  await (await find(driver, By.xpath(`//button[normalize-space()='Import']`))).click();

  const status = await find(driver, By.css('[role="status"]'));
  await expect.poll(() => status.getText()).toBe('Imported 3 tabs in 2 groups.');
  const exported = await find(driver, By.css('textarea[aria-label="Exported links"]'));
  await expect.poll(() => exported.getAttribute('value')).toBe(text);
});
