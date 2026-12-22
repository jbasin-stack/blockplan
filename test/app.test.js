'use strict';
// Drives the real desktop app through all five stages, with a stand-in for Claude Code in its terminal.
// Linux without a screen: xvfb-run npm run test:app
const { _electron } = require('playwright');
const assert = require('assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const root = path.join(__dirname, '..'),
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan-app-')),
  project = path.join(T, 'balcony'),
  errors = [],
  shots = process.env.SHOTS,
  slow = +process.env.FAKE_SLOW || 0;
fs.mkdirSync(project);
let app,
  page,
  passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    if (shots) await page.screenshot({ path: path.join(shots, `${passed}.png`) });
    passed++;
    console.log('ok   ' + name);
  } catch (e) {
    console.log('FAIL ' + name);
    await page.screenshot({ path: path.join(T, 'failure.png') }).catch(() => {});
    throw e;
  }
};
const wait = ms => page.waitForTimeout(ms),
  has = (s, o) => page.waitForSelector(s, o),
  idle = async () => {
    await wait(300);
    await page.waitForFunction(() => document.querySelector('#lstate').textContent !== 'Working', null, {
      timeout: 90000,
    });
  },
  type = async t => {
    await page.click('#term');
    await page.keyboard.type(t, { delay: slow ? 28 : 0 });
    await page.keyboard.press('Enter');
  },
  tab = n => page.click(`#tabs .tab >> text="${n}"`),
  now = () => page.innerText('#stages .now');

(async () => {
  app = await _electron.launch({
    executablePath: process.env.BLOCKPLAN_APP, // set this to test an installed build
    args: [
      ...(process.env.BLOCKPLAN_APP ? [] : [root]),
      '--enable-unsafe-swiftshader',
      '--user-data-dir=' + path.join(T, 'user'),
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ],
    env: { ...process.env, BLOCKPLAN_CLAUDE: path.join(__dirname, 'fake-lead.js') },
    ...(process.env.VIDEO
      ? { recordVideo: { dir: process.env.VIDEO, size: { width: 1480, height: 900 } } }
      : {}),
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  await app.evaluate(({ BrowserWindow, dialog }, dir) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1480, 900);
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, project);

  await step('opens to a blank sheet and starts Claude Code in the terminal', async () => {
    await page.click('#nolead button.main');
    await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('Stand-in'));
    assert.equal(await now(), 'Problem');
    assert.equal(await page.locator('.card').count(), 0);
  });
  await step('says the problem back and waits for you', async () => {
    await type('I want a weather station that warns me before frost kills my plants');
    await idle();
    await wait(slow * 900);
    await type('Frost, on my phone. And a page with the readings.');
    await has('#sheet article button.main');
    await idle();
  });
  await step('looks at similar projects, then proposes a layout', async () => {
    await wait(slow * 1500);
    await page.click('text=That’s the problem');
    await has('#gate:not([hidden])');
    await idle();
    assert.equal(await page.locator('.card.planned').count(), 6);
    assert.equal(await now(), 'Layout');
  });
  await step('builds after you approve, with pictures on the map', async () => {
    await wait(slow * 1500);
    await page.click('text=Approve and build');
    await has('.card .pic', { state: 'attached' });
    await page.waitForFunction(() => document.querySelector('#stages .now')?.textContent === 'Test', null, {
      timeout: 90000,
    });
    await idle();
  });
  await step('opens the page in its own browser', async () => {
    await has('#web');
    await wait(1200);
    const web = () =>
      app.evaluate(async ({ webContents }) => {
        const w = webContents.getAllWebContents().find(w => w.getType() === 'webview');
        return w.executeJavaScript('[document.querySelector("b").textContent, innerWidth, typeof require]');
      });
    assert.equal((await web())[0], '7.8 °C');
    assert.equal((await web())[2], 'undefined');
    await page.click('.wid >> text=Phone');
    await wait(500);
    assert.equal((await web())[1], 390);
    if (shots) {
      const png = await app.evaluate(async ({ webContents }) =>
        (
          await webContents
            .getAllWebContents()
            .find(w => w.getType() === 'webview')
            .capturePage()
        )
          .toPNG()
          .toString('base64'),
      );
      fs.writeFileSync(path.join(shots, 'web.png'), Buffer.from(png, 'base64'));
    }
  });
  await step('a test asks once, passes real data and stops where it breaks', async () => {
    await tab('Map');
    await wait(slow * 900);
    await page.click('.tbar >> text=Run');
    await page.click('text=Allow and run');
    await has('.res.bad');
    assert.match(await page.innerText('.res'), /Stopped at Frost alert/);
    assert.equal(await page.locator('.card.stopped').count(), 1);
    assert.equal(await page.locator('.allow').count(), 0);
  });
  await step('Claude reads the log, fixes the block, and the test passes', async () => {
    await wait(slow * 1800);
    await page.click('text=Ask Claude why');
    await wait(300);
    await page.keyboard.press('Enter');
    await wait(400);
    await idle();
    await wait(slow * 900);
    await page.click('.tbar >> text=Run');
    await has('.res.ok');
    assert.equal(await page.locator('#stages .done').count(), 5);
  });
  await step('a block shows its picture, last data, files and log; files open and save', async () => {
    await wait(slow * 1200);
    await page.click('[data-id=alerts] header');
    assert.match(await page.innerText('.info'), /"change": -5\.4/);
    await page.click('.files >> text=blocks/alerts/alerts.js');
    await page.click('.cm-content');
    await page.keyboard.press('Control+End');
    await page.keyboard.type('// mine');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
    await wait(500);
    assert.match(fs.readFileSync(path.join(project, 'blocks/alerts/alerts.js'), 'utf8'), /\/\/ mine$/);
  });
  await step('dragging joins pins of one type only, and nothing else moves', async () => {
    await tab('Map');
    await wait(500);
    const mid = async s => {
        const b = await page.locator(s).boundingBox();
        return [b.x + b.width / 2, b.y + b.height / 2];
      },
      where = () => page.$$eval('.card', l => l.map(n => n.style.cssText).join()),
      pull = async (a, b) => {
        await page.mouse.move(...(await mid(`[data-pin="${a}"].out i`)));
        await page.mouse.down();
        await page.mouse.move(...(await mid(`[data-pin="${b}"]:not(.out) i`)), { steps: 6 });
        await page.mouse.up();
        await wait(700);
      },
      before = await where(),
      wires = () => page.locator('.wire').count(),
      n = await wires();
    await pull('alerts.alert', 'page.trend');
    assert.equal(await wires(), n);
    assert.match(await page.innerText('#toast'), /can't join/);
    await pull('cleanup.reading', 'page.trend');
    assert.equal((await wires()) + (await page.locator('.tag.out').count()), n + 1);
    assert.equal(await where(), before);
  });
  await step('opens the same project again, dark, terminal at the bottom', async () => {
    await page.click('#view');
    await page.click('#menu >> text=Dark');
    await page.click('#view');
    await page.click('#menu >> text=At the bottom');
    await page.reload();
    await has('.card.built');
    await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.trim().length > 20);
    await wait(800);
    assert.equal(
      await page.evaluate(() => document.documentElement.dataset.theme + document.body.dataset.dock),
      'darkbottom',
    );
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(fs.readdirSync(project).sort(), ['blocks', 'data']); // nothing of Blockplan's in your folder
  await app.close();
  console.log(`${passed} passed`);
})().catch(async e => {
  console.log(e.message.slice(0, 900), errors, T);
  await app?.close().catch(() => {});
  process.exit(1);
});
