import { drag, expect, linkRow, listWith, newFolder, test, treeRow } from './fixtures';

/** Pictures of every screen to look at, in /tmp/savetab-shots. The widths and themes are the ones DESIGN.md covers. */
const LINKS = [
  [
    ['https://news.ycombinator.com/item?id=41234567', 'Show HN: A tiny Postgres-backed sync server'],
    ['https://developer.chrome.com/docs/extensions/reference/api/tabs', 'chrome.tabs | API | Chrome for Developers'],
    ['https://wxt.dev/guide/essentials/entrypoints.html', 'Entrypoints | WXT'],
    ['https://namu.wiki/w/firefox', '파이어폭스 - 나무위키'],
  ],
  [
    ['https://www.youtube.com/watch?v=abc', '2026 홈랩 쿠버네티스 구성기 - YouTube'],
    ['https://blog.example.kr/posts/postgres', '저소음 적축과 갈축 비교, 사무실에서 한 달씩 써 본 뒤 남긴 아주 긴 제목의 후기와 사진 모음'],
    ['https://www.rfc-editor.org/rfc/rfc9562', 'RFC 9562: Universally Unique IDentifiers (UUIDs)'],
  ],
  [
    ['https://map.naver.com/', '네이버 지도'],
    ['https://www.coupang.com/vp/products/1', '쿠팡! | 로지텍 MX Keys'],
  ],
] as const;

for (const lang of ['en', 'ko'] as const)
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    test(`shots ${lang} ${width}`, async ({ context, worker, extensionId }) => {
      // The theme "Automatic" follows the browser, so one pass through the screens shows both.
      const shot = async (name: string) => {
        for (const theme of ['light', 'dark'] as const) {
          await list.emulateMedia({ colorScheme: theme });
          await list.screenshot({ path: `/tmp/savetab-shots/list-${name}-${lang}-${theme}-${width}.png` });
        }
      };
      // A new size, scroll position, or screen shows from the second frame on.
      const drawn = () => list.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
      const setDevice = (language: string) =>
        worker.evaluate((s) => chrome.storage.local.set({ deviceSettings: s }), { language });
      await setDevice('en');
      const list = await listWith(context, extensionId, []);
      for (const [i, links] of LINKS.toReversed().entries()) {
        await list.locator('.list-page').evaluate((el, links) => {
          const data = new DataTransfer();
          data.setData('text/html', links.map(([url, title]) => `<a href="${url}">${title}</a>`).join(' '));
          el.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
        }, links);
        await expect(list.locator('main .group')).toHaveCount(i + 1);
      }
      await newFolder(list, 'Homelab');
      await treeRow(list, 'Unsorted').locator('.tree-name').click();
      await drag(list, list.locator('.group-head').nth(1), treeRow(list, 'Homelab'));
      await expect(list.locator('main .group')).toHaveCount(2);
      // The page reloads itself when the language changes, which would cut off a write under way.
      await setDevice(lang);
      await expect(list.locator('html')).toHaveAttribute('lang', lang);
      await expect(list.locator('main .group')).toHaveCount(2);
      await list.setViewportSize({ width, height });
      await list.mouse.move(0, 0);
      // A picture taken in the frame of the resize repeats the page.
      await drawn();
      await shot('root');
      const row = linkRow(list, 'chrome.tabs');
      await row.hover();
      await shot('hover');
      await row.locator('.row-icon').click();
      await linkRow(list, '쿠팡').locator('.row-icon').click();
      await shot('selected');
      await list.keyboard.press('Escape');

      const a = (await row.boundingBox())!;
      await list.mouse.move(a.x + 60, a.y + 20);
      await list.mouse.down();
      const b = (await linkRow(list, '파이어폭스').boundingBox())!;
      await list.mouse.move(b.x + 80, b.y + 30, { steps: 3 });
      await shot('drag-row');
      const end = (await list.locator('.list-end').boundingBox())!;
      await list.mouse.move(end.x + 80, Math.min(end.y + 60, height - 70), { steps: 3 });
      await shot('drag-end');
      await list.mouse.up();
      await list.locator('.float-bar').waitFor();
      await shot('dropped');

      await list.evaluate(() => scrollTo(0, 0));
      const more = list.locator('.group-head .icon-button').last();
      // Clear of the result line, or the click scrolls the page and that closes the menu.
      await more.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await drawn();
      await more.click();
      await list.getByRole('menu').waitFor();
      await shot('menu');
      await list.keyboard.press('Escape');
      await list.evaluate(() => scrollTo(0, 0));
      await list.locator('.search-input').fill('chrome');
      await list.locator('.search-conditions').click();
      await shot('search');
      await list.keyboard.press('Escape');
      await list.locator('.search-input').fill('');
      for (const title of ['네이버 지도', '쿠팡', 'Entrypoints']) {
        await linkRow(list, title).hover();
        await linkRow(list, title).locator('.tab-delete').click();
        await expect(linkRow(list, title)).toHaveCount(0);
      }
      await treeRow(list, 'Homelab').locator('.tree-name').click();
      await list.mouse.move(0, 0);
      await shot('folder');
      for (const screen of ['io', 'trash', 'settings']) {
        await list.goto(`chrome-extension://${extensionId}/onetab.html#${screen}`);
        await drawn();
        await shot(screen);
        if (screen !== 'trash') continue;
        await list.locator('.trash .row-icon').first().click();
        await list.locator('.trash .row-icon').nth(1).click();
        await list.locator('.trash .tab').last().hover();
        await shot('trash-selected');
      }
      await list.goto(`chrome-extension://${extensionId}/send.html`);
      await list.locator('.popup-send').waitFor();
      await shot('send');
    });
  }
