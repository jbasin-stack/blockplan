'use strict';
// Drives the real desktop app through two pieces of work, with a stand-in for Claude Code in its terminal.
// Linux without a screen: xvfb-run npm run test:app
const { _electron } = require('playwright');
const assert = require('assert');
const { execFileSync } = require('child_process');
const fs = require('fs'),
  os = require('os'),
  path = require('path');
const root = path.join(__dirname, '..'),
  T = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan-app-')),
  project = path.join(T, 'balcony'),
  errors = [],
  shots = process.env.SHOTS,
  slow = +(process.env.FAKE_SLOW ||= '0.2'); // any faster, and the agents are done before the map can show them
fs.mkdirSync(project);
let app,
  page,
  passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    if (shots && !page.isClosed()) await page.screenshot({ path: path.join(shots, `${passed}.png`) });
    passed++;
    console.log('ok   ' + name);
  } catch (e) {
    console.log('FAIL ' + name);
    await page.screenshot({ path: path.join(T, 'failure.png') }).catch(() => {});
    console.log((await buffer().catch(() => '')).slice(-1500));
    console.log((await page.innerText('body').catch(() => '')).slice(0, 1500));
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
    await page.click('#terms');
    await page.keyboard.type(t, { delay: slow ? 28 : 0 });
    await page.keyboard.press('Enter');
    // A session that was just opened again can take a moment before it starts on this.
    await page
      .waitForFunction(() => document.querySelector('#lstate').textContent === 'Working', null, {
        timeout: 5000,
      })
      .catch(() => {});
  },
  tab = n => page.click(`#tabs .tab >> text="${n}"`),
  buffer = () => page.evaluate(() => document.querySelector('.term:not([hidden]) .xterm-rows').textContent);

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
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(20000);
  page.on('pageerror', e => errors.push(e.message));
  await app.evaluate(({ BrowserWindow, dialog }, dir) => {
    BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1480, height: 900 });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, project);

  await step('opens to a blank sheet and starts Claude Code in the terminal', async () => {
    await page.click('#nolead button.main');
    await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('Stand-in'));
    assert.equal(await page.locator('.card').count(), 0);
  });
  await step('says the work back and waits for you', async () => {
    await type('I want a weather station that warns me before frost kills my plants');
    await idle();
    await wait(slow * 900);
    await type('Frost, on my phone. And a page with the readings.');
    await has('#sheet article button.main');
    await idle();
  });
  await step('looks at similar projects, then proposes a layout', async () => {
    await wait(slow * 1500);
    await page.click('text=Yes, that’s it');
    await has('#gate:not([hidden])');
    await idle();
    await page.waitForFunction(() => document.querySelectorAll('.card.planned').length === 6);
    assert.equal(await page.innerText('#needs'), 'Needs you 1');
    await page.click('#needs');
    assert.match(await page.innerText('#menu'), /Approve the layout\s+Weather station/);
    await page.keyboard.press('Enter');
  });
  await step('builds each block with its own agent, side by side', async () => {
    await wait(slow * 1500);
    await page.click('#gate button.main');
    await has('.card.busy');
    if (shots) {
      await wait(slow * 900);
      await page.screenshot({ path: path.join(shots, 'working.png') });
    }
    await has('#who >> text=Dashboard', { timeout: 90000 });
    await wait(300);
    await idle();
    await has('#web');
    await tab('Map');
    await has('.tbar');
    assert.equal(await page.locator('.card.built').count(), 6);
    assert.ok((await page.locator('.st').count()) >= 4);
    await tab('Browser');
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
  });
  await step('talks to one block’s own agent', async () => {
    await wait(slow * 900);
    await page.hover('[data-id=page] header');
    await page.click('[data-id=page] .talk');
    await wait(500);
    assert.match(await page.innerText('.st.on'), /Dashboard/);
    await type('make the temperature bigger');
    await idle();
    await page.waitForFunction(() =>
      document.querySelector('.term:not([hidden]) .xterm-rows').textContent.includes('much larger now'),
    );
    assert.match(fs.readFileSync(path.join(project, 'blocks/page/index.html'), 'utf8'), /190px/);
    await wait(slow * 900);
    await page.click('#who >> text=Lead');
  });
  await step('closes that work, then adds a block to the same map', async () => {
    await page.selectOption('.tbar select', 'a-broken-reading');
    await page.click('.tbar >> text=Run');
    await has('.res.ok');
    await page.selectOption('.tbar select', 'a-cold-evening');
    await page.click('.tbar >> text=Run');
    await wait(1500);
    await has('.res.ok');
    await type('That works, thanks');
    await idle();
    assert.equal(await page.locator('#now:not([hidden])').count(), 0);
    await wait(slow * 900);
    await type('I also want to know how much it rained');
    await has('#sheet.over article button.main');
    await idle();
    if (shots) await page.screenshot({ path: path.join(shots, 'again.png') });
    await wait(slow * 1500);
    await page.click('text=Yes, that’s it');
    await has('#gate:not([hidden])');
    await idle();
    assert.equal(await page.locator('.card.planned').count(), 1);
    if (shots) await page.screenshot({ path: path.join(shots, 'change.png') });
    await wait(slow * 1500);
    await page.click('#gate button.main');
    await has('[data-id=rain].built', { timeout: 60000 });
    await idle();
    await wait(slow * 900);
    await page.selectOption('.tbar select', 'a-wet-night');
    await page.click('.tbar >> text=Run');
    await page.click('text=Allow and run');
    await has('.res.ok');
  });
  await step('focus shows what this work changes, and nothing moves', async () => {
    const at = () => page.$$eval('.card', l => l.map(n => n.style.cssText).join());
    const was = await at();
    assert.equal(await page.locator('.card.dim').count(), 0); // small maps start with everything
    await page.click('#focus');
    await has('.card.dim');
    assert.equal(await page.locator('[data-id=rain].dim, [data-id=page].dim').count(), 0);
    assert.equal(await at(), was);
    if (shots) await page.screenshot({ path: path.join(shots, 'focus.png') });
    await page.click('#focus');
    await page.waitForFunction(() => !document.querySelector('.card.dim'));
  });
  await step('a request outside the plan becomes your choice, not work', async () => {
    await type('also send a text to my neighbor');
    await has('#sheet >> text=This would add');
    await idle();
    if (shots) await page.screenshot({ path: path.join(shots, 'bigger.png') });
    await wait(slow * 1500);
    await page.click('#sheet >> text=Save it for later');
    await wait(600);
    await idle();
    await type('actually lets make language flashcards');
    await has('#sheet >> text=This is a different goal');
    await idle();
    if (shots) await page.screenshot({ path: path.join(shots, 'different.png') });
    await wait(slow * 1500);
    await page.click('#sheet >> text=Never mind');
    await wait(600);
    await idle();
    assert.equal(await page.locator('.card').count(), 7);
  });
  await step('the list of changes keeps what was agreed', async () => {
    await wait(slow * 900);
    await tab('Changes');
    const t = await page.innerText('.changes');
    assert.match(t, /Add a rain gauge/);
    assert.match(t, /Weather station/);
    assert.match(t, /Saved for later\s+Tell the neighbor/);
    await wait(slow * 900);
    await tab('Map');
    await wait(400);
  });
  await step('a block shows its picture, last data, files and log; files open and save', async () => {
    await wait(slow * 1200);
    await page.selectOption('.tbar select', 'a-cold-evening');
    await page.click('.tbar >> text=Run');
    await wait(1200);
    await has('.res.ok');
    await page.click('[data-id=alerts] header');
    await wait(300);
    if (shots) await page.screenshot({ path: path.join(shots, 'block.png') });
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
      wires = async () => (await page.locator('.wire').count()) + (await page.locator('.tag.out').count()),
      n = await wires();
    await pull('alerts.alert', 'page.trend');
    assert.equal(await wires(), n);
    assert.match(await page.innerText('#toast'), /can't join/);
    await pull('cleanup.reading', 'page.trend');
    assert.equal(await wires(), n + 1);
    assert.equal(await where(), before);
  });
  await step('work that was cut off can be continued', async () => {
    await type('hit the limit');
    await has('#gate >> text=Claude reached your usage limit');
    if (shots) await page.screenshot({ path: path.join(shots, 'cut.png') });
    await page.click('#gate >> text=Continue');
    await page.waitForFunction(() =>
      document.querySelector('.term:not([hidden]) .xterm-rows').textContent.includes('Carrying on'),
    );
    await idle();
    assert.equal(await page.locator('#gate:not([hidden])').count(), 0);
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
  await step('closing the window ends everything it started', async () => {
    // Every process of this run has the test folder somewhere in its command line.
    const left = () => {
      const o =
        process.platform === 'win32'
          ? execFileSync('powershell', [
              '-NoProfile',
              '-Command',
              'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.Name) $($_.CommandLine)" }',
            ])
          : execFileSync('ps', ['-axww', '-o', 'pid=,args=']);
      return String(o)
        .split('\n')
        .filter(l => l.includes(path.basename(T)));
    };
    assert.ok(left().length > 1);
    const closed = new Promise(r => app.process().once('exit', r));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {});
    await Promise.race([closed, new Promise((_, no) => setTimeout(no, 15000, new Error('did not close')))]);
    let l;
    for (let i = 0; i < 20 && (l = left()).length; i++) await new Promise(r => setTimeout(r, 500));
    assert.deepEqual(l, []);
  });
  console.log(`${passed} passed`);
  process.exit(0);
})().catch(async e => {
  console.log(e.message.slice(0, 900), errors, T);
  await app?.close().catch(() => {});
  process.exit(1);
});
