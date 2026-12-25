// Gate 6b: Real Headless Edge CDP Dual-Viewport, Button Liveness & Dual-Tab P2P E2E (Teen Patti)
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, join } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAllowedPreviewFile } from './preview.mjs';

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
];
const BROWSER = EDGE_PATHS.find(p => existsSync(p));
if (!BROWSER) throw new Error('No Chromium/Edge binary found for E2E.');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml'
};

function startStaticServer(rootDir) {
  const server = createServer(async (req, res) => {
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = p === '/' ? 'index.html' : p.slice(1);
    if (isAllowedPreviewFile(file)) {
      try {
        const data = await readFile(join(rootDir, file));
        res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data);
        return;
      } catch { /* fallthrough */ }
    }
    res.writeHead(404).end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('Eval error: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const rootDir = resolve('.');
const { server, url } = await startStaticServer(rootDir);
const userData = mkdtempSync(join(tmpdir(), 'tpt-edge-'));
const debugPort = 9550 + Math.floor(Math.random() * 350);
const proc = spawn(BROWSER, [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${userData}`,
  'about:blank'
], { stdio: 'ignore' });

const openClients = [];

async function getJSON(u) {
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(u); if (r.ok) return r.json(); } catch { /* retry */ }
    await wait(150);
  }
  throw new Error('CDP endpoint timeout: ' + u);
}

async function openTab(targetUrl) {
  const res = await fetch(`http://127.0.0.1:${debugPort}/json/new?${encodeURIComponent(targetUrl)}`, { method: 'PUT' });
  const info = await res.json();
  const c = new CDPClient(info.webSocketDebuggerUrl);
  await c.ready;
  await c.send('Runtime.enable');
  await c.send('Page.enable');
  openClients.push(c);
  return { client: c, id: info.id };
}

try {
  await getJSON(`http://127.0.0.1:${debugPort}/json/version`);
  const errors = [];
  const watchErrors = (client, label) => {
    client.ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errors.push(`[${label}] exception: ${m.params?.exceptionDetails?.text}`);
      if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') errors.push(`[${label}] console.error: ${JSON.stringify(m.params.args)}`);
    });
  };

  // ---- 1. Desktop 1280x800 dual-pane ----
  const desk = await openTab(url + '?lang=zh-TW');
  watchErrors(desk.client, 'desktop');
  await desk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(700);

  const dInfo = await desk.client.eval(`({
    lang: document.documentElement.lang,
    version: document.getElementById('version')?.textContent,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
    mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
    opponents: document.querySelectorAll('#seatsLayer .seat-node').length,
    heroSvg: document.querySelectorAll('#heroCards svg.pcard-svg').length,
    seeBtnVisible: !document.getElementById('seeCardsBtn').hidden,
    heroSeen: window.TeenPattiApp.getState().heroSeen,
    undoText: document.getElementById('undoBtn')?.textContent,
    fwdText: document.getElementById('redoBtn')?.textContent,
    moreAppsHref: document.getElementById('moreAppsLink')?.href,
    fbHref: document.getElementById('feedbackLink')?.href
  })`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, 'Desktop horizontal overflow!');
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.opponents, 3, 'Default 4-player table shows 3 opponents');
  assert.equal(dInfo.heroSvg, 3, 'Deals 3 cards');
  assert.equal(dInfo.heroSeen, false, 'Starts BLIND');
  assert.equal(dInfo.seeBtnVisible, true, 'See Cards button must be visible when Blind');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.fbHref, /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=teen-patti/);

  // Click See Cards -> flips Blind -> Seen!
  await desk.client.eval(`document.getElementById('seeCardsBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.TeenPattiApp.getState().heroSeen`), true);
  assert.equal(await desk.client.eval(`document.getElementById('seeCardsBtn').hidden`), true);

  // Check 4x13 tracker matrix + 22,100 odds table
  await desk.client.eval(`document.getElementById('sideTabTracker').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#trackerMatrix .tm-cell').length`), 52);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#trackerMatrix .tm-cell.seen-hero').length`), 3);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#oddsTable tr').length`), 6);

  // Toggle ◎ Eval -> auto-switches to Eval tab and shows Blind EV when blind, percentile when seen
  await desk.client.eval(`window.TeenPattiApp.loadPuzzle('p1-blind-pot-odds')`);
  await wait(150);
  await desk.client.eval(`document.getElementById('evalToggleBtn').click()`);
  await wait(200);
  const evBlind = await desk.client.eval(`({ tab: document.getElementById('paneSide').dataset.sideTab, text: document.getElementById('evalBody').textContent })`);
  assert.equal(evBlind.tab, 'eval');
  assert.match(evBlind.text, /EV/);

  // Load puzzle p5 (2-3-5 beats Trail) -> call Show -> verify killer 2-3-5 overlay & Undo/Forward
  await desk.client.eval(`window.TeenPattiApp.loadPuzzle('p5-235-kills-trail')`);
  await wait(150);
  await desk.client.eval(`document.getElementById('showBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`!document.getElementById('handResult').hidden`), true);
  assert.match(await desk.client.eval(`document.getElementById('resultSub').textContent`), /2-3-5/);
  await desk.client.eval(`document.getElementById('resultReplayBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`!document.getElementById('showResultBtn').hidden`), true);
  await desk.client.eval(`document.getElementById('undoBtn').click()`);
  await wait(150);
  assert.ok((await desk.client.eval(`window.TeenPattiApp.getState().redoCount`)) >= 1);
  await desk.client.eval(`document.getElementById('redoBtn').click()`);
  await wait(150);

  // Record export/import TEENPATTI-RECORD v1
  await desk.client.eval(`document.getElementById('ioBtn').click()`);
  await wait(150);
  const rec = await desk.client.eval(`document.getElementById('ioTextarea').value`);
  assert.match(rec, /^TEENPATTI-RECORD v1/);
  await desk.client.eval(`document.getElementById('ioImportBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`document.getElementById('ioDialog').open`), false);

  // Share QR <svg> visible check
  await desk.client.eval(`document.getElementById('shareBtn').click()`);
  await wait(200);
  const qr = await desk.client.eval(`(() => { const s = document.querySelector('#shareQrBox svg'); if (!s) return { ok: false }; const r = s.getBoundingClientRect(); return { ok: r.width >= 100 && r.height >= 100 && !!s.querySelector('path'), w: r.width, h: r.height }; })()`);
  assert.equal(qr.ok, true, 'QR <svg> must render visibly');
  await desk.client.eval(`document.getElementById('shareDialog').close()`);

  // Solo -> Pass&Play auto-fills >= 2 human seats + empty room toast
  await desk.client.eval(`document.getElementById('modeBtn').click()`);
  await wait(120);
  await desk.client.eval(`document.querySelector('#modeSegRow .seg-btn[data-mode="local"]').click()`);
  await wait(100);
  assert.ok((await desk.client.eval(`[...document.querySelectorAll('#seatConfigBox select')].filter(s => s.value === 'human').length`)) >= 2);
  await desk.client.eval(`document.querySelector('#modeSegRow .seg-btn[data-mode="p2p"]').click(); document.getElementById('joinRoomInput').value = ''; document.getElementById('joinRoomBtn').click()`);
  await wait(150);
  assert.ok((await desk.client.eval(`document.getElementById('appToast').textContent`)).length > 0);
  await desk.client.eval(`document.getElementById('modeDialog').close()`);

  // Pass & Play curtain hides cards AND tracker hero marks
  await desk.client.eval(`window.TeenPattiApp.startPassPlay(3)`);
  await wait(150);
  assert.equal(await desk.client.eval(`!document.getElementById('passCurtain').hidden`), true);
  assert.equal(await desk.client.eval(`document.querySelectorAll('#trackerMatrix .tm-cell.seen-hero').length`), 0);
  await desk.client.eval(`document.getElementById('curtainRevealBtn').click()`);
  await wait(100);
  assert.equal(await desk.client.eval(`document.getElementById('passCurtain').hidden`), true);

  // ---- 2. Mobile 390x844 full-viewport (6-player max, 0px overflow across all 4 tabs!) ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(550);
  await mob.client.eval(`window.TeenPattiApp.startPassPlay(6)`);
  await wait(150);
  await mob.client.eval(`document.getElementById('curtainRevealBtn').click()`);
  await wait(150);
  const mOv0 = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
  assert.ok(mOv0 <= 0, `Mobile 6-player table overflow: ${mOv0}px`);
  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(110);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} overflow: ${ov}px`);
  }

  // Extreme locales de / ar (RTL)
  for (const extLang of ['de', 'ar']) {
    const tab = await openTab(url + '?lang=' + extLang);
    watchErrors(tab.client, extLang);
    await tab.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(450);
    const ov = await tab.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Extreme locale ${extLang} overflow: ${ov}px`);
  }

  // ---- 3. Dual-tab P2P BroadcastChannel (True Blind SRA SEALED check!) ----
  const host = await openTab(url + '?lang=en');
  const guest = await openTab(url + '?lang=en');
  watchErrors(host.client, 'p2p-host');
  watchErrors(guest.client, 'p2p-guest');
  await wait(350);
  await host.client.eval(`window.TeenPattiApp.startLocalP2P({ isHost: true, roomCode: 'TP88', role: 'player' })`);
  await wait(500);
  await guest.client.eval(`window.TeenPattiApp.startLocalP2P({ isHost: false, roomCode: 'TP88', role: 'player' })`);
  await wait(600);
  const pH = await host.client.eval(`window.TeenPattiApp.getState()`);
  const pG = await guest.client.eval(`window.TeenPattiApp.getState()`);
  assert.equal(pH.room, 'TP88');
  assert.equal(pH.sealed, true, 'Host blind hand MUST start cryptographically SRA sealed!');
  assert.equal(pG.room, 'TP88');
  // Host clicks See Cards -> unseals own envelope!
  await host.client.eval(`document.getElementById('seeCardsBtn').click()`);
  await wait(250);
  assert.equal(await host.client.eval(`window.TeenPattiApp.getState().heroSeen`), true);
  assert.equal(await host.client.eval(`window.TeenPattiApp.getState().sealed`), false);

  // ---- 4. Standalone offline.html (file://) smoke ----
  const offlineUrl = 'file:///' + join(rootDir, 'offline.html').replaceAll('\\', '/');
  const off = await openTab(offlineUrl);
  watchErrors(off.client, 'offline');
  await wait(450);
  assert.equal(await off.client.eval(`document.querySelectorAll('#heroCards svg.pcard-svg').length`), 3);

  assert.equal(errors.length, 0, 'Browser errors:\n' + errors.join('\n'));
  console.log(`PASS e2e-edge: desktop(1280x800)=0px, mobile6p(390x844)=${mOv0}px, de/ar=0px, blind-seal+see=OK, 4x13+odds=OK, 235-show=OK, qr-svg=${qr.w}x${qr.h}, p2p-dual-tab=OK, offline-file=OK, errors=0`);
} catch (err) {
  console.error('FAIL e2e-edge:', err);
  process.exitCode = 1;
} finally {
  for (const c of openClients) c.close();
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  server.closeAllConnections?.();
  server.close();
  await wait(250);
  try { rmSync(userData, { recursive: true, force: true }); } catch { /* ignore */ }
}
