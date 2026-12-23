import { By, Key, Origin, type WebDriver, type WebElement } from 'selenium-webdriver';
import { EXT, expect, find, test, texts } from './fixtures';

/** Put `groups` of links on the list page, top to bottom, as links dropped from another page. */
async function listWith(driver: WebDriver, groups: string[][]): Promise<void> {
  await driver.get(`${EXT}/onetab.html`);
  await find(driver, By.css('.list-page'));
  for (const [i, titles] of [...groups].reverse().entries()) {
    await driver.executeScript((titles: string[]) => {
      const data = new DataTransfer();
      data.setData('text/html', titles.map((t) => `<a href="https://${t.toLowerCase()}.example/">${t}</a>`).join(' '));
      document
        .querySelector('.list-page')!
        .dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
    }, titles);
    await expect.poll(async () => (await texts(driver, 'main .group')).length).toBe(i + 1);
  }
}

const shownGroups = (driver: WebDriver) =>
  driver.executeScript<string[]>(() =>
    [...document.querySelectorAll('main .group')].map((g) => [...g.querySelectorAll('.tab-link')].map((a) => a.textContent).join(' ')),
  );

const row = (driver: WebDriver, title: string) => find(driver, By.xpath(`//li[@aria-label='${title}']`));
const treeRow = (driver: WebDriver, name: string) => find(driver, By.xpath(`//button[contains(@class,'tree-name')][contains(.,'${name}')]`));

/** Press on `from` and move to `to`, `dy` pixels off its middle, keeping the button down. */
async function dragOver(driver: WebDriver, from: WebElement, to: WebElement, dy = 0): Promise<void> {
  await driver.actions().move({ origin: from, x: 0 }).press().move({ origin: to, y: dy, duration: 100 }).perform();
}

async function newFolder(driver: WebDriver, name: string): Promise<void> {
  await (await treeRow(driver, 'New folder')).click();
  await (await find(driver, By.css('input[aria-label="Folder name"]'))).sendKeys(name, Key.ENTER);
  await treeRow(driver, name);
  await (await treeRow(driver, 'Unsorted')).click();
}

const label = async (driver: WebDriver) => (await texts(driver, '.drag-label')).join();
const line = async (driver: WebDriver) => (await texts(driver, '.float-bar')).join();

test('links picked in two groups drop between two links, and Undo puts them back', async ({ ff: { driver } }) => {
  await listWith(driver, [['A', 'B'], ['C'], ['D', 'E']]);
  for (const t of ['A', 'C']) await (await row(driver, t)).findElement(By.css('.row-icon')).click();
  await dragOver(driver, await row(driver, 'C'), await row(driver, 'E'), -10);
  await expect.poll(() => label(driver)).toContain('2 links, from 2 groups');
  expect(await label(driver)).toContain('Move to Unsorted');
  expect(await (await row(driver, 'E')).getAttribute('data-drop')).toBe('before');
  await driver.actions().release().perform();
  await expect.poll(() => shownGroups(driver)).toEqual(['B', 'D A C E']);
  await (await find(driver, By.xpath("//button[normalize-space()='Undo']"))).click();
  await expect.poll(() => shownGroups(driver)).toEqual(['A B', 'C', 'D E']);
});

test('a link dropped on a folder or on empty space makes a group, and a group drops on a folder', async ({ ff: { driver } }) => {
  await listWith(driver, [['A', 'B', 'C'], ['D']]);
  await newFolder(driver, 'Work');
  await dragOver(driver, await row(driver, 'A'), await treeRow(driver, 'Work'));
  await expect.poll(() => label(driver)).toContain('Make a new group in the folder Work');
  await driver.actions().release().perform();
  await expect.poll(() => shownGroups(driver)).toEqual(['B C', 'D']);

  await dragOver(driver, await row(driver, 'B'), await find(driver, By.css('.list-end')));
  await expect.poll(() => label(driver)).toContain('Make a new group in Unsorted');
  await driver.actions().release().perform();
  await expect.poll(() => shownGroups(driver)).toEqual(['C', 'D', 'B']);

  await dragOver(driver, await find(driver, By.css('main .group-label')), await treeRow(driver, 'Work'));
  await driver.actions().release().perform();
  await expect.poll(() => shownGroups(driver)).toEqual(['D', 'B']);
  await expect.poll(() => line(driver)).toContain('Moved 1 group to the folder Work.');
  await (await treeRow(driver, 'Work')).click();
  await expect.poll(() => shownGroups(driver)).toEqual(['A', 'C']);
});

test('holding a link over a folder opens it, Escape cancels, and Alt copies', async ({ ff: { driver } }) => {
  await listWith(driver, [['A'], ['B']]);
  await newFolder(driver, 'Work');
  await dragOver(driver, await find(driver, By.css('main .group:nth-of-type(2) .group-label')), await treeRow(driver, 'Work'));
  await driver.actions().release().perform();
  await expect.poll(() => shownGroups(driver)).toEqual(['A']);

  await dragOver(driver, await row(driver, 'A'), await treeRow(driver, 'Work'));
  await expect.poll(() => shownGroups(driver)).toEqual(['B']);
  await driver.actions().sendKeys(Key.ESCAPE).release().perform();
  await expect.poll(() => label(driver)).toBe('');
  expect(await shownGroups(driver)).toEqual(['B']);

  await (await treeRow(driver, 'Unsorted')).click();
  await dragOver(driver, await row(driver, 'A'), await treeRow(driver, 'Work'));
  await driver.actions().keyDown(Key.ALT).perform();
  await expect.poll(() => label(driver)).toContain('Copy to a new group in the folder Work');
  await driver.actions().release().keyUp(Key.ALT).perform();
  await expect.poll(() => line(driver)).toContain('Copied 1 link');
  await (await treeRow(driver, 'Unsorted')).click();
  await expect.poll(() => shownGroups(driver)).toEqual(['A']);
});

test('a rectangle from empty space selects links, and the group menu trashes a group', async ({ ff: { driver } }) => {
  await listWith(driver, [['M1', 'M2', 'M3'], ['Z']]);
  const first = await (await row(driver, 'M1')).getRect();
  const second = await (await row(driver, 'M2')).getRect();
  await driver
    .actions()
    .move({ origin: Origin.VIEWPORT, x: Math.round(first.x - 20), y: Math.round(first.y + 4) })
    .press()
    .move({ origin: Origin.VIEWPORT, x: Math.round(first.x + 100), y: Math.round(second.y + second.height / 2), duration: 200 })
    .release()
    .perform();
  const checked = () =>
    driver.executeScript<string[]>(() =>
      [...document.querySelectorAll<HTMLInputElement>('main input[type="checkbox"]:checked')].map((i) => i.ariaLabel!),
    );
  await expect.poll(checked).toEqual(['Select M1', 'Select M2']);

  await (await find(driver, By.css('.group-head button[title="More…"]'))).click();
  await (await find(driver, By.xpath("//button[normalize-space()='Move to trash']"))).click();
  await expect.poll(() => shownGroups(driver)).toEqual(['Z']);
});
