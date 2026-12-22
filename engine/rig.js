'use strict';
// Runs a test: puts real data on one pin, runs each block it reaches, and carries what that block really
// gave along the wires to the next one.
const { spawn } = require('child_process'),
  fs = require('fs'),
  os = require('os'),
  path = require('path');
const { WIN, fail, killTree } = require('./util');

const LIMIT = 200; // signals in one test, so a loop in the map can't run forever
const json = v => JSON.stringify(v);
const holds = (w, d) => {
  if (!w) return true;
  const v = d?.[w.field];
  return {
    is: String(v) === w.value,
    'is not': String(v) !== w.value,
    over: +v > +w.value,
    under: +v < +w.value,
    has: String(v ?? '').includes(w.value),
  }[w.op];
};
const matches = (want, got) =>
  want && typeof want === 'object'
    ? got && typeof got === 'object' && Object.entries(want).every(([k, v]) => matches(v, got[k]))
    : want === got;

// A block's command gets one line of JSON, {"pin", "data", "have"}, and prints one line: {"a pin it gives": data}.
function command(cmd, input, cwd, scratch, ms = 15000) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, {
      cwd,
      shell: true,
      windowsHide: true,
      detached: !WIN,
      env: { ...process.env, BLOCKPLAN_TEST_DIR: scratch },
    });
    let out = '',
      err = '',
      late = false;
    p.stdout.on('data', d => (out = (out + d).slice(-4e6)));
    p.stderr.on('data', d => (err = (err + d).slice(-4000)));
    p.stdin.on('error', () => {}); // it may not read its input
    p.stdin.end(json(input) + '\n');
    const k = setTimeout(() => {
      late = true;
      killTree(p);
    }, ms);
    p.on('error', e => rej(e));
    p.on('close', c => {
      clearTimeout(k);
      if (late) return rej(new Error(`it didn't answer within ${ms / 1000} seconds`));
      if (c)
        return rej(
          new Error(err.trim().split('\n').slice(-6).join('\n') || `its command ended with code ${c}`),
        );
      const last = out.trim().split('\n').pop();
      if (!last) return res({ out: {}, err });
      try {
        res({ out: JSON.parse(last), err });
      } catch {
        rej(new Error(`its last line isn't JSON: ${last.slice(0, 200)}`));
      }
    });
  });
}
async function address(url, input) {
  let r;
  try {
    r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: json(input.data),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    throw new Error(
      e.name === 'TimeoutError' ? 'it took longer than 15 seconds' : `nothing answered at ${url}`,
    );
  }
  const t = await r.text();
  if (!r.ok) throw new Error(`it answered ${r.status}: ${t.slice(0, 300)}`);
  try {
    return t ? JSON.parse(t) : {};
  } catch {
    throw new Error(`it didn't answer with JSON: ${t.slice(0, 200)}`);
  }
}

// Commands a test could start. You allow each one once, because a map can come from someone else's project.
const reach = (map, test) => {
  const at = new Set([test.at.split('.')[0]]);
  for (let n = -1; n !== at.size;) {
    n = at.size;
    for (const l of map.links) if (at.has(l.from)) at.add(l.to);
  }
  return [...at];
};
function commands(map, test) {
  const at = reach(map, test);
  return [...new Set(map.blocks.filter(b => at.includes(b.id) && b.run?.cmd).map(b => b.run.cmd))];
}

async function runTest(map, test, cwd, tell = () => {}) {
  const B = Object.fromEntries(map.blocks.map(b => [b.id, b])),
    [b0, p0] = test.at.split('.');
  if (!B[b0]) throw fail(`This test starts at ${test.at}, which isn't on the map.`);
  // Blocks that save something use this folder during a test, so a test gives the same answer twice.
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'blockplan-test-'));
  const run = { test: test.id, name: test.name, at: Date.now(), steps: [], done: false },
    have = {},
    q = [],
    step = s => {
      run.steps.push({ n: run.steps.length + 1, ...s });
      tell(run);
    },
    emit = (id, out) => {
      for (const [pin, data] of Object.entries(out))
        for (const l of map.links.filter(l => l.from === id && l.out === pin)) q.push({ l, data });
    };
  // Runs one block. Returns why it stopped, or nothing.
  const visit = async (id, pin, data, wire) => {
    const b = B[id],
      base = { block: id, pin, wire, got: data },
      stop = why => {
        step({ ...base, why });
        run.stopped ||= { block: id, why }; // other branches carry on, so you see how far the data got
      };
    (have[id] ||= {})[pin] = data;
    const miss = (b.gets?.find(p => p.id === pin)?.needs || []).filter(k => data?.[k] === undefined);
    if (miss.length)
      return stop(
        `needs ${miss.map(m => `"${m}"`).join(' and ')}, which ${miss.length > 1 ? "aren't" : "isn't"} in the data`,
      );
    if (!b.run) return b.gives?.length ? stop('has nothing to run yet') : step({ ...base, end: true });
    const t0 = Date.now();
    let out, note;
    try {
      const input = { pin, data, have: have[id] };
      if (b.run.give) out = b.run.give;
      else if (b.run.url) out = await address(b.run.url, input);
      else ({ out, err: note } = await command(b.run.cmd, input, cwd, scratch));
      const pins = (b.gives || []).map(p => p.id);
      if (!out || typeof out !== 'object' || Array.isArray(out))
        throw new Error(
          `it should give an object with ${pins.join(', ') || 'nothing in it'}, not ${json(out)}`,
        );
      // An address may answer with plain data. With one pin to give, that data belongs to it.
      if (b.run.url && pins.length === 1 && !(pins[0] in out)) out = { [pins[0]]: out };
      const odd = pins.length && Object.keys(out).find(k => !pins.includes(k));
      if (odd) throw new Error(`it gave "${odd}", which isn't one of its pins (${pins.join(', ')})`);
    } catch (e) {
      return stop(e.message);
    }
    step({
      ...base,
      gave: out,
      ms: Date.now() - t0,
      ...(b.run.give ? { standin: true } : {}),
      ...(note?.trim() ? { note: note.trim().slice(-600) } : {}),
    });
    emit(id, out);
  };
  // A test can start on a pin the block gives (as if it had just said this) or one it gets.
  if (B[b0].gives?.some(p => p.id === p0)) {
    step({ block: b0, gave: { [p0]: test.data }, start: true });
    emit(b0, { [p0]: test.data });
  } else await visit(b0, p0, test.data);
  while (q.length) {
    if (run.steps.length >= LIMIT) {
      run.stopped = {
        block: q[0].l.to,
        why: `the test passed ${LIMIT} steps, so the map probably has a loop`,
      };
      break;
    }
    const { l, data } = q.shift();
    if (!holds(l.when, data)) step({ block: l.to, pin: l.in, wire: l, got: data, held: true });
    else await visit(l.to, l.in, data, l);
  }
  run.checks = test.expect.map(e => {
    const [b, p] = e.at.split('.'),
      seen = run.steps
        .filter(s => s.block === b && !s.held)
        .flatMap(s => [s.pin === p ? s.got : undefined, s.gave?.[p]])
        .filter(v => v !== undefined);
    return { ...e, ok: seen.some(v => matches(e.has, v)), seen: seen.at(-1) };
  });
  fs.rm(scratch, { recursive: true, force: true }, () => {});
  run.ok = !run.stopped && run.checks.every(c => c.ok);
  run.done = true;
  tell(run);
  return run;
}
module.exports = { runTest, commands, reach };
