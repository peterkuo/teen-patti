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
  try { await c.send('Browser.setDownloadBehavior', { behavior: 'deny' }); } catch { /* ignore */ }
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

  const dInfo = await desk.client.eval(`(() => {
    const tableR = document.querySelector('.pane-table').getBoundingClientRect();
    const topR = document.querySelector('.topbar').getBoundingClientRect();
    const sideR = document.getElementById('paneSide').getBoundingClientRect();
    const cardR = document.querySelector('#heroCards svg.pcard-svg').getBoundingClientRect();
    const evalPill = document.getElementById('evalStatusTag');
    return {
      lang: document.documentElement.lang,
      version: document.getElementById('version')?.textContent,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollDiff: document.documentElement.scrollWidth - window.innerWidth,
      tableTop: Math.round(tableR.top),
      topTop: Math.round(topR.top),
      tableBottom: Math.round(tableR.bottom),
      sideBottom: Math.round(sideR.bottom),
      tableH: Math.round(tableR.height),
      topLeft: Math.round(topR.left),
      tableRight: Math.round(tableR.right),
      topW: Math.round(topR.width),
      heroCardW: Math.round(cardR.width),
      hasSide: getComputedStyle(document.querySelector('.pane-side')).display !== 'none',
      mobileTabsHidden: getComputedStyle(document.querySelector('.mobile-tabs')).display === 'none',
      opponents: document.querySelectorAll('#seatsLayer .seat-node').length,
      heroSvg: document.querySelectorAll('#heroCards svg.pcard-svg').length,
      seeBtnVisible: !document.getElementById('seeCardsBtn').hidden,
      heroSeen: window.TeenPattiApp.getState().heroSeen,
      undoText: document.getElementById('undoBtn')?.textContent,
      fwdText: document.getElementById('redoBtn')?.textContent,
      moreAppsHref: document.getElementById('moreAppsLink')?.href,
      fbHref: document.getElementById('feedbackLink')?.href,
      selfInfo: document.getElementById('selfInfo')?.textContent,
      scoreScope: document.getElementById('scoreScopeNote')?.textContent,
      oppNames: [...document.querySelectorAll('#seatsLayer .seat-name')].map(n => n.textContent),
      dealerPills: document.querySelectorAll('.d-pill').length,
      evalPillTag: evalPill?.tagName
    };
  })()`);
  assert.equal(dInfo.lang, 'zh-TW');
  assert.match(dInfo.version, /^v\d{3,} by TaiOne$/);
  assert.equal(dInfo.overflow, false, `Desktop horizontal overflow: ${dInfo.scrollDiff}px`);
  assert.ok(dInfo.tableTop <= 16, `Desktop table top must start near viewport top, got ${dInfo.tableTop}`);
  assert.ok(Math.abs(dInfo.tableTop - dInfo.topTop) <= 2, `Table top (${dInfo.tableTop}) must align with topbar top (${dInfo.topTop})`);
  assert.ok(Math.abs(dInfo.tableBottom - dInfo.sideBottom) <= 2, `Table bottom (${dInfo.tableBottom}) must align with sidebar bottom (${dInfo.sideBottom})`);
  assert.ok(dInfo.tableH >= 760, `Desktop full-height table must fill height, got ${dInfo.tableH}`);
  assert.ok(dInfo.topLeft >= dInfo.tableRight - 2, `Topbar (${dInfo.topLeft}) must sit inside right sidebar >= table right (${dInfo.tableRight})`);
  assert.ok(dInfo.topW >= 304 && dInfo.topW <= 348, `Right sidebar topbar width must be ~308-344px, got ${dInfo.topW}`);
  assert.ok(dInfo.heroCardW >= 72, `Desktop hero cards should scale comfortably, got ${dInfo.heroCardW}px`);
  assert.equal(dInfo.hasSide, true);
  assert.equal(dInfo.mobileTabsHidden, true);
  assert.equal(dInfo.opponents, 3, 'Default 4-player table shows 3 opponents');
  assert.equal(dInfo.heroSvg, 3, 'Deals 3 cards');
  assert.equal(dInfo.heroSeen, false, 'Starts BLIND');
  assert.equal(dInfo.seeBtnVisible, true, 'See Cards button must be visible when Blind');
  assert.match(dInfo.selfInfo, /1 號座（你）/, 'Hero seat must show numbered label with (你)');
  assert.match(dInfo.scoreScope, /1 號座（你）/, 'Scoreboard must show hero seat label');
  assert.ok(dInfo.oppNames.every(n => /^\d+ 號座/.test(n)), 'Opponent seats must show numbered labels: ' + dInfo.oppNames.join(','));
  assert.equal(dInfo.dealerPills, 1, 'Exactly one Dealer D pill must be rendered (including when hero is dealer)');
  assert.equal(dInfo.evalPillTag, 'BUTTON', 'Eval status pill must be a real clickable <button>');
  assert.match(dInfo.undoText, /悔棋/);
  assert.match(dInfo.fwdText, /前進/);
  assert.doesNotMatch(dInfo.fwdText, /重做/);
  assert.equal(dInfo.moreAppsHref, 'https://peterkuo.github.io/webApps/');
  assert.match(dInfo.fbHref, /^https:\/\/peterkuo\.github\.io\/webApps\/feedback\/\?app=teen-patti/);

  // R163 shell themes, R168 dialog order, R100 language in Help, resizable sidebar check
  assert.equal(await desk.client.eval(`!document.querySelector('header .lang-select')`), true, 'R100: #language must not be in header');
  assert.equal(await desk.client.eval(`document.querySelector('dialog')?.id`), 'helpDialog', 'R168: helpDialog must be first <dialog>');
  const rzCheck = await desk.client.eval(`(() => {
    const rz = document.getElementById('paneResizer');
    const before = document.querySelector('.topbar').getBoundingClientRect().width;
    rz.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    rz.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true }));
    const after = document.querySelector('.topbar').getBoundingClientRect().width;
    document.getElementById('sideTabTracker').click();
    const tmH = document.querySelector('#trackerMatrix .tm-cell')?.getBoundingClientRect().height || 0;
    rz.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const reset = document.querySelector('.topbar').getBoundingClientRect().width;
    document.getElementById('sideTabRecord').click();
    return { before, after, tmH, reset };
  })()`);
  assert.ok(rzCheck.after >= rzCheck.before + 50, 'Sidebar resizer must widen sidebar: ' + JSON.stringify(rzCheck));
  assert.ok(rzCheck.tmH >= 28, 'Tracker matrix cells must scale up when widened: ' + JSON.stringify(rzCheck));
  assert.ok(Math.abs(rzCheck.reset - 344) <= 2, 'Double-click resizer must reset to 344px: ' + JSON.stringify(rzCheck));
  const shCheck = await desk.client.eval(`(() => {
    document.getElementById('help').click();
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="pineDark"]').click();
    const dark = document.documentElement.dataset.shell + ':' + document.documentElement.dataset.themeTone;
    const inp = document.getElementById('helpShellColor');
    inp.value = '#182430'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const custom = document.documentElement.dataset.shell + ':' + document.documentElement.dataset.themeTone;
    document.querySelector('#helpShellSwatches .shell-swatch[data-swatch="warm"]').click();
    document.getElementById('helpDialog').close();
    document.getElementById('modeBtn').click();
    document.querySelector('#modeSegRow .seg-btn[data-mode="p2p"]').click();
    const lobbyTitle = document.querySelector('#p2pLobbyBox .p2p-lobby-title')?.textContent;
    document.getElementById('modeDialog').close();
    return { dark, custom, lobbyTitle };
  })()`);
  assert.equal(shCheck.dark, 'pineDark:dark');
  assert.equal(shCheck.custom, 'custom:dark');
  assert.equal(shCheck.lobbyTitle, '連線大廳', 'P2P lobby title must be localized in Mode menu');

  // Hit-test visible enabled buttons on desktop table
  const deskHits = await desk.client.eval(`(() => {
    const ids = ['seeCardsBtn', 'foldBtn', 'callBtn', 'raiseBtn', 'evalToggleBtn', 'newHandBtn', 'modeBtn', 'shareBtn', 'help'];
    return ids.map(id => {
      const el = document.getElementById(id);
      if (!el || el.hidden || el.disabled) return { id, skip: true };
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return { id, skip: true };
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { id, ok: el === hit || el.contains(hit), hitTag: hit?.tagName, hitId: hit?.id };
    });
  })()`);
  assert.ok(deskHits.every(h => h.skip || h.ok), 'Occluded desktop button: ' + JSON.stringify(deskHits));

  // Click See Cards -> flips Blind -> Seen, and verify log records numbered seat label!
  await desk.client.eval(`document.getElementById('seeCardsBtn').click()`);
  await wait(150);
  assert.equal(await desk.client.eval(`window.TeenPattiApp.getState().heroSeen`), true);
  assert.equal(await desk.client.eval(`document.getElementById('seeCardsBtn').hidden`), true);
  assert.match(await desk.client.eval(`document.getElementById('actionLog').textContent`), /1 號座（你）/);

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
  const evBlind = await desk.client.eval(`({ tab: document.getElementById('paneSide').dataset.sideTab, text: document.getElementById('evalBody').textContent, pillPressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'), pillText: document.getElementById('evalStatusTag').textContent })`);
  assert.equal(evBlind.tab, 'eval');
  assert.match(evBlind.text, /EV/);
  assert.equal(evBlind.pillPressed, 'true');
  assert.equal(evBlind.pillText, '開啟');
  // Toggle eval OFF directly via #evalStatusTag pill button, then back ON
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(120);
  const evOff = await desk.client.eval(`({ pressed: document.getElementById('evalStatusTag').getAttribute('aria-pressed'), btnPressed: document.getElementById('evalToggleBtn').getAttribute('aria-pressed'), text: document.getElementById('evalStatusTag').textContent })`);
  assert.equal(evOff.pressed, 'false');
  assert.equal(evOff.btnPressed, 'false');
  assert.equal(evOff.text, '關閉');
  await desk.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');

  // Load puzzle p5 (2-3-5 beats Trail) -> call Show -> verify killer 2-3-5 overlay, seat labels & × close button + Undo/Forward
  await desk.client.eval(`window.TeenPattiApp.loadPuzzle('p5-235-kills-trail')`);
  await wait(150);
  await desk.client.eval(`document.getElementById('showBtn').click()`);
  await wait(200);
  assert.equal(await desk.client.eval(`!document.getElementById('handResult').hidden`), true);
  assert.match(await desk.client.eval(`document.getElementById('resultSub').textContent`), /2-3-5/);
  assert.match(await desk.client.eval(`document.getElementById('resultWinners').textContent`), /1 號座（你）/);
  const closeHit = await desk.client.eval(`(() => { const el = document.getElementById('resultCloseBtn'); const r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return el === hit || el.contains(hit); })()`);
  assert.equal(closeHit, true, 'Result × close button must be unoccluded and clickable');
  await desk.client.eval(`document.getElementById('resultCloseBtn').click()`);
  await wait(120);
  assert.equal(await desk.client.eval(`document.getElementById('handResult').hidden`), true);
  assert.equal(await desk.client.eval(`!document.getElementById('showResultBtn').hidden`), true);
  await desk.client.eval(`document.getElementById('showResultBtn').click()`);
  await wait(100);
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

  // Desktop 6-player max overflow check
  await desk.client.eval(`window.TeenPattiApp.startPassPlay(6)`);
  await wait(120);
  await desk.client.eval(`document.getElementById('curtainRevealBtn').click()`);
  await wait(120);
  const d6Ov = await desk.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
  assert.ok(d6Ov <= 0, `Desktop 6-player overflow: ${d6Ov}px`);

  // ---- 2. Mobile 390x844 full-viewport (6-player max, 0px overflow across all 4 tabs!) ----
  const mob = await openTab(url + '?lang=zh-TW');
  watchErrors(mob.client, 'mobile');
  await mob.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await wait(550);
  await mob.client.eval(`window.TeenPattiApp.startPassPlay(6)`);
  await wait(150);
  await mob.client.eval(`document.getElementById('curtainRevealBtn').click()`);
  await wait(150);
  const mLayout = await mob.client.eval(`({
    ov: document.documentElement.scrollWidth - window.innerWidth,
    topBottom: document.querySelector('.topbar').getBoundingClientRect().bottom,
    tableTop: document.querySelector('.pane-table').getBoundingClientRect().top
  })`);
  const mOv0 = mLayout.ov;
  assert.ok(mOv0 <= 0, `Mobile 6-player table overflow: ${mOv0}px`);
  assert.ok(mLayout.topBottom <= mLayout.tableTop + 2, 'Mobile topbar must remain above table');
  for (const tabId of ['tabTracker', 'tabRecord', 'tabEval', 'tabTable']) {
    await mob.client.eval(`document.getElementById('${tabId}').click()`);
    await wait(110);
    const ov = await mob.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Mobile ${tabId} overflow: ${ov}px`);
  }
  await mob.client.eval(`document.getElementById('tabEval').click()`);
  await wait(100);
  await mob.client.eval(`document.getElementById('evalStatusTag').click()`);
  await wait(100);
  assert.ok((await mob.client.eval(`document.getElementById('appToast').textContent`)).length > 0, 'Clicking eval pill when assist off must show toast feedback');

  // Extreme locales de / ar (RTL)
  for (const extLang of ['de', 'ar']) {
    const tab = await openTab(url + '?lang=' + extLang);
    watchErrors(tab.client, extLang);
    await tab.client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await wait(450);
    const ov = await tab.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    assert.ok(ov <= 0, `Extreme locale ${extLang} overflow: ${ov}px`);
    if (extLang === 'de') {
      await tab.client.eval(`document.getElementById('tabEval').click()`);
      await wait(100);
      await tab.client.eval(`document.getElementById('evalStatusTag').click()`);
      await wait(100);
      assert.equal(await tab.client.eval(`document.getElementById('evalStatusTag').getAttribute('aria-pressed')`), 'true');
    }
  }
  // Desktop Arabic RTL check
  const arDesk = await openTab(url + '?lang=ar');
  watchErrors(arDesk.client, 'ar-desktop');
  await arDesk.client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await wait(450);
  const arDOv = await arDesk.client.eval(`document.documentElement.scrollWidth - window.innerWidth`);
  assert.ok(arDOv <= 0, `Desktop ar RTL overflow: ${arDOv}px`);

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
  console.log(`PASS e2e-edge: desktop(1280x800)=${dInfo.scrollDiff}px tableH=${dInfo.tableH} cardW=${dInfo.heroCardW} d6=${d6Ov}px, mobile6p(390x844)=${mOv0}px, de/ar/arDesk=0px, eval-btn+result-x+hit-test=OK, seat-labels=OK, blind-seal+see=OK, 4x13+odds=OK, 235-show=OK, qr-svg=${qr.w}x${qr.h}, p2p-dual-tab=OK, offline-file=OK, errors=0`);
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
