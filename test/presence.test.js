'use strict';
// Away only counts while the device is reachable: a watch that lost its phone stops checking in,
// and after the presence window the PC keeps prompts and finished cards in the terminal.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startServer } = require('../relay/server');
const { createRelay } = require('../relay/core');

const CLI = path.join(__dirname, '..', 'cli', 'holdpoint.js');
const WINDOW_MS = 1500;
let srv, base, tmp, env, device;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const run = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } });
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => resolve({ code, out }));
});
function hookRun(sub, payload) {
  const p = spawn(process.execPath, [CLI, sub, '--agent', 'claude'], { env: { ...process.env, ...env } });
  let out = ''; p.stdout.on('data', (d) => (out += d));
  p.stdin.end(JSON.stringify(payload));
  return { proc: p, done: new Promise((r) => p.on('close', () => r(out))) };
}
const dev = async (method, p, body) => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + device.deviceToken },
    body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const permission = { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'npm publish' }, cwd: process.cwd() };

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hp-pr-'));
  srv = await startServer({ port: 0, host: '127.0.0.1', notify: async () => {}, presenceWindowMs: WINDOW_MS });
  base = `http://127.0.0.1:${srv.port}`;
  env = { HOLDPOINT_HOME: path.join(tmp, 'hp'), CLAUDE_SETTINGS: path.join(tmp, 'claude', 'settings.json'), CODEX_HOME: path.join(tmp, 'codex') };
  fs.mkdirSync(path.join(tmp, 'claude')); fs.mkdirSync(env.CODEX_HOME);
  device = await (await fetch(base + '/api/devices', { method: 'POST', body: '{}' })).json();
  assert.equal((await run(['pair', device.pairCode, '--relay', base, '--name', 'desk', '--agent', 'claude', '--wait-reply'])).code, 0);
});
after(async () => { await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('relay: away counts only while the device has checked in recently; ntfy keeps it', () => {
  let t = 1_000_000;
  const saves = [];
  const relay = createRelay({ now: () => t, sweepTimer: false, persist: (_s, c) => saves.push(c), presenceWindowMs: 60_000 });
  const call = async (m, p, tok, body) => (await relay.handle(new Request('http://x' + p, { method: m,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: 'Bearer ' + tok } : {}) },
    body: body ? JSON.stringify(body) : undefined }))).json();
  return (async () => {
    const d = await call('POST', '/api/devices', null, {});
    const c = await call('POST', '/api/pair', null, { code: d.pairCode });
    await call('POST', '/api/device/settings', d.deviceToken, { away: true });
    let st = await call('GET', '/api/client/state', c.clientToken);
    assert.deepEqual([st.away, st.awaySet, st.reachable], [true, true, true]);
    t += 61_000; // watch lost its phone: no check-ins
    st = await call('GET', '/api/client/state', c.clientToken);
    assert.deepEqual([st.away, st.awaySet, st.reachable], [false, true, false]);
    const before = saves.length;
    await call('GET', '/api/device/pending', d.deviceToken); // background check-in once it reconnects
    assert.equal(saves.length, before + 1, 'lastSeen saved');
    await call('GET', '/api/device/pending', d.deviceToken);
    assert.equal(saves.length, before + 1, 'saved at most once a minute');
    assert.equal((await call('GET', '/api/client/state', c.clientToken)).away, true);
    // A phone with ntfy push is reachable through the push even when its page is closed.
    t += 61_000;
    await call('POST', '/api/device/settings', d.deviceToken, { ntfyTopic: 'my-topic' });
    t += 61_000;
    assert.equal((await call('GET', '/api/client/state', c.clientToken)).away, true);
  })();
});

test('watch out of reach: permission and Stop hooks return at once and send nothing', async () => {
  await dev('POST', '/api/device/settings', { away: true });
  await sleep(WINDOW_MS + 300); // no check-ins
  let t0 = Date.now();
  assert.equal(await hookRun('hook', permission).done, '');
  assert.equal(await hookRun('hook-stop', { hook_event_name: 'Stop', last_assistant_message: 'Done.' }).done, '');
  assert.ok(Date.now() - t0 < 5000, 'hooks did not wait on the wrist');
  assert.match((await run(['status'])).out, /out of reach/);
  assert.equal((await dev('GET', '/api/device/pending')).body.pending.length, 0); // this call is also a check-in
});

test('watch in reach and away: permission prompts still route to it', async () => {
  const h = hookRun('hook', permission);
  let p;
  for (let i = 0; i < 100 && !p; i++) { p = (await dev('GET', '/api/device/pending')).body.pending[0]; if (!p) await sleep(50); }
  assert.ok(p, 'prompt reached the device');
  assert.equal(p.kind, 'permission');
  await dev('POST', `/api/device/requests/${p.id}/decision`, { decision: 'allow' });
  assert.equal(JSON.parse(await h.done).hookSpecificOutput.decision.behavior, 'allow');
});
