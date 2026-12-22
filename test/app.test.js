'use strict';
// Drives the real desktop app with a stand-in for Claude Code. Linux without a screen: xvfb-run npm run test:app
const { _electron } = require('playwright');
const { execFileSync } = require('child_process');
const assert = require('assert');
const fs = require('fs'),
  os = require('os'),
  path = require('path');

const root = path.join(__dirname, '..');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan-app-'));
const log = path.join(home, 'agent.log');
const project = path.join(home, 'user', 'engine', 'examples', 'plant-monitor');
const read = f => fs.readFileSync(path.join(project, f), 'utf8');
const sent = () =>
  fs
    .readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map(l => JSON.parse(l))
    .filter(l => l.t)
    .map(l => l.t);
const errors = [];
let app,
  page,
  passed = 0;

async function launch() {
  app = await _electron.launch({
    executablePath: process.env.BLOCKPLAN_APP, // set this to test a packaged build
    args: [
      ...(process.env.BLOCKPLAN_APP ? [] : [root]),
      '--enable-unsafe-swiftshader',
      '--user-data-dir=' + path.join(home, 'user'),
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ],
    env: { ...process.env, BLOCKPLAN_CLAUDE: path.join(__dirname, 'fake-claude.js'), FAKE_LOG: log },
  });
  page = await app.firstWindow();
  page.on('pageerror', e => errors.push(e.message));
}
const step = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log('ok   ' + name);
  } catch (e) {
    console.log('FAIL ' + name);
    await page.screenshot({ path: path.join(home, 'failure.png') }).catch(() => {});
    throw e;
  }
};
const pick = async id => {
  await page.keyboard.press('Escape');
  await page.click('[aria-label="See everything"]'); // on a small screen the block can be off the edge
  await page.click(`[data-b=${id}]`);
  await page.waitForSelector('#pn');
};
const say = async text => {
  await page.fill('#pn textarea', text);
  await page.click('#pn .ft .btn.a, #pn .ft .btn.am');
};
const status = text => page.waitForSelector(`#pn .hd >> text=${text}`, { timeout: 20000 });
const panel = () => page.innerText('#pn');
const eventually = async (check, what) => {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await page.waitForTimeout(100);
  }
  assert.fail(what);
};

