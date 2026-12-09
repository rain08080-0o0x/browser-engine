import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [target, executable] = process.argv.slice(2);
const editorMode = target === '--editor';
if ((!editorMode && target !== '--player') || !executable) {
  throw new Error('Usage: node scripts/smoke-island.mjs --editor <chromium-CDP-port> | --player <exe>');
}
const port = editorMode ? Number(executable) : 9338;
const child = editorMode ? undefined : spawn(resolve(executable), [
  `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--enable-logging=stderr',
  '--browser-engine-diagnostics', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
], { stdio: 'inherit' });

let socket;
try {
  let page;
  for (let attempt = 0; attempt < 100 && !page; attempt++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      page = (await response.json()).find(item => item.type === 'page' &&
        (editorMode ? /^https?:/.test(item.url) : item.url.startsWith('game://')));
    } catch {}
    if (!page) await delay(150);
  }
  assert(page, 'No browser page was available for verification.');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  let sequence = 0;
  const pending = new Map();
  const external = new Set();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === 'Network.requestWillBeSent' && /^https?:/.test(message.params.request.url)) {
      external.add(message.params.request.url);
    }
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  function cdp(method, params = {}) {
    const id = ++sequence;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => { pending.delete(id); fail(new Error(`CDP timed out: ${method}`)); }, 8000);
      pending.set(id, message => {
        clearTimeout(timer);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function browser(expression) {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true });
    assert(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  const status = () => browser("document.querySelector('#status')?.textContent");
  const hud = () => browser("document.querySelector('#game-ui')?.textContent ?? ''");
  async function until(predicate, description, ms = 8000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (await predicate()) return;
      await delay(75);
    }
    throw new Error(`${description}: ${await status()} / ${await hud()}`);
  }
  async function click(selector) {
    await until(() => browser(`Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`), selector);
    const { x, y } = await browser(`(() => { const element = document.querySelector(${JSON.stringify(selector)}); element.scrollIntoView({block:'nearest'}); const r = element.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, x, y });
    }
  }
  async function key(code, work) {
    const character = code.slice(-1).toLowerCase();
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', code, key: character });
    try { await work(); }
    finally { await cdp('Input.dispatchKeyEvent', { type: 'keyUp', code, key: character }); }
  }
  await cdp('Network.enable');
  if (!editorMode) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 560, height: 420, deviceScaleFactor: 1, mobile: false });
  }
  console.log(editorMode ? 'Editor connected' : 'Extracted Windows player connected');
  if (editorMode) {
    await click('#sample');
    await until(async () => (await status()) === '島のビーコン', 'Sample opened');
    await click('#play');
  }
  await until(async () => (await hud()).includes('ゲーム開始'), 'Title screen');
  await browser(`(() => {
    window.__audioStarted = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const result = play.call(this);
      void result.then(() => window.__audioStarted++, () => {});
      return result;
    };
  })()`);
  console.log('Title visible');
  await click('#game-ui button');
  await until(async () => (await hud()).includes('結晶 0 / 3'), 'Level started', 20_000);
  console.log('Level visible');
  await until(() => browser("document.querySelector('#script-log')?.textContent.includes('探索開始')"), 'Game script ran');
  const position = () => browser(`(() => {
    let coordinates;
    document.querySelector('#viewport').dispatchEvent(new CustomEvent('browser-engine:position', {
      detail: value => { coordinates = value; }
    }));
    return coordinates ?? null;
  })()`);
  await until(async () => Boolean(await position()), 'Player diagnostics enabled');
  await key('KeyW', () => until(async () => (await position())?.[2] >= -0.75, 'Wall reached', 20_000));
  await key('KeyW', () => delay(300));
  assert((await position())[2] < -0.54, 'The player crossed the wall.');
  assert.match(await hud(), /結晶 1 \/ 3/);
  await key('KeyD', () => until(async () => (await position())?.[0] >= 2.7, 'Move right', 20_000));
  await key('KeyW', () => until(async () => (await hud()).includes('結晶 3 / 3'), 'Other two crystals', 30_000));
  await key('KeyA', () => until(async () => (await position())?.[0] <= 0.15, 'Align with gate', 20_000));
  await key('KeyW', () => until(async () => (await hud()).includes('クリア！'), 'Gate clear', 30_000));
  assert((await browser('window.__audioStarted')) > 0, 'No collection audio playback was started.');
  await click('#game-ui button');
  await until(async () => (await hud()).includes('結晶 0 / 3'), 'Restart reset the score');
  if (editorMode) {
    await click('#play');
    await until(() => browser("document.querySelector('#game-ui').hidden"), 'Returned to editing');
  } else {
    assert.equal(external.size, 0, `Player contacted external URLs: ${[...external].join(', ')}`);
  }
  console.log('Island Beacon: title, script, three pickups, audio playback, gate clear, restart verified.');
} finally {
  socket?.close();
  child?.kill();
}