(async () => {
  await launch();
  await step('opens the example', async () => {
    await page.click('text=Try the example');
    await page.waitForSelector('.c');
    assert.equal(await page.locator('.c').count(), 10);
  });
  await step('answers a question with buttons', async () => {
    await pick('alerts');
    await say('QUESTION');
    await status('Has a question');
    assert.equal(await page.innerText('#rail b'), '1');
    await page.click('.opt >> text=Green');
    await page.click('.ask .btn.a');
    await status('Replied');
    assert.match(await panel(), /You chose: Green/);
  });
  await step('says no to a risky command', async () => {
    await say('RISKY');
    await status('Needs your OK');
    assert.match(await page.innerText('.ask'), /HIGH IMPACT/);
    assert.equal(await page.locator('text=Always allow this').count(), 0);
    await page.click('.ask >> text="No"');
    await status('Replied');
    assert.match(await panel(), /Risky deny/);
  });
  await step('approves a plan, then the change, then undoes it', async () => {
    await pick('home');
    await page.check('.plan input');
    await say('PLAN');
    await status('Has a plan');
    await page.click('text=Approve plan');
    await status('Ready for you');
    assert.match(read('app/home/index.html'), /My plants/);
    await page.click('text=Approve changes');
    await eventually(
      () => /Your plants/.test(read('app/home/index.html')),
      'the approved change never arrived',
    );
    await page.click('text=Undo approval');
    await eventually(() => /My plants/.test(read('app/home/index.html')), 'the approval was not undone');
    await page.waitForSelector('text=You undid that approval');
    await page.waitForTimeout(1500); // let the preview finish reloading
  });
  await step('points at part of a page', async () => {
    await page.click('text=Point at it');
    await page.waitForSelector('#pn iframe[src*="mark=1"]');
    await page.waitForTimeout(700);
    const phone = await page.locator('#pn iframe').boundingBox(); // a real mouse click, on the heading
    await page.mouse.move(phone.x + 22, phone.y + 20);
    await page.mouse.click(phone.x + 22, phone.y + 21);
    await page.waitForSelector('.chips button', { timeout: 5000 });
    await page.keyboard.type('make this bigger');
    await page.click('#pn .ft .btn.a');
    await status('Ready for you');
    assert.match(sent().at(-1), /\[1\] app\/home\/index\.html: <h1> "My plants"/);
  });
  await step('comments on a changed line, then throws the change away', async () => {
    await page.click('[data-t=diff]');
    await page.click('.df .p');
    assert.match(await page.innerText('.chips'), /app\/home\/index\.html line/);
    await page.click('text=Throw away changes');
    await page.click('dialog >> text="Throw away"');
    await status('No agent working');
  });
  await step('points at a 3D part', async () => {
    await pick('case');
    await page.click('text=Point at it');
    await page.waitForTimeout(700);
    const box = await page.locator('#pn canvas').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.35);
    assert.match(await page.innerText('.chips'), /at x -?[\d.]+, y -?[\d.]+, z -?[\d.]+/);
  });
  await step('messages an agent mid-task, then stops one', async () => {
    await pick('home');
    await say('SLOW3');
    await status('Thinking');
    await page.fill('#pn textarea', 'again thanks');
    await page.click('text=Send now');
    await status('Ready for you');
    assert.equal(sent().at(-1), 'again thanks');
    await page.click('text=Approve changes');
    await page.waitForSelector('text=Undo approval');
    await say('SLOW');
    await status('Thinking');
    await page.click('text=Stop agent');
    await status('You stopped it');
  });
  await step('a click still lands while another agent is sending updates', async () => {
    await pick('site');
    await say('SLOW3');
    await status('Thinking');
    await pick('battery');
    await page.fill('#pn textarea', 'QUESTION');
    const box = await page.locator('#pn .ft .btn.a').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(4500);
    await page.mouse.up();
    await status('Has a question');
  });
  await step('runs a check', async () => {
    await pick('sensor');
    await page.click('text=Run check');
    await page.waitForSelector('.ck >> text=/Passed|Failed/', { timeout: 30000 });
    assert.match(await page.innerText('.ck'), /Passed/);
  });
  await step('finds text inside files and edits one', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await page.keyboard.type('one bad reading');
    await page.waitForSelector('.gh >> text=Inside files');
    await page.keyboard.press('Enter');
    await page.click('.cm-content');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home');
    await page.keyboard.type('# hello\n');
    await page.click('#ed >> text=Save');
    await eventually(() => read('firmware/sensor.py').startsWith('# hello'), 'the edit was not saved');
    await page.click('#tabs >> text=Map');
  });
  await step('adds a block', async () => {
    await page.click('text=Add block');
    await page.fill('[name=name]', 'Checkout page');
    await page.fill('[name=what]', 'Sells kits');
    await page.click('dialog >> text="Add block" >> nth=-1');
    await eventually(() => /Checkout page/.test(read('.blockplan/map.json')), 'the map was not saved');
  });
  await step('asks before running agents in someone else’s project', async () => {
    const other = path.join(home, 'their project');
    fs.mkdirSync(path.join(other, 'src'), { recursive: true });
    fs.writeFileSync(path.join(other, 'src', 'main.py'), 'print(1)\n');
    const git = (...a) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: other });
    git('init', '-q');
    git('add', '-A');
    git('commit', '-qm', 'one');
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, other);
    await page.click('.proj');
    await page.click('text=Open folder');
    await page.waitForSelector('.c');
    await pick('src');
    await say('QUESTION');
    await page.waitForSelector('text=Do you trust this project?');
    const before = sent().length;
    await page.click('text=Cancel');
    await page.waitForTimeout(300);
    assert.equal(sent().length, before);
    assert.equal(await page.inputValue('#pn textarea'), 'QUESTION');
    await page.click('#pn .ft .btn.a');
    await page.click('text=I trust it');
    await status('Has a question');
  });
  await step('no errors in the window', async () => assert.deepEqual(errors, []));
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  await app.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  console.log(`${passed} checks passed`);
})().catch(async e => {
  console.error(e);
  console.error('Screenshot, if any: ' + path.join(home, 'failure.png'));
  await app?.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exit(1);
});
