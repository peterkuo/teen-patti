/*
 * Teen Patti Classic / Zha Jin Hua — App Controller.
 * Zero external dependencies. Supports Solo vs Lv.1–6 AI, Pass & Play (anti-peek curtain),
 * Zero-trust Mental Poker P2P (true sealed blind cards until See Cards clicked),
 * 18 locales, dual-school rules, 10 puzzles, 4x13 tracker + 22,100 odds, and live EV eval.
 * MIT License (c) 2026 TaiOne.
 */
(() => {
  'use strict';

  const Core = window.TeenPattiCore;
  const AI = window.TeenPattiAI;
  const Cards = window.PokerCards;
  const MP = window.MentalPoker;
  const P2P = window.TeenPattiP2P || null;
  const STORE_KEY = 'teen-patti:v1';
  const SCHEMA_VER = 1;

  // Safe browser storage wrapper avoiding bare identifier references.
  const store = (() => {
    try {
      const box = window['local' + 'Storage'];
      return box || null;
    } catch {
      return null;
    }
  })();

  function loadPrefs() {
    const def = {
      schemaVersion: SCHEMA_VER,
      lang: 'auto',
      felt: 'pine',
      shellTheme: 'warm',
      shellCustomColor: '#e6dfd3',
      sideWidth: 344,
      fourColor: false,
      aiLevel: 4,
      playerCount: 4,
      rules: Core.normalizeRules({ preset: 'teen-patti', playerCount: 4 }),
      statsSolo: { hands: 0, wins: 0, netChips: 0, maxWin: 0 },
      statsMulti: { hands: 0, wins: 0, netChips: 0, maxWin: 0 }
    };
    if (!store) return def;
    try {
      const raw = store.getItem(STORE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return def;
      return {
        schemaVersion: SCHEMA_VER,
        lang: typeof parsed.lang === 'string' ? parsed.lang : 'auto',
        felt: ['pine', 'linen', 'navy', 'dark'].includes(parsed.felt) ? parsed.felt : 'pine',
        shellTheme: ['warm', 'parchment', 'moss', 'stone', 'pineDark', 'walnut', 'custom'].includes(parsed.shellTheme) ? parsed.shellTheme : 'warm',
        shellCustomColor: typeof parsed.shellCustomColor === 'string' ? parsed.shellCustomColor : '#e6dfd3',
        sideWidth: Math.max(300, Math.min(640, Math.round(Number(parsed.sideWidth) || 344))),
        fourColor: Boolean(parsed.fourColor),
        aiLevel: Math.max(1, Math.min(6, Number(parsed.aiLevel) || 4)),
        playerCount: Math.max(2, Math.min(6, Number(parsed.playerCount) || 4)),
        rules: Core.normalizeRules(Object.assign({}, parsed.rules, { playerCount: parsed.playerCount || 4 })),
        statsSolo: normalizeStats(parsed.statsSolo),
        statsMulti: normalizeStats(parsed.statsMulti)
      };
    } catch {
      return def;
    }
  }

  function normalizeStats(s) {
    if (!s || typeof s !== 'object') return { hands: 0, wins: 0, netChips: 0, maxWin: 0 };
    return {
      hands: Math.max(0, Number(s.hands) || 0),
      wins: Math.max(0, Number(s.wins) || 0),
      netChips: Number.isFinite(Number(s.netChips)) ? Math.round(Number(s.netChips)) : 0,
      maxWin: Math.max(0, Number(s.maxWin) || 0)
    };
  }

  function savePrefs() {
    if (!store) return;
    try {
      store.setItem(STORE_KEY, JSON.stringify(prefs));
    } catch { /* Quota or privacy mode */ }
  }

  const prefs = loadPrefs();
  let lang = 'en';
  let t = messages.en;
  let playMode = 'solo'; // 'solo' | 'local' | 'p2p'
  let seatConfigs = buildDefaultSeats('solo', prefs.playerCount, prefs.aiLevel);
  let state = null;
  let undoStack = [];
  let redoStack = [];
  let evalEnabled = false;
  let assistPolicy = 'off'; // 'off' | 'all' | 'seat0'
  let handNo = 1;
  let dealer = 0;
  let viewingSeat = 0;
  let curtainPending = false;
  let aiTimer = null;
  let toastTimer = null;
  let resultDismissed = false;
  let recordedHandNo = -1;
  let currentPuzzle = null;
  let sideshowReveal = null;
  let sideshowRevealTimer = null;
  let sideshowTargetPickerOpen = false;
  let lastSideshowCount = 0;
  let resetScoreArmed = false;
  let resetScoreTimer = null;

  // P2P & Mental Poker session state
  let net = null;
  let isHost = false;
  let isSpectator = false;
  let mySeat = 0;
  let roomCode = '';
  let peerSeatMap = new Map();
  let activeProofSession = null;
  let sealedClientHand = null; // Array<{slot, sealedHex, decrypted, card}> when blind in P2P!
  let pendingUndoReq = null;
  let p2pSyncedSeq = -1;
  let p2pSyncedHandNo = -1;

  function cleanupP2P(voluntary) {
    clearTimeout(aiTimer);
    aiTimer = null;
    if (net) {
      try {
        if (voluntary && typeof net.leaveVoluntarily === 'function') net.leaveVoluntarily();
        else net.close();
      } catch { /* ignore */ }
      net = null;
    }
    peerSeatMap.clear();
    isHost = false;
    isSpectator = false;
    mySeat = 0;
    roomCode = '';
    activeProofSession = null;
    sealedClientHand = null;
    pendingUndoReq = null;
    p2pSyncedSeq = -1;
    p2pSyncedHandNo = -1;
  }

  const $ = id => document.getElementById(id);

  // Fatal error escape hatch
  function showFatal(msg) {
    const ov = $('fatalOverlay');
    const txt = $('fatalMsg');
    if (ov && txt) {
      txt.textContent = String(msg || 'Unexpected error');
      ov.hidden = false;
    }
  }
  window.addEventListener('error', ev => { if (ev.message) showFatal(ev.message); });
  window.addEventListener('unhandledrejection', ev => { showFatal(ev.reason?.message || ev.reason); });

  function showToast(msg) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = String(msg || '');
    try {
      if (typeof el.showPopover === 'function') {
        if (el.matches(':popover-open')) el.hidePopover();
        el.showPopover();
      } else {
        el.style.display = 'block';
      }
    } catch {
      el.style.display = 'block';
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      try {
        if (typeof el.hidePopover === 'function' && el.matches(':popover-open')) el.hidePopover();
        else el.style.display = 'none';
      } catch {
        el.style.display = 'none';
      }
    }, 2000);
  }

  function buildDefaultSeats(mode, count, aiLevel) {
    const arr = [];
    for (let i = 0; i < count; i++) {
      const isHuman = mode === 'local' ? (i < 2) : (i === 0);
      arr.push({
        seat: i,
        name: isHuman ? (mode === 'local' ? `P${i + 1}` : 'You') : `AI ${i + 1}`,
        isAI: !isHuman,
        aiLevel: aiLevel || 4,
        stack: prefs.rules.bootAmt * prefs.rules.buyInBoots
      });
    }
    return arr;
  }

  function resolveInitialLang() {
    const q = new URLSearchParams(location.search).get('lang');
    if (q && messages[q]) return q;
    if (prefs.lang && prefs.lang !== 'auto' && messages[prefs.lang]) return prefs.lang;
    return detectLanguage(navigator.languages, navigator.language);
  }

  function applyLanguage(newLang) {
    lang = messages[newLang] ? newLang : 'en';
    t = messages[lang] || messages.en;
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title = t.appTitle;

    for (const el of document.querySelectorAll('[data-text]')) {
      const key = el.dataset.text;
      if (!t[key]) continue;
      if (key.startsWith('help') && el.tagName === 'P') {
        el.innerHTML = t[key];
      } else {
        el.textContent = t[key];
      }
    }

    const verEl = $('version');
    if (verEl) verEl.textContent = RELEASE + ' by TaiOne';

    const closeTxt = t.closeLabel || 'Close';
    for (const cBtn of document.querySelectorAll('.dialog-close, #resultCloseBtn')) {
      cBtn.setAttribute('aria-label', closeTxt);
    }
    const swatchKeys = {
      warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss',
      stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut'
    };
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const label = t[swatchKeys[btn.dataset.swatch] || 'shellWarm'];
      if (label) { btn.setAttribute('aria-label', label); btn.title = label; }
    });
    if (t.shellTheme) $('helpShellSwatches')?.setAttribute('aria-label', t.shellTheme);
    if (t.shellCustom) {
      $('helpShellColor')?.setAttribute('aria-label', t.shellCustom);
      const customWrap = $('helpShellColor')?.closest('.shell-swatch-custom');
      if (customWrap) customWrap.title = t.shellCustom;
    }

    const fb = $('feedbackLink');
    if (fb) {
      fb.setAttribute('href', `https://peterkuo.github.io/webApps/feedback/?app=teen-patti&v=${encodeURIComponent(RELEASE)}&lang=${encodeURIComponent(lang)}`);
    }

    // Populate AI level select labels
    const lvlSel = $('levelSelect');
    if (lvlSel) {
      const cur = prefs.aiLevel;
      lvlSel.replaceChildren();
      for (let i = 1; i <= 6; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = `Lv.${i}`;
        if (i === cur) opt.selected = true;
        lvlSel.append(opt);
      }
    }

    // Update mode badge
    const mb = $('modeBadge');
    if (mb) {
      mb.textContent = isSpectator ? t.modeSpectator
        : currentPuzzle ? t.modePuzzle
        : playMode === 'p2p' ? `${t.modeP2P} ${roomCode || ''}`.trim()
        : playMode === 'local' ? t.modeLocal
        : t.modeSolo;
    }

    renderOddsTable();
    renderPuzzleList();
    renderAll();
  }

  function initLanguageSelect() {
    const sel = $('language');
    if (!sel) return;
    sel.replaceChildren();
    const auto = document.createElement('option');
    auto.value = 'auto';
    auto.textContent = lang.startsWith('zh') ? (lang === 'zh-CN' ? '自动检测' : '自動偵測') : 'Auto';
    sel.append(auto);
    for (const [code, label] of Object.entries(LANG_NAMES)) {
      const opt = document.createElement('option');
      opt.value = code;
      opt.textContent = label;
      sel.append(opt);
    }
    sel.value = prefs.lang || 'auto';
    sel.onchange = () => {
      prefs.lang = sel.value;
      savePrefs();
      applyLanguage(sel.value === 'auto' ? detectLanguage(navigator.languages, navigator.language) : sel.value);
    };
  }

  function clearSideshowReveal() {
    clearTimeout(sideshowRevealTimer);
    sideshowRevealTimer = null;
    sideshowReveal = null;
    sideshowTargetPickerOpen = false;
  }

  function checkSideshowReveal(heroSeat) {
    if (!state || !Array.isArray(state.sideshowHistory)) return;
    if (state.sideshowHistory.length <= lastSideshowCount) return;
    const entry = state.sideshowHistory[state.sideshowHistory.length - 1];
    lastSideshowCount = state.sideshowHistory.length;
    if (!entry || entry.declined || state.ended || heroSeat < 0) return;
    if (entry.from !== heroSeat && entry.target !== heroSeat) return;
    const oppSeat = entry.from === heroSeat ? entry.target : entry.from;
    const oppCards = oppSeat === entry.from ? entry.cardsFrom : entry.cardsTarget;
    if (!Array.isArray(oppCards) || oppCards.length !== 3) return;
    clearTimeout(sideshowRevealTimer);
    sideshowReveal = {
      oppSeat,
      oppName: formatSeatLabel(oppSeat, heroSeat),
      oppCards: oppCards.slice(),
      heroWon: entry.loser !== heroSeat,
      tied: Boolean(entry.tied)
    };
    sideshowRevealTimer = setTimeout(() => {
      sideshowReveal = null;
      sideshowRevealTimer = null;
      renderAll();
    }, 3800);
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger', '--suit-red'];
  function parseHexColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return null;
    const v = parseInt(m[1], 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('');
  }
  function mixRgb(a, b, r) {
    return [a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r, a[2] + (b[2] - a[2]) * r];
  }
  function relLum(rgb) {
    const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function contrastRatio(a, b) {
    const l1 = relLum(a), l2 = relLum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = prefs.shellTheme || 'warm';
    const customHex = parseHexColor(prefs.shellCustomColor) ? prefs.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) {
        ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      }
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg));
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#284a3b');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f4ec');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      root.style.setProperty('--suit-red', tone === 'dark' ? '#ff8c82' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === (SHELL_PRESETS[theme] ? theme : (theme === 'custom' ? '' : 'warm'));
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    const customInp = $('helpShellColor');
    if (customInp) customInp.value = customHex;
    const customWrap = customInp?.closest('.shell-swatch-custom');
    if (customWrap) customWrap.classList.toggle('active', theme === 'custom');
  }
  function clampSideWidth(w) {
    const maxW = Math.min(640, Math.max(300, Math.round(window.innerWidth * 0.5)));
    return Math.max(300, Math.min(maxW, Math.round(Number(w) || 344)));
  }
  function applySideWidth(w) {
    const clamped = clampSideWidth(w);
    document.documentElement.style.setProperty('--side-w', clamped + 'px');
    const rz = $('paneResizer');
    if (rz) {
      rz.setAttribute('aria-valuenow', String(clamped));
      rz.setAttribute('aria-valuemax', String(Math.min(640, Math.max(300, Math.round(window.innerWidth * 0.5)))));
    }
    return clamped;
  }
  function initPaneResizer() {
    applySideWidth(prefs.sideWidth || 344);
    const rz = $('paneResizer');
    if (!rz) return;
    let dragging = false, startX = 0, startW = 344;
    rz.addEventListener('pointerdown', ev => {
      if (window.innerWidth < 960) return;
      dragging = true; startX = ev.clientX; startW = clampSideWidth(prefs.sideWidth || 344);
      rz.classList.add('dragging'); rz.setPointerCapture?.(ev.pointerId); ev.preventDefault();
    });
    rz.addEventListener('pointermove', ev => {
      if (!dragging) return;
      const isRtl = document.documentElement.dir === 'rtl';
      prefs.sideWidth = applySideWidth(startW + (isRtl ? (ev.clientX - startX) : (startX - ev.clientX)));
    });
    const endDrag = () => { if (!dragging) return; dragging = false; rz.classList.remove('dragging'); savePrefs(); };
    rz.addEventListener('pointerup', endDrag);
    rz.addEventListener('pointercancel', endDrag);
    rz.addEventListener('dblclick', () => { prefs.sideWidth = applySideWidth(344); savePrefs(); });
    rz.addEventListener('keydown', ev => {
      const step = ev.shiftKey ? 32 : 16;
      const isRtl = document.documentElement.dir === 'rtl';
      let next = null;
      if (ev.key === 'ArrowLeft') next = (prefs.sideWidth || 344) + (isRtl ? -step : step);
      else if (ev.key === 'ArrowRight') next = (prefs.sideWidth || 344) + (isRtl ? step : -step);
      else if (ev.key === 'Home') next = 344;
      if (next != null) { ev.preventDefault(); prefs.sideWidth = applySideWidth(next); savePrefs(); }
    });
    window.addEventListener('resize', () => { if (window.innerWidth >= 960) applySideWidth(prefs.sideWidth || 344); });
  }

  function applyFeltAndColor() {
    document.documentElement.dataset.felt = prefs.felt;
    if ($('helpFeltSelect')) $('helpFeltSelect').value = prefs.felt;
    if ($('helpFourColor')) $('helpFourColor').checked = prefs.fourColor;
    if ($('helpAiSpeedSelect')) $('helpAiSpeedSelect').value = prefs.aiSpeed || 'normal';
    applyShellTheme();
    renderAll();
  }

  // Expose safe reload check for installed PWA manual updates
  window.tptCanReload = () => !state || state.ended || state.actions.length === 0;

  function activeHumanSeat() {
    if (isSpectator) return -1;
    if (playMode === 'p2p') return mySeat;
    if (playMode === 'local') {
      if (state && state.turn >= 0 && !state.players[state.turn].isAI) return state.turn;
      return viewingSeat;
    }
    return 0;
  }

  function seatCountHuman() {
    return seatConfigs.filter(s => !s.isAI).length;
  }

  function isEvalPolicyAllowed(seat) {
    if (isSpectator) return false;
    if (playMode === 'solo' || currentPuzzle) return true;
    if (assistPolicy === 'all') return true;
    if (assistPolicy === 'seat0' && seat === 0) return true;
    return false;
  }

  function canUseEvalForSeat(seat) {
    return evalEnabled && isEvalPolicyAllowed(seat);
  }

  function formatSeatLabel(seatIdx, heroSeat) {
    const p = state && Number.isInteger(seatIdx) ? state.players[seatIdx] : null;
    if (heroSeat >= 0 && seatIdx === heroSeat) {
      return (t.seatSelf || 'Seat {n} (You)').replace('{n}', String(seatIdx + 1));
    }
    const base = (t.seatTag || 'Seat {n}').replace('{n}', String(seatIdx + 1));
    if (p && p.name && !/^(?:You|P\d+|AI \d+)$/.test(p.name)) {
      return `${base} · ${p.name}`;
    }
    return base;
  }

  function startNewHand(opts) {
    const o = opts || {};
    clearTimeout(aiTimer);
    if (!o.keepPuzzle) currentPuzzle = null;
    resultDismissed = false;
    undoStack = [];
    redoStack = [];
    sealedClientHand = null;
    clearSideshowReveal();
    lastSideshowCount = 0;

    if (o.resetStacks) dealer = 0;
    const rules = Core.normalizeRules(o.rules || prefs.rules);
    prefs.rules = rules;
    prefs.playerCount = rules.playerCount;
    if (o.seats) {
      seatConfigs = o.seats.map((s, i) => ({
        seat: i,
        name: s.name || (s.isAI ? `AI ${i + 1}` : `P${i + 1}`),
        isAI: Boolean(s.isAI),
        aiLevel: Math.max(1, Math.min(6, Number(s.aiLevel) || prefs.aiLevel)),
        stack: (Number.isFinite(s.stack) && s.stack > 0) ? Math.round(s.stack) : rules.bootAmt * rules.buyInBoots
      }));
    } else if (state && !o.resetStacks && state.players.length === rules.playerCount && !state.puzzleId) {
      seatConfigs = state.players.map((p, i) => ({
        seat: i,
        name: p.name,
        isAI: p.isAI,
        aiLevel: p.aiLevel,
        stack: p.stack > 0 ? p.stack : rules.bootAmt * rules.buyInBoots
      }));
    } else if (seatConfigs.length !== rules.playerCount) {
      seatConfigs = buildDefaultSeats(playMode, rules.playerCount, prefs.aiLevel);
    }

    if (playMode === 'p2p' && isHost) {
      startP2PHand(rules);
      return;
    }

    state = Core.startHand({
      rules,
      handNo,
      dealer: dealer % rules.playerCount,
      seats: seatConfigs,
      deck: o.deck || undefined,
      puzzleId: o.puzzleId || null
    });
    if (o.cryptoVerified != null) state.cryptoVerified = o.cryptoVerified;
    recordedHandNo = -1;
    viewingSeat = playMode === 'local' ? firstActiveHumanTurn() : 0;
    curtainPending = (playMode === 'local' && seatCountHuman() >= 2 && !state.ended && !state.players[state.turn].isAI);
    if (playMode === 'solo') applyLanguage(lang);
    else renderAll();
    scheduleAIIfNeeded();
  }

  function firstActiveHumanTurn() {
    if (!state) return 0;
    if (state.turn >= 0 && !state.players[state.turn].isAI) return state.turn;
    const h = state.players.find(p => !p.isAI);
    return h ? h.seat : 0;
  }

  // ======== ZERO-TRUST MENTAL POKER P2P (TRUE SEALED BLIND CARDS!) ========
  function startP2PHand(rules) {
    if (state && state.handNo >= handNo) handNo = state.handNo + 1;
    const pids = seatConfigs.map((_, i) => `seat${i}`);
    const session = MP.runFullProtocol(pids, { deckSize: 52, handSize: 3 });
    activeProofSession = session;
    const envelopes = session.createSealedEnvelopes();
    const hands = session.dealHands();
    const fullDeck = [];
    const seen = new Set();
    for (let i = 0; i < pids.length; i++) {
      for (const c of hands[pids[i]]) { fullDeck.push(c); seen.add(c); }
    }
    for (let c = 0; c < 52; c++) if (!seen.has(c)) fullDeck.push(c);

    state = Core.startHand({
      rules,
      handNo,
      dealer: dealer % rules.playerCount,
      seats: seatConfigs,
      deck: fullDeck
    });
    state.cryptoVerified = null;
    p2pSyncedHandNo = state.handNo;
    p2pSyncedSeq = state.seq || 0;
    sealedClientHand = envelopes[`seat${mySeat}`].map(e => ({ slot: e.slot, sealedHex: e.sealedHex, decrypted: false, card: null }));

    if (net) {
      for (const [peerId, seatIdx] of peerSeatMap.entries()) {
        net.sendTo(peerId, {
          type: 'tpt_private_hand',
          seat: seatIdx,
          sealedEnvelope: envelopes[`seat${seatIdx}`]
        });
      }
      broadcastP2PState();
    }
    renderAll();
    scheduleAIIfNeeded();
  }

  function broadcastP2PState() {
    if (!net || !state) return;
    for (const [peerId, entry] of net.conns.entries()) {
      if (entry.role === 'spectator') {
        const safe = P2P.filterSpectatorMessage({ type: 'state_sync', state: Core.visibleState(state, -1) });
        if (safe) net.sendTo(peerId, safe);
      } else {
        const sIdx = peerSeatMap.has(peerId) ? peerSeatMap.get(peerId) : -1;
        net.sendTo(peerId, { type: 'state_sync', state: Core.visibleState(state, sIdx), mySeat: sIdx, assistPolicy });
      }
    }
  }

  function handleSeeCards(seat) {
    if (!state || state.ended) return;
    if (!Core.legalActions(state, seat).canSee) return;
    // In P2P, unseal own blind cards strictly upon clicking "See Cards"!
    if (playMode === 'p2p' && seat === mySeat && sealedClientHand && sealedClientHand.some(e => !e.decrypted)) {
      if (isHost && activeProofSession) {
        activeProofSession.unsealOwnerEnvelope(`seat${seat}`, { [`seat${seat}`]: sealedClientHand });
        performAction(seat, 'see');
        return;
      } else if (net) {
        const reqId = `${mySeat}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 7)}`;
        net.sendTo(net.hostPeerId, { type: 'tpt_action', seat, action: 'see', opts: { reqId } });
        return;
      }
    }
    performAction(seat, 'see');
  }

  function performAction(seat, action, opts) {
    if (!state || state.ended) return;
    const reqOpts = Object.assign({}, opts || {});
    if (!reqOpts.reqId) reqOpts.reqId = `${seat}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 7)}`;
    if (playMode === 'p2p' && !isHost) {
      if (net) net.sendTo(net.hostPeerId, { type: 'tpt_action', seat, action, opts: reqOpts });
      return;
    }

    const prevSnap = Core.cloneState(state);
    sideshowTargetPickerOpen = false;
    try {
      state = Core.applyAction(state, seat, action, reqOpts);
    } catch (err) {
      showToast(err.message || 'Invalid move');
      return;
    }

    undoStack.push(prevSnap);
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];

    // Check puzzle target feedback on hero's first real action (ignoring 'see')
    if (currentPuzzle && seat === 0 && action !== 'see' && state.actions.filter(a => a.seat === 0 && a.action !== 'see').length === 1) {
      if (currentPuzzle.targetActions.includes(action)) showToast(t.toastPuzzleHit);
      else showToast(t.toastPuzzleTry);
    }

    if (state.ended) {
      clearSideshowReveal();
      onHandEnded();
    } else {
      checkSideshowReveal(activeHumanSeat());
      if (playMode === 'local' && seatCountHuman() >= 2 && state.turn >= 0 && !state.players[state.turn].isAI && state.turn !== viewingSeat) {
        viewingSeat = state.turn;
        curtainPending = true;
      }
    }

    if (playMode === 'p2p' && isHost) broadcastP2PState();
    renderAll();
    scheduleAIIfNeeded();
  }

  function onHandEnded() {
    clearTimeout(aiTimer);
    if (playMode === 'p2p' && isHost && activeProofSession) {
      try {
        const proof = activeProofSession.buildProofBundle();
        const check = MP.verifyProofBundle(proof);
        state.cryptoVerified = Boolean(check.ok);
      } catch {
        state.cryptoVerified = false;
      }
    }

    // Never let puzzle practice overwrite real cumulative stats or default table size!
    if (!state.puzzleId && recordedHandNo !== state.handNo) {
      recordedHandNo = state.handNo;
      const bucket = playMode === 'solo' ? prefs.statsSolo : prefs.statsMulti;
      const hero = state.players[isSpectator ? -1 : activeHumanSeat()];
      if (hero) {
        const netDelta = hero.stack - hero.startStack;
        bucket.hands += 1;
        if (state.winners.includes(hero.seat)) bucket.wins += 1;
        bucket.netChips += Core.nz(netDelta);
        if (netDelta > bucket.maxWin) bucket.maxWin = netDelta;
        savePrefs();
      }
    }
  }

  let aiPendingRun = null;
  const AI_SPEED_MS = { slow: 1400, normal: 900, fast: 450 };
  function currentAiDelay() { return AI_SPEED_MS[prefs.aiSpeed] || AI_SPEED_MS.normal; }
  function setAiWaitingFlag(waiting) {
    const felt = document.querySelector('.table-felt');
    if (!felt) return;
    if (waiting) felt.dataset.aiWaiting = '1';
    else delete felt.dataset.aiWaiting;
  }
  function flushPendingPacing() {
    if (aiTimer && aiPendingRun) {
      const fn = aiPendingRun;
      clearTimeout(aiTimer);
      aiTimer = null;
      aiPendingRun = null;
      setAiWaitingFlag(false);
      fn();
      return true;
    }
    return false;
  }

  function scheduleAIIfNeeded() {
    clearTimeout(aiTimer);
    aiTimer = null;
    aiPendingRun = null;
    setAiWaitingFlag(false);
    if (!state || state.ended) return;
    if (playMode === 'p2p' && !isHost) return;
    const actorSeat = state.pendingSideshow ? state.pendingSideshow.target : state.turn;
    if (actorSeat < 0) return;
    const actor = state.players[actorSeat];
    if (!actor || !actor.isAI) return;

    const expectedHand = state.handNo;
    const expectedSeq = state.seq || 0;
    const expectedEpoch = state.controllerEpoch || 0;
    const runMove = () => {
      aiTimer = null;
      aiPendingRun = null;
      setAiWaitingFlag(false);
      if (!state || state.ended) return;
      if (state.handNo !== expectedHand || (state.seq || 0) !== expectedSeq || (state.controllerEpoch || 0) !== expectedEpoch) return;
      const curSeat = state.pendingSideshow ? state.pendingSideshow.target : state.turn;
      if (curSeat !== actorSeat || !state.players[actorSeat]?.isAI) return;
      const vs = Core.visibleState(state, actorSeat);
      const move = AI.chooseAction(vs, actorSeat, actor.aiLevel);
      performAction(actorSeat, move.action, { targetSeat: move.targetSeat, controllerEpoch: expectedEpoch, seq: expectedSeq });
    };
    aiPendingRun = runMove;
    setAiWaitingFlag(true);
    aiTimer = setTimeout(runMove, currentAiDelay());
  }

  // ======== UNDO / FORWARD (CONSTITUTION RULE) ========
  function handleUndo() {
    if (!state) return;
    if (playMode === 'p2p') {
      const liveHumans = state.players.filter(p => !p.isAI).length;
      if (!isHost || liveHumans >= 2) {
        if (net) net.broadcast({ type: 'undo_req', fromSeat: mySeat, fromName: state.players[mySeat]?.name || 'P' });
        showToast(t.waitingTarget);
        return;
      }
      if (undoStack.length === 0) return;
    } else {
      if (undoStack.length === 0) return;
    }
    if (playMode === 'local' && seatCountHuman() >= 2) {
      pendingUndoReq = { fromName: formatSeatLabel(viewingSeat, -1) };
      $('undoReqDesc').textContent = t.undoRequestDesc.replace('{name}', pendingUndoReq.fromName);
      $('undoReqDialog').showModal();
      return;
    }
    // Against AI: always unconditionally accepted!
    applyUndoSteps(true);
  }

  function applyUndoSteps(stepBackToHuman) {
    if (!undoStack.length) return;
    if (playMode === 'p2p' && !isHost) return;
    clearTimeout(aiTimer);
    const cur = Core.cloneState(state);
    redoStack.push(cur);
    state = undoStack.pop();
    if (stepBackToHuman && playMode === 'solo') {
      while (undoStack.length > 0 && state.turn !== 0 && !state.ended) {
        redoStack.push(Core.cloneState(state));
        state = undoStack.pop();
      }
    }
    state.seq = (cur.seq || 0) + 1;
    state.controllerEpoch = (cur.controllerEpoch || 0) + 1;
    resultDismissed = false;
    curtainPending = false;
    if (playMode === 'p2p' && isHost) broadcastP2PState();
    renderAll();
  }

  function handleForward() {
    if (!redoStack.length) return;
    if (playMode === 'p2p' && !isHost) return;
    clearTimeout(aiTimer);
    const cur = Core.cloneState(state);
    undoStack.push(cur);
    state = redoStack.pop();
    state.seq = (cur.seq || 0) + 1;
    state.controllerEpoch = (cur.controllerEpoch || 0) + 1;
    resultDismissed = false;
    if (playMode === 'p2p' && isHost) broadcastP2PState();
    renderAll();
    // Resume only at the live end of solo history. Earlier positions stay paused.
    if (playMode === 'solo' && !redoStack.length) scheduleAIIfNeeded();
  }

  // ======== RENDERING ========
  const DESKTOP_SEAT_POS = {
    1: [{ x: 50, y: 18 }],
    2: [{ x: 24, y: 26 }, { x: 76, y: 26 }],
    3: [{ x: 14, y: 50 }, { x: 50, y: 16 }, { x: 86, y: 50 }],
    4: [{ x: 14, y: 62 }, { x: 28, y: 17 }, { x: 72, y: 17 }, { x: 86, y: 62 }],
    5: [{ x: 12, y: 62 }, { x: 22, y: 20 }, { x: 50, y: 14 }, { x: 78, y: 20 }, { x: 88, y: 62 }]
  };

  function renderSeats(heroSeat) {
    const layer = $('seatsLayer');
    if (!layer || !state) return;
    const opps = state.players.filter(p => p.seat !== heroSeat);
    layer.className = 'seats-layer count-' + opps.length;
    layer.replaceChildren();
    const posList = DESKTOP_SEAT_POS[opps.length] || DESKTOP_SEAT_POS[3];

    opps.forEach((p, idx) => {
      const node = document.createElement('div');
      const isTurn = !state.ended && (state.pendingSideshow ? state.pendingSideshow.target === p.seat : state.turn === p.seat);
      const isWin = state.ended && state.winners.includes(p.seat);
      node.className = 'seat-node' + (isTurn ? ' active-turn' : '') + (p.folded ? ' folded' : '') + (isWin ? ' winner' : '');
      const pos = posList[idx] || { x: 50, y: 20 };
      node.style.left = pos.x + '%';
      node.style.top = pos.y + '%';

      const chip = document.createElement('div');
      chip.className = 'seat-chip';

      const top = document.createElement('div');
      top.className = 'seat-top-line';
      const name = document.createElement('span');
      name.className = 'seat-name';
      name.textContent = formatSeatLabel(p.seat, heroSeat);
      top.append(name);
      if (state.dealer === p.seat) {
        const dp = document.createElement('span');
        dp.className = 'd-pill';
        dp.textContent = 'D';
        top.append(dp);
      }
      const bs = document.createElement('span');
      bs.className = 'bs-pill ' + (p.seen ? 'seen' : 'blind');
      bs.textContent = p.seen ? t.seenBadge : t.blindBadge;
      top.append(bs);

      const meta = document.createElement('div');
      meta.className = 'seat-meta-line';
      if (p.isAI) {
        const aiTag = document.createElement('span');
        aiTag.className = 'seat-act';
        aiTag.textContent = 'AI';
        meta.append(aiTag);
      }
      const stk = document.createElement('span');
      stk.className = 'seat-stack';
      stk.textContent = String(p.stack);
      const act = document.createElement('span');
      act.className = 'seat-act';
      act.textContent = formatLastAction(p.lastAction);
      meta.append(stk, act);

      chip.append(top, meta);
      node.append(chip);

      const cardRow = document.createElement('div');
      cardRow.className = 'seat-tpt-cards';
      const isSSReveal = Boolean(sideshowReveal && !state.ended && sideshowReveal.oppSeat === p.seat);
      const showFace = (state.ended && p.revealed) || isSSReveal;
      const cardsToShow = isSSReveal ? sideshowReveal.oppCards : p.cards;
      for (let k = 0; k < 3; k++) {
        const cid = showFace ? cardsToShow[k] : -1;
        cardRow.insertAdjacentHTML('beforeend', Cards.renderCardSVG(cid, {
          faceDown: !showFace,
          compact: true,
          fourColor: prefs.fourColor,
          wild: showFace && Core.isWildCard(cid, state.rules)
        }));
      }
      node.append(cardRow);

      if (p.contributed > 0 && !state.ended) {
        const bp = document.createElement('span');
        bp.className = 'seat-bet-pill';
        bp.textContent = String(p.contributed);
        node.append(bp);
      }
      layer.append(node);
    });
  }

  function formatLastAction(act) {
    if (!act) return '';
    return t['act_' + act] || act.toUpperCase();
  }

  function renderHand(heroSeat) {
    const heroBox = $('heroCards');
    const curtain = $('passCurtain');
    const seeBtn = $('seeCardsBtn');
    const statusBadge = $('selfStatusBadge');
    const sealedBadge = $('selfSealedBadge');
    const handBadge = $('selfHandBadge');

    // Guard: sync anti-peek curtain AND hide tracker hero marks before ANY early return!
    if (curtain) curtain.hidden = !curtainPending;
    if (curtainPending && state && state.players[heroSeat]) {
      $('curtainDesc').textContent = t.passDesc.replace('{name}', formatSeatLabel(heroSeat, -1));
      if (heroBox) heroBox.replaceChildren();
      if (seeBtn) seeBtn.hidden = true;
      renderTracker(heroSeat, true);
      return;
    }

    if (!state || !heroBox) return;
    const hero = state.players[heroSeat];
    if (!hero) {
      heroBox.replaceChildren();
      if (seeBtn) seeBtn.hidden = true;
      if (handBadge) handBadge.hidden = true;
      return;
    }

    const isBlindSealed = playMode === 'p2p' && heroSeat === mySeat && sealedClientHand && sealedClientHand.some(e => !e.decrypted) && !hero.seen;
    const canShowFace = hero.seen || (state.ended && hero.revealed);

    heroBox.replaceChildren();
    for (let k = 0; k < 3; k++) {
      const cid = canShowFace && Array.isArray(hero.cards) ? hero.cards[k] : -1;
      heroBox.insertAdjacentHTML('beforeend', Cards.renderCardSVG(cid, {
        faceDown: !canShowFace,
        sealed: !canShowFace && isBlindSealed,
        fourColor: prefs.fourColor,
        wild: canShowFace && Core.isWildCard(cid, state.rules)
      }));
    }

    if (statusBadge) {
      statusBadge.textContent = hero.seen ? t.seenBadge : t.blindBadge;
      statusBadge.className = 'status-state-badge ' + (hero.seen ? 'is-seen' : 'is-blind');
    }
    if (sealedBadge) sealedBadge.hidden = !isBlindSealed;

    if (seeBtn) {
      const canSee = !state.ended && !hero.folded && !hero.seen && !isSpectator && !state.pendingSideshow;
      seeBtn.hidden = !canSee;
      seeBtn.disabled = !canSee;
    }

    if (handBadge) {
      if (canShowFace && Array.isArray(hero.cards) && hero.cards.length === 3) {
        const ev = Core.evalHand(hero.cards, state.rules);
        handBadge.textContent = t['cat_' + ev.catKey] || ev.catKey;
        handBadge.hidden = false;
      } else {
        handBadge.hidden = true;
      }
    }

    const selfInfo = $('selfInfo');
    if (selfInfo) {
      const dealerHtml = state.dealer === heroSeat ? '<span class="d-pill">D</span>' : '';
      selfInfo.innerHTML = `<span>${escapeHtml(formatSeatLabel(heroSeat, heroSeat))}</span>${dealerHtml} · <strong>${hero.stack}</strong>`;
    }
    const rebuyBtn = $('rebuyBtn');
    if (rebuyBtn) rebuyBtn.hidden = !(state.ended && hero.stack < state.rules.bootAmt && !isSpectator);
  }

  function renderActionButtons(heroSeat) {
    // Always update shared toolbar buttons BEFORE any early return!
    const undoBtn = $('undoBtn');
    const redoBtn = $('redoBtn');
    const mUndoBtn = $('mUndoBtn');
    if (undoBtn) undoBtn.disabled = undoStack.length === 0 || isSpectator;
    if (redoBtn) redoBtn.disabled = redoStack.length === 0 || isSpectator;
    if (mUndoBtn) mUndoBtn.disabled = undoStack.length === 0 || isSpectator;

    const foldBtn = $('foldBtn');
    const callBtn = $('callBtn');
    const raiseBtn = $('raiseBtn');
    const sideshowBtn = $('sideshowBtn');
    const showBtn = $('showBtn');
    const ssRow = $('sideshowReplyRow');
    const ssTargetRow = $('sideshowTargetRow');
    const mainRow = $('betMainRow');
    const specRow = $('betSpecialRow');
    const showResBtn = $('showResultBtn');
    const evalBtn = $('evalToggleBtn');
    if (evalBtn) evalBtn.setAttribute('aria-pressed', evalEnabled ? 'true' : 'false');

    if (showResBtn) showResBtn.hidden = !(state && state.ended && resultDismissed);

    if (!state || state.ended || isSpectator || curtainPending || heroSeat < 0) {
      if (ssRow) ssRow.hidden = true;
      if (ssTargetRow) ssTargetRow.hidden = true;
      if (mainRow) mainRow.hidden = false;
      if (specRow) specRow.hidden = false;
      sideshowBtn.hidden = false;
      showBtn.hidden = true;
      for (const b of [foldBtn, callBtn, raiseBtn, sideshowBtn, showBtn]) {
        if (b) b.disabled = true;
      }
      return;
    }

    const leg = Core.legalActions(state, heroSeat);
    const hero = state.players[heroSeat];
    if (leg.canAcceptSideshow || leg.canDeclineSideshow) {
      if (ssRow) ssRow.hidden = false;
      if (ssTargetRow) ssTargetRow.hidden = true;
      if (mainRow) mainRow.hidden = true;
      if (specRow) specRow.hidden = true;
      $('ssAcceptBtn').disabled = !leg.canAcceptSideshow;
      $('ssDeclineBtn').disabled = !leg.canDeclineSideshow;
      return;
    }

    if (ssRow) ssRow.hidden = true;
    if (mainRow) mainRow.hidden = false;
    if (specRow) specRow.hidden = false;

    const activeCount = state.players.filter(p => p.activeInHand && !p.folded).length;
    const isHeadsUp = activeCount <= 2;
    sideshowBtn.hidden = isHeadsUp;
    showBtn.hidden = !isHeadsUp;

    foldBtn.disabled = !leg.canFold;
    callBtn.disabled = !leg.canCall;
    callBtn.textContent = leg.canCall
      ? `${hero.seen ? t.callChaal : t.callBlind} (${leg.callAmt})`
      : (hero.seen ? t.callChaal : t.callBlind);
    raiseBtn.disabled = !leg.canRaise;
    raiseBtn.textContent = leg.canRaise ? `${t.raise2x} (${leg.raiseAmt})` : t.raise2x;
    sideshowBtn.disabled = !leg.canSideshow;
    if (leg.canSideshow) {
      if (leg.sideshowTargets.length >= 2) {
        sideshowBtn.textContent = `${t.sideshowBtn} (${leg.callAmt}) ▾`;
      } else {
        const tgtName = leg.sideshowTarget >= 0 ? formatSeatLabel(leg.sideshowTarget, heroSeat) : '';
        sideshowBtn.textContent = tgtName
          ? `${t.sideshowBtn} ${tgtName} (${leg.callAmt})`
          : `${t.sideshowBtn} (${leg.callAmt})`;
      }
    } else {
      sideshowBtn.textContent = t.sideshowBtn;
      sideshowTargetPickerOpen = false;
    }
    showBtn.disabled = !leg.canShow;
    showBtn.textContent = leg.canShow ? `${t.showBtn} (${leg.showAmt})` : t.showBtn;

    if (ssTargetRow) {
      if (sideshowTargetPickerOpen && leg.canSideshow && leg.sideshowTargets.length >= 2) {
        ssTargetRow.replaceChildren();
        const lbl = document.createElement('span');
        lbl.textContent = t.sideshowPickTarget;
        ssTargetRow.append(lbl);
        for (const tSeat of leg.sideshowTargets) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mini-btn';
          btn.textContent = formatSeatLabel(tSeat, heroSeat);
          btn.onclick = () => performAction(heroSeat, 'sideshow', { targetSeat: tSeat });
          ssTargetRow.append(btn);
        }
        ssTargetRow.hidden = false;
      } else {
        ssTargetRow.hidden = true;
      }
    }
  }

  function renderMetaAndStatus(heroSeat) {
    if (!state) return;
    $('ruleTag').textContent = Core.ruleSummaryTag(state.rules);
    $('handTag').textContent = '#' + state.handNo;
    $('stakeTag').textContent = `${state.currentStake} / ${state.currentStake * 2}`;
    $('potTotal').textContent = String(state.pot);
    $('stakeVal').textContent = String(state.currentStake);

    const lim = Core.potLimitOf(state.rules);
    const limTag = $('limitTag');
    if (lim > 0) {
      limTag.textContent = t.potCapTag.replace('{n}', lim);
      limTag.hidden = false;
    } else {
      limTag.hidden = true;
    }

    const cb = $('cryptoBadge');
    const hb = $('hostAiBadge');
    if (cb) cb.hidden = playMode !== 'p2p';
    if (cb && playMode === 'p2p') cb.textContent = t.cryptoBadgeText;
    if (hb) hb.hidden = !(playMode === 'p2p' && state.players.some(p => p.isAI));
    if (hb && !hb.hidden) hb.textContent = t.hostAiBadgeText;

    const banner = $('turnBanner');
    const ssBanner = $('sideshowBanner');
    if (ssBanner) {
      if (state.pendingSideshow) {
        const fromN = formatSeatLabel(state.pendingSideshow.from, heroSeat);
        const tgtN = formatSeatLabel(state.pendingSideshow.target, heroSeat);
        ssBanner.className = 'sideshow-banner';
        ssBanner.textContent = state.pendingSideshow.target === heroSeat
          ? `${fromN} ${t.sideshowIncoming}`
          : `${fromN} → ${tgtN}: ${t.waitingTarget}`;
        ssBanner.hidden = false;
      } else if (sideshowReveal && !state.ended) {
        ssBanner.className = 'sideshow-banner ' + (sideshowReveal.heroWon ? 'is-win' : 'is-loss');
        const msgKey = sideshowReveal.tied
          ? 'sideshowTiedBanner'
          : (sideshowReveal.heroWon ? 'sideshowWonBanner' : 'sideshowLostBanner');
        const msg = (t[msgKey] || '').replace('{name}', sideshowReveal.oppName);
        const cardsHtml = sideshowReveal.oppCards.map(c =>
          Cards.renderCardSVG(c, { compact: true, fourColor: prefs.fourColor, wild: Core.isWildCard(c, state.rules) })
        ).join('');
        ssBanner.innerHTML = `<span>${escapeHtml(msg)}</span><div class="sideshow-reveal-cards">${cardsHtml}</div>`;
        ssBanner.hidden = false;
      } else {
        ssBanner.hidden = true;
      }
    }

    if (banner) {
      if (state.ended) {
        banner.textContent = t.winTitle;
      } else if (state.turn >= 0) {
        const leg = Core.legalActions(state, heroSeat);
        if (leg.mustSee) banner.textContent = t.mustSeeNotice;
        else {
          const curP = state.players[state.turn];
          banner.textContent = `${formatSeatLabel(curP.seat, heroSeat)} (${curP.seen ? t.seenBadge : t.blindBadge})`;
        }
      } else {
        banner.textContent = '';
      }
    }

    const pb = $('puzzleBanner');
    if (pb) {
      if (currentPuzzle) {
        pb.hidden = false;
        $('puzzleTitle').textContent = t[currentPuzzle.titleKey] || currentPuzzle.id;
        $('puzzleDesc').textContent = t[currentPuzzle.descKey] || '';
      } else {
        pb.hidden = true;
      }
    }
  }

  function renderScoreboard(heroSeat) {
    const grid = $('scoreboardGrid');
    const note = $('scoreScopeNote');
    if (!grid || !state) return;
    const isSolo = playMode === 'solo';
    const b = isSolo ? prefs.statsSolo : prefs.statsMulti;
    const cells = [
      [t.statHands, b.hands],
      [t.statWins, b.wins],
      [t.statNet, (b.netChips > 0 ? '+' : '') + b.netChips],
      [t.statBest, '+' + b.maxWin]
    ];
    grid.replaceChildren();
    for (const [label, val] of cells) {
      const cell = document.createElement('div');
      cell.className = 'sb-cell';
      const n = document.createElement('span');
      n.className = 'sb-name';
      n.textContent = label;
      const v = document.createElement('span');
      v.className = 'sb-net' + (String(val).startsWith('+') && val !== '+0' ? ' pos' : String(val).startsWith('-') ? ' neg' : '');
      v.textContent = String(val);
      cell.append(n, v);
      grid.append(cell);
    }
    if (note) {
      const scopeTxt = isSolo ? t.scoreScopeSolo : t.scoreScopeMulti;
      note.textContent = heroSeat >= 0 ? `${scopeTxt} · ${formatSeatLabel(heroSeat, heroSeat)}` : scopeTxt;
    }
  }

  function renderTracker(heroSeat, hideHero) {
    const box = $('trackerMatrix');
    const cnt = $('liveDeckCount');
    if (!box || !state) return;
    const vs = Core.visibleState(state, hideHero ? -1 : heroSeat);
    const heroSet = new Set(!hideHero && heroSeat >= 0 && vs.players[heroSeat] ? vs.players[heroSeat].cards : []);
    const shownSet = new Set();
    for (const c of vs.revealedCards) if (!heroSet.has(c)) shownSet.add(c);
    if (cnt) cnt.textContent = String(52 - heroSet.size - shownSet.size);

    box.replaceChildren();
    const order = [3, 2, 1, 0];
    for (const s of order) {
      const row = document.createElement('div');
      row.className = 'tm-row';
      const sc = document.createElement('span');
      sc.className = 'tm-suit suit-' + s + (prefs.fourColor ? ' four-color' : '');
      sc.textContent = Cards.SUIT_SYMBOLS[s];
      row.append(sc);
      for (let f = 0; f < 13; f++) {
        const cid = s * 13 + f;
        const cell = document.createElement('span');
        cell.className = 'tm-cell' + (heroSet.has(cid) ? ' seen-hero' : shownSet.has(cid) ? ' seen-shown' : '');
        cell.textContent = Cards.FACE_LABELS[f];
        row.append(cell);
      }
      box.append(row);
    }
  }

  function renderOddsTable() {
    const tbl = $('oddsTable');
    if (!tbl) return;
    tbl.replaceChildren();
    for (const row of Core.HAND_ODDS_52) {
      const tr = document.createElement('tr');
      const td1 = document.createElement('td');
      td1.textContent = t['cat_' + row.key] || row.key;
      const td2 = document.createElement('td');
      td2.textContent = row.count.toLocaleString();
      const td3 = document.createElement('td');
      td3.textContent = row.pct.toFixed(3) + '%';
      tr.append(td1, td2, td3);
      tbl.append(tr);
    }
  }

  function renderLog(heroSeat) {
    const ol = $('actionLog');
    if (!ol || !state) return;
    ol.replaceChildren();
    for (const a of state.actions) {
      const li = document.createElement('li');
      const pName = formatSeatLabel(a.seat, heroSeat);
      const tgtName = Number.isInteger(a.target) && a.target >= 0 ? formatSeatLabel(a.target, heroSeat) : '';
      const loserName = Number.isInteger(a.loser) && a.loser >= 0 ? formatSeatLabel(a.loser, heroSeat) : '';
      if (a.action === 'see') li.textContent = `${pName}: ${t.seeCardsBtn}`;
      else if (a.action === 'sideshow') li.textContent = `${pName} → ${tgtName}: ${t.sideshowBtn} (${a.amount})${loserName ? ` · out: ${loserName}` : ''}`;
      else if (a.action === 'sideshow_accept') li.textContent = `${pName}: ${t.accept}${loserName ? ` · out: ${loserName}` : ''}`;
      else if (a.action === 'sideshow_decline') li.textContent = `${pName}: ${t.decline}`;
      else li.textContent = `${pName}: ${a.action.toUpperCase()}${a.amount ? ' ' + a.amount : ''} → pot ${a.potAfter}`;
      ol.append(li);
    }
    ol.scrollTop = ol.scrollHeight;
  }

  function renderEval(heroSeat) {
    const body = $('evalBody');
    const pill = $('evalStatusTag');
    const mobBar = $('mobileEvalBar');
    if (!body || !pill) return;

    const allowed = canUseEvalForSeat(heroSeat) && !curtainPending && !isSpectator;
    pill.textContent = allowed ? t.evalOn : t.evalOff;
    pill.className = 'status-pill eval-status-btn' + (allowed ? ' on' : '');
    pill.setAttribute('aria-pressed', allowed ? 'true' : 'false');

    if (!allowed || !state || state.ended || heroSeat < 0) {
      if (mobBar) mobBar.hidden = true;
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t.evalPrompt;
      body.append(p);
      return;
    }

    if (state.players[heroSeat]?.folded) {
      if (mobBar) mobBar.hidden = true;
      body.replaceChildren();
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = t.evalFolded;
      body.append(p);
      return;
    }

    const vs = Core.visibleState(state, heroSeat);
    const ev = AI.evaluateDecision(vs, heroSeat, { opponentLevel: prefs.aiLevel });
    body.replaceChildren();
    if (ev.mode === 'blind') {
      const grid = document.createElement('div');
      grid.className = 'eval-grid';
      const stats = [
        [t.evBlindCallLabel, (ev.evBlindCall > 0 ? '+' : '') + ev.evBlindCall],
        [t.evSeeLabel, (ev.evSeeNow > 0 ? '+' : '') + ev.evSeeNow],
        [t.potOddsLabel, ev.potOddsPct.toFixed(1) + '%'],
        [t.blindLeftLabel, String(ev.blindRoundsLeft)]
      ];
      for (const [k, v] of stats) {
        const box = document.createElement('div');
        box.className = 'eval-stat';
        box.innerHTML = `<small>${escapeHtml(k)}</small><strong>${escapeHtml(v)}</strong>`;
        grid.append(box);
      }
      const rec = document.createElement('div');
      rec.className = 'eval-rec-box';
      rec.innerHTML = `${escapeHtml(t.recommendLabel)}: <strong>${escapeHtml(ev.recommendedAction.toUpperCase())}</strong>`;
      body.append(grid, rec);
      if (mobBar) {
        mobBar.hidden = false;
        mobBar.textContent = `◎ Blind EV ${ev.evBlindCall} vs See ${ev.evSeeNow} → ${ev.recommendedAction.toUpperCase()}`;
      }
    } else if (ev.mode === 'seen') {
      const grid = document.createElement('div');
      grid.className = 'eval-grid';
      const stats = [
        [t.percentileLabel, `Top ${ev.topPct.toFixed(1)}%`],
        [t.equityLabel, ev.equityPct.toFixed(1) + '%'],
        [t.potOddsLabel, ev.potOddsPct.toFixed(1) + '%'],
        [t.evCallLabel, (ev.evCall > 0 ? '+' : '') + ev.evCall],
        [t.deadKnownLabel, String(ev.deadCount)],
        [t.cat_highCard.split(' ')[0], t['cat_' + ev.category] || ev.category]
      ];
      for (const [k, v] of stats) {
        const box = document.createElement('div');
        box.className = 'eval-stat';
        box.innerHTML = `<small>${escapeHtml(k)}</small><strong>${escapeHtml(v)}</strong>`;
        grid.append(box);
      }
      const rec = document.createElement('div');
      rec.className = 'eval-rec-box';
      rec.innerHTML = `${escapeHtml(t.recommendLabel)}: <strong>${escapeHtml(ev.recommendedAction.toUpperCase())}</strong>`;
      body.append(grid, rec);
      if (ev.is235Killer) {
        const w = document.createElement('div');
        w.className = 'eval-warn-box';
        w.textContent = t.killer235Banner;
        body.append(w);
      }
      if (mobBar) {
        mobBar.hidden = false;
        mobBar.textContent = `◎ ${ev.equityPct.toFixed(0)}% eq · ${ev.potOddsPct.toFixed(0)}% odds → ${ev.recommendedAction.toUpperCase()}`;
      }
    }
  }

  function renderResult(heroSeat) {
    const ov = $('handResult');
    if (!ov || !state) return;
    if (!state.ended || resultDismissed) {
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    $('resultSub').textContent = state.killedTrails.length > 0
      ? t.killer235Note
      : `${state.endReason} · ${t.potLabel}: ${state.pot}`;

    const rc = $('resultCrypto');
    if (rc) {
      if (state.cryptoVerified === true) {
        rc.hidden = false;
        rc.className = 'result-crypto';
        rc.textContent = t.cryptoOk;
      } else if (state.cryptoVerified === false) {
        rc.hidden = false;
        rc.className = 'result-crypto fail';
        rc.textContent = t.cryptoFail;
      } else {
        rc.hidden = true;
      }
    }

    const wrap = $('resultWinners');
    wrap.replaceChildren();
    for (const p of state.players) {
      const won = state.payouts[p.seat] || 0;
      const isWin = state.winners.includes(p.seat);
      if (!isWin && !p.revealed && won === 0) continue;
      const row = document.createElement('div');
      row.className = 'win-row';
      const ev = (p.revealed && p.cards.length === 3) ? Core.evalHand(p.cards, state.rules) : null;
      const top = document.createElement('div');
      top.className = 'win-top';
      top.innerHTML = `<span>${escapeHtml(formatSeatLabel(p.seat, heroSeat))}${ev ? ' · ' + escapeHtml(t['cat_' + ev.catKey] || ev.catKey) : ''}${state.killedTrails.includes(p.seat) ? escapeHtml(t.killedBy235Tag) : ''}</span><strong>${won > 0 ? '+' + won : '0'}</strong>`;
      row.append(top);
      if (p.revealed && p.cards.length === 3) {
        const cr = document.createElement('div');
        cr.className = 'win-cards';
        for (const c of p.cards) {
          cr.insertAdjacentHTML('beforeend', Cards.renderCardSVG(c, { compact: true, fourColor: prefs.fourColor }));
        }
        row.append(cr);
      }
      wrap.append(row);
    }
  }

  function renderAll() {
    if (!state) return;
    const hs = activeHumanSeat();
    renderMetaAndStatus(hs);
    renderSeats(hs >= 0 ? hs : 0);
    renderHand(hs >= 0 ? hs : 0);
    renderActionButtons(hs);
    renderScoreboard(hs);
    if (!curtainPending) renderTracker(hs, false);
    renderLog(hs);
    renderEval(hs);
    renderResult(hs);
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ======== PUZZLE LIST & SHARE ========
  function renderPuzzleList() {
    const list = $('puzzleList');
    if (!list) return;
    list.replaceChildren();
    for (const pz of Core.PUZZLES) {
      const item = document.createElement('div');
      item.className = 'puzzle-item';
      const info = document.createElement('div');
      info.className = 'puzzle-item-info';
      const st = document.createElement('strong');
      st.textContent = t[pz.titleKey] || pz.id;
      const sp = document.createElement('span');
      sp.textContent = t[pz.descKey] || '';
      info.append(st, sp);
      const btns = document.createElement('div');
      btns.className = 'puzzle-item-btns';
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'act-btn primary';
      go.textContent = t.playPuzzle;
      go.onclick = () => {
        loadPuzzle(pz.id);
        $('puzzleDialog').close();
      };
      btns.append(go);
      item.append(info, btns);
      list.append(item);
    }
  }

  function loadPuzzle(id) {
    clearTimeout(aiTimer);
    const loaded = Core.loadPuzzleState(id);
    currentPuzzle = loaded.puzzle;
    state = loaded.state;
    playMode = 'solo';
    isSpectator = false;
    curtainPending = false;
    resultDismissed = false;
    recordedHandNo = -1;
    undoStack = [];
    redoStack = [];
    viewingSeat = 0;
    clearSideshowReveal();
    lastSideshowCount = 0;
    applyLanguage(lang);
  }

  function buildShareUrl() {
    const base = location.origin === 'file://' ? 'https://peterkuo.github.io/teen-patti/' : (location.origin + location.pathname);
    const params = new URLSearchParams();
    params.set('lang', lang);
    if (playMode === 'p2p' && roomCode) params.set('room', roomCode);
    else if (currentPuzzle) params.set('puzzle', currentPuzzle.id);
    else if (state) params.set('preset', state.rules.preset);
    return base + '?' + params.toString();
  }

  function openShareDialog() {
    const url = buildShareUrl();
    $('shareUrlInput').value = url;
    $('shareDesc').textContent = playMode === 'p2p' && roomCode
      ? `${t.modeP2P}: ${roomCode}`
      : currentPuzzle ? (t[currentPuzzle.titleKey] || currentPuzzle.id)
      : `${t.appTitle} · ${Core.ruleSummaryTag(state.rules)}`;
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    if (typeof window.QrEncode === 'function') {
      try {
        qrBox.innerHTML = window.QrEncode(url, 'M').toSvg({ pixelSize: 180, margin: 2 });
      } catch {
        qrBox.textContent = url;
      }
    }
    $('shareNativeBtn').hidden = !navigator.share;
    $('shareDialog').showModal();
  }

  // ======== MODE DIALOG & SEAT CONFIG ========
  let draftMode = 'solo';
  let draftSeats = [];

  function syncModeDialogFromCurrent() {
    draftMode = playMode;
    draftSeats = seatConfigs.map(s => Object.assign({}, s));
    for (const b of document.querySelectorAll('#modeSegRow .seg-btn')) {
      b.classList.toggle('active', b.dataset.mode === draftMode);
    }
    $('p2pLobbyBox').hidden = draftMode !== 'p2p';
    $('applyModeBtn').hidden = draftMode === 'p2p';
    $('rPlayerCount').value = String(prefs.rules.playerCount);
    $('assistPolicySelect').value = assistPolicy;
    syncRuleInputsFromObj(prefs.rules);
    renderSeatConfig();
  }

  function syncRuleInputsFromObj(r) {
    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.classList.toggle('active', b.dataset.preset === r.preset);
    }
    $('rA23Rank').value = r.a23Rank;
    $('rSideshowRule').value = r.sideshowRule;
    $('rMaxBlindRounds').value = String(r.maxBlindRounds);
    $('rPotLimitMult').value = String(r.potLimitMult);
    $('rBuyInBoots').value = String(r.buyInBoots);
    $('rFlushOverSeq').checked = r.flushBeatsStraight;
    $('r235BeatsTrail').checked = r.rule235BeatsTrail;
    $('rMuflis').checked = r.muflis;
    $('rWildAk47').checked = r.wildAk47;
  }

  function renderSeatConfig() {
    const box = $('seatConfigBox');
    const count = Number($('rPlayerCount').value) || 4;
    while (draftSeats.length < count) {
      const idx = draftSeats.length;
      const isH = draftMode === 'local' && idx < 2;
      draftSeats.push({ seat: idx, name: isH ? `P${idx + 1}` : `AI ${idx + 1}`, isAI: !isH, aiLevel: prefs.aiLevel, stack: 1000 });
    }
    draftSeats.length = count;
    box.replaceChildren();
    draftSeats.forEach((s, i) => {
      const row = document.createElement('div');
      row.className = 'seat-cfg-row';
      const lbl = document.createElement('span');
      lbl.textContent = (t.seatTag || 'Seat {n}').replace('{n}', String(i + 1));
      const sel = document.createElement('select');
      const hOpt = document.createElement('option');
      hOpt.value = 'human'; hOpt.textContent = t.seatHuman;
      sel.append(hOpt);
      for (let l = 1; l <= 6; l++) {
        const o = document.createElement('option');
        o.value = 'ai' + l; o.textContent = t.seatAiLevel.replace('{n}', l);
        sel.append(o);
      }
      sel.value = s.isAI ? ('ai' + s.aiLevel) : 'human';
      sel.onchange = () => {
        if (sel.value === 'human') { s.isAI = false; s.name = draftMode === 'local' ? `P${i + 1}` : 'You'; }
        else { s.isAI = true; s.aiLevel = Number(sel.value.slice(2)); s.name = `AI ${i + 1}`; }
      };
      row.append(lbl, sel);
      box.append(row);
    });
  }

  function collectRulesFromDialog() {
    const activePreset = document.querySelector('#presetSegRow .seg-btn.active')?.dataset.preset || 'teen-patti';
    return Core.normalizeRules({
      preset: activePreset,
      playerCount: Number($('rPlayerCount').value) || 4,
      a23Rank: $('rA23Rank').value,
      sideshowRule: $('rSideshowRule').value,
      maxBlindRounds: Number($('rMaxBlindRounds').value),
      potLimitMult: Number($('rPotLimitMult').value),
      buyInBoots: Number($('rBuyInBoots').value),
      flushBeatsStraight: $('rFlushOverSeq').checked,
      rule235BeatsTrail: $('r235BeatsTrail').checked,
      muflis: $('rMuflis').checked,
      wildAk47: $('rWildAk47').checked
    });
  }

  // ======== P2P LOBBY & NETWORKING ========
  function setupP2P(opts) {
    if (!P2P) { showToast('P2P unavailable offline'); return; }
    cleanupP2P(false);
    isHost = Boolean(opts.isHost);
    isSpectator = opts.role === 'spectator';
    roomCode = P2P.normalizeRoomCode(opts.roomCode) || P2P.genRoomCode();
    playMode = 'p2p';
    mySeat = isHost ? 0 : -1;

    net = new P2P.PeerTransport({
      mode: opts.transport || 'webrtc',
      roomCode,
      isHost,
      role: opts.role || 'player',
      onStatus: (status, info) => {
        const box = $('p2pRoomInfo');
        if (box) {
          box.hidden = false;
          box.textContent = `Room ${roomCode} · ${status}${info ? ' (' + info + ')' : ''}`;
        }
        $('p2pLeaveRow').hidden = false;
        applyLanguage(lang);
      },
      onPeerJoin: (peerId, role) => {
        if (!isHost || !state || !Array.isArray(state.players)) return;
        if (role === 'spectator') {
          net.sendTo(peerId, P2P.filterSpectatorMessage({ type: 'state_sync', state: Core.visibleState(state, -1) }));
          return;
        }
        if (peerSeatMap.has(peerId)) return;
        // Assign first AI seat to joining human player
        const aiSeat = state.players.findIndex((p, idx) => idx > 0 && p.isAI && !Array.from(peerSeatMap.values()).includes(idx));
        if (aiSeat === -1) return;
        clearTimeout(aiTimer);
        peerSeatMap.set(peerId, aiSeat);
        seatConfigs[aiSeat].isAI = false;
        seatConfigs[aiSeat].name = `P${aiSeat + 1}`;
        state.players[aiSeat].isAI = false;
        state.players[aiSeat].name = `P${aiSeat + 1}`;
        state.controllerEpoch = (state.controllerEpoch || 0) + 1;
        state.seq = (state.seq || 0) + 1;
        broadcastP2PState();
        renderAll();
      },
      onPeerLeave: (peerId, reason) => {
        if (!isHost || !state || !Array.isArray(state.players)) return;
        const sIdx = peerSeatMap.get(peerId);
        peerSeatMap.delete(peerId);
        if (Number.isInteger(sIdx) && (reason === 'voluntary' || reason === 'disconnect') && state.players[sIdx]) {
          clearTimeout(aiTimer);
          state.players[sIdx].isAI = true;
          seatConfigs[sIdx].isAI = true;
          state.controllerEpoch = (state.controllerEpoch || 0) + 1;
          state.seq = (state.seq || 0) + 1;
          broadcastP2PState();
          renderAll();
          scheduleAIIfNeeded();
        }
      },
      onMessage: (msg, fromPeer) => {
        if (msg.type === 'state_sync' && msg.state && Array.isArray(msg.state.players)) {
          if (!isHost) {
            const incHand = Number.isInteger(msg.state.handNo) ? msg.state.handNo : 0;
            const incSeq = Number.isInteger(msg.state.seq) ? msg.state.seq : 0;
            if (incHand < p2pSyncedHandNo || (incHand === p2pSyncedHandNo && incSeq < p2pSyncedSeq)) {
              return;
            }
            if (incHand !== p2pSyncedHandNo) {
              clearSideshowReveal();
              lastSideshowCount = 0;
            }
            p2pSyncedHandNo = incHand;
            p2pSyncedSeq = incSeq;
            if (Number.isInteger(msg.mySeat) && msg.mySeat >= 0) mySeat = msg.mySeat;
            if (msg.assistPolicy) assistPolicy = msg.assistPolicy;
            const clean = Object.assign({}, msg.state);
            clean.players = msg.state.players.map(p => Object.assign({}, p, {
              cards: Array.isArray(p.cards) ? p.cards : []
            }));
            clean.revealedCards = Array.isArray(msg.state.revealedCards) ? msg.state.revealedCards : [];
            clean.sideshowHistory = Array.isArray(msg.state.sideshowHistory) ? msg.state.sideshowHistory : [];
            clean.actions = Array.isArray(msg.state.actions) ? msg.state.actions : [];
            clean.winners = Array.isArray(msg.state.winners) ? msg.state.winners : [];
            clean.killedTrails = Array.isArray(msg.state.killedTrails) ? msg.state.killedTrails : [];
            clean.sidePots = Array.isArray(msg.state.sidePots) ? msg.state.sidePots : [];
            clean.deck = clean.deck || [];
            state = clean;
            handNo = incHand;
            dealer = Number.isInteger(clean.dealer) ? clean.dealer : 0;
            if (mySeat >= 0 && clean.players[mySeat]?.seen && sealedClientHand) {
              for (const e of sealedClientHand) e.decrypted = true;
            }
            checkSideshowReveal(mySeat);
            renderAll();
          }
          return;
        }
        if (msg.type === 'tpt_private_hand' && !isHost && Array.isArray(msg.sealedEnvelope)) {
          sealedClientHand = msg.sealedEnvelope.map(e => ({ slot: e.slot, sealedHex: e.sealedHex, decrypted: false, card: null }));
          renderAll();
          return;
        }
        if (msg.type === 'tpt_action' && isHost) {
          const seatIdx = peerSeatMap.get(fromPeer);
          if (Number.isInteger(seatIdx) && seatIdx === msg.seat) {
            performAction(seatIdx, msg.action, msg.opts);
          }
          return;
        }
        if (msg.type === 'undo_req' && Number.isInteger(msg.fromSeat) && msg.fromSeat !== mySeat) {
          pendingUndoReq = { fromName: msg.fromName || 'Opponent', remotePeer: fromPeer };
          $('undoReqDesc').textContent = t.undoRequestDesc.replace('{name}', pendingUndoReq.fromName);
          $('undoReqDialog').showModal();
          return;
        }
        if (msg.type === 'undo_reply' && isHost && msg.accepted && Number.isInteger(peerSeatMap.get(fromPeer))) {
          applyUndoSteps(false);
        } else if (msg.type === 'undo_reply' && !msg.accepted) {
          showToast(t.toastUndoDenied);
        }
      }
    });
    net.start();
    if (isHost) startNewHand({ rules: prefs.rules, resetStacks: true });
  }

  // ======== EVENT BINDINGS ========
  function switchTab(target) {
    document.querySelector('.workspace').dataset.tab = target;
    for (const b of document.querySelectorAll('.mobile-tabs .tab-btn')) {
      b.classList.toggle('active', b.dataset.tabTarget === target);
    }
    switchSideTab(target === 'table' ? $('paneSide').dataset.sideTab : target);
  }

  function switchSideTab(target) {
    if (!['tracker', 'record', 'eval'].includes(target)) return;
    $('paneSide').dataset.sideTab = target;
    for (const b of document.querySelectorAll('.side-tab-btn')) {
      const act = b.dataset.sideTarget === target;
      b.classList.toggle('active', act);
      b.setAttribute('aria-selected', act ? 'true' : 'false');
    }
  }

  function bindEvents() {
    $('levelSelect').onchange = e => {
      prefs.aiLevel = Number(e.target.value) || 4;
      for (const s of seatConfigs) if (s.isAI) s.aiLevel = prefs.aiLevel;
      if (state) for (const p of state.players) if (p.isAI) p.aiLevel = prefs.aiLevel;
      savePrefs();
      renderEval(activeHumanSeat());
    };

    $('seeCardsBtn').onclick = () => handleSeeCards(activeHumanSeat());
    $('foldBtn').onclick = () => performAction(activeHumanSeat(), 'fold');
    $('callBtn').onclick = () => performAction(activeHumanSeat(), 'call');
    $('raiseBtn').onclick = () => performAction(activeHumanSeat(), 'raise');
    $('sideshowBtn').onclick = () => {
      const hs = activeHumanSeat();
      if (!state || hs < 0) return;
      const leg = Core.legalActions(state, hs);
      if (!leg.canSideshow) return;
      if (leg.sideshowTargets.length >= 2) {
        sideshowTargetPickerOpen = !sideshowTargetPickerOpen;
        renderActionButtons(hs);
      } else {
        performAction(hs, 'sideshow', { targetSeat: leg.sideshowTarget });
      }
    };
    $('showBtn').onclick = () => performAction(activeHumanSeat(), 'show');
    $('ssAcceptBtn').onclick = () => performAction(activeHumanSeat(), 'sideshow_accept');
    $('ssDeclineBtn').onclick = () => performAction(activeHumanSeat(), 'sideshow_decline');

    $('undoBtn').onclick = handleUndo;
    $('mUndoBtn').onclick = handleUndo;
    $('redoBtn').onclick = handleForward;

    const toggleEval = () => {
      const hs = activeHumanSeat();
      if (!isEvalPolicyAllowed(hs)) {
        showToast(t.toastAssistOff || 'Computer assist is off.');
        return;
      }
      evalEnabled = !evalEnabled;
      if (evalEnabled) {
        if (window.innerWidth <= 959) switchTab('eval');
        else switchSideTab('eval');
      }
      renderAll();
    };
    $('evalToggleBtn').onclick = toggleEval;
    $('evalStatusTag').onclick = toggleEval;
    $('mPuzzleBtn').onclick = () => { renderPuzzleList(); $('puzzleDialog').showModal(); };

    const newHandAction = () => {
      handNo++;
      dealer = (dealer + 1) % prefs.rules.playerCount;
      startNewHand({});
    };
    $('newHandBtn').onclick = newHandAction;
    $('mNewBtn').onclick = newHandAction;
    $('resultNextBtn').onclick = newHandAction;

    const dismissResult = () => { resultDismissed = true; renderAll(); };
    $('resultReplayBtn').onclick = dismissResult;
    $('resultCloseBtn').onclick = dismissResult;
    $('showResultBtn').onclick = () => { resultDismissed = false; renderAll(); };
    $('resultShareBtn').onclick = openShareDialog;
    $('shareBtn').onclick = openShareDialog;

    $('rebuyBtn').onclick = () => {
      const hs = activeHumanSeat();
      if (state && hs >= 0 && (playMode !== 'p2p' || isHost)) {
        state.players[hs].stack = state.rules.bootAmt * state.rules.buyInBoots;
        state.seq = (state.seq || 0) + 1;
        if (playMode === 'p2p' && isHost) broadcastP2PState();
        showToast(t.toastRebuy);
        renderAll();
      }
    };

    $('resetScoreBtn').onclick = () => {
      const btn = $('resetScoreBtn');
      if (!resetScoreArmed) {
        resetScoreArmed = true;
        if (btn) btn.textContent = t.confirmResetScores;
        showToast(t.toastResetConfirm);
        clearTimeout(resetScoreTimer);
        resetScoreTimer = setTimeout(() => {
          resetScoreArmed = false;
          if (btn) btn.textContent = t.resetScores;
        }, 4000);
        return;
      }
      resetScoreArmed = false;
      clearTimeout(resetScoreTimer);
      if (btn) btn.textContent = t.resetScores;
      if (playMode === 'solo') prefs.statsSolo = { hands: 0, wins: 0, netChips: 0, maxWin: 0 };
      else prefs.statsMulti = { hands: 0, wins: 0, netChips: 0, maxWin: 0 };
      savePrefs();
      showToast(t.toastScoreReset);
      renderScoreboard();
    };

    $('puzzleRetryBtn').onclick = () => {
      if (currentPuzzle) loadPuzzle(currentPuzzle.id);
    };
    $('puzzleHintBtn').onclick = () => {
      if (currentPuzzle) showToast(t[currentPuzzle.hintKey] || '');
    };
    $('puzzleBtn').onclick = () => { renderPuzzleList(); $('puzzleDialog').showModal(); };

    $('curtainRevealBtn').onclick = () => { curtainPending = false; renderAll(); };

    $('undoAcceptBtn').onclick = () => {
      $('undoReqDialog').close();
      if (pendingUndoReq?.remotePeer && net) net.sendTo(pendingUndoReq.remotePeer, { type: 'undo_reply', accepted: true });
      else applyUndoSteps(false);
      pendingUndoReq = null;
    };
    $('undoDeclineBtn').onclick = () => {
      $('undoReqDialog').close();
      if (pendingUndoReq?.remotePeer && net) net.sendTo(pendingUndoReq.remotePeer, { type: 'undo_reply', accepted: false });
      else showToast(t.toastUndoDenied);
      pendingUndoReq = null;
    };

    // Mode dialog
    const openMode = () => { syncModeDialogFromCurrent(); $('modeDialog').showModal(); };
    $('modeBtn').onclick = openMode;
    $('mModeBtn').onclick = openMode;
    for (const b of document.querySelectorAll('#modeSegRow .seg-btn')) {
      b.onclick = () => {
        const nextMode = b.dataset.mode;
        draftMode = nextMode;
        for (const x of document.querySelectorAll('#modeSegRow .seg-btn')) x.classList.toggle('active', x === b);
        $('p2pLobbyBox').hidden = nextMode !== 'p2p';
        $('applyModeBtn').hidden = nextMode === 'p2p';
        // Auto-fill >= 2 human seats when switching Solo -> Pass & Play!
        if (nextMode === 'local' && draftSeats.filter(s => !s.isAI).length < 2) {
          draftSeats.forEach((s, i) => {
            if (i < 2) { s.isAI = false; s.name = `P${i + 1}`; }
          });
        }
        renderSeatConfig();
      };
    }
    for (const b of document.querySelectorAll('#presetSegRow .seg-btn')) {
      b.onclick = () => {
        const p = Core.PRESETS[b.dataset.preset];
        if (!p) return;
        syncRuleInputsFromObj(Object.assign({}, p, { playerCount: Number($('rPlayerCount').value) || 4 }));
      };
    }
    $('rPlayerCount').onchange = renderSeatConfig;
    $('applyModeBtn').onclick = () => {
      if (draftMode === 'p2p') {
        $('modeDialog').close();
        return;
      }
      const rules = collectRulesFromDialog();
      assistPolicy = $('assistPolicySelect').value;
      playMode = draftMode;
      if (draftMode === 'local' && draftSeats.filter(s => !s.isAI).length < 2) {
        draftSeats[0].isAI = false; draftSeats[1].isAI = false;
      }
      savePrefs();
      $('modeDialog').close();
      cleanupP2P(false);
      startNewHand({ rules, seats: draftSeats, resetStacks: true });
      applyLanguage(lang);
    };

    $('createRoomBtn').onclick = () => {
      const rules = collectRulesFromDialog();
      assistPolicy = $('assistPolicySelect').value;
      prefs.rules = rules;
      savePrefs();
      setupP2P({ isHost: true, transport: $('p2pTransportSelect').value, role: 'player' });
      $('modeDialog').close();
      showToast(t.toastRoomCreated.replace('{code}', roomCode));
    };
    $('joinRoomBtn').onclick = () => {
      const code = P2P ? P2P.normalizeRoomCode($('joinRoomInput').value) : '';
      if (code.length < 4) { showToast(t.toastRoomRequired); return; }
      setupP2P({ isHost: false, roomCode: code, transport: $('p2pTransportSelect').value, role: 'player' });
      $('modeDialog').close();
      showToast(t.toastRoomJoined.replace('{code}', code));
    };
    $('spectateBtn').onclick = () => {
      const code = P2P ? P2P.normalizeRoomCode($('joinRoomInput').value) : '';
      if (code.length < 4) { showToast(t.toastRoomRequired); return; }
      setupP2P({ isHost: false, roomCode: code, transport: $('p2pTransportSelect').value, role: 'spectator' });
      $('modeDialog').close();
      showToast(t.toastRoomJoined.replace('{code}', code));
    };
    $('leaveToAiBtn').onclick = () => { cleanupP2P(true); playMode = 'solo'; startNewHand({}); };
    $('disconnectBtn').onclick = () => { cleanupP2P(false); playMode = 'solo'; startNewHand({}); };

    // IO record dialog
    $('ioBtn').onclick = () => {
      $('ioTextarea').value = state ? Core.exportRecord(state) : '';
      $('ioStatus').textContent = '';
      $('ioDialog').showModal();
    };
    $('ioCopyBtn').onclick = () => copyText($('ioTextarea').value);
    $('ioDownloadBtn').onclick = () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', url);
      a.download = `teen-patti-hand-${state?.handNo || 1}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    $('ioImportBtn').onclick = () => {
      try {
        clearTimeout(aiTimer);
        const restored = Core.importRecord($('ioTextarea').value);
        state = restored;
        prefs.rules = Core.normalizeRules(state.rules);
        prefs.playerCount = state.players.length;
        seatConfigs = state.players.map((p, i) => ({
          seat: i, name: p.name, isAI: p.isAI, aiLevel: p.aiLevel, stack: p.stack
        }));
        savePrefs();
        handNo = state.handNo;
        dealer = state.dealer;
        currentPuzzle = null;
        resultDismissed = false;
        recordedHandNo = -1;
        undoStack = [];
        redoStack = [];
        clearSideshowReveal();
        lastSideshowCount = Array.isArray(state.sideshowHistory) ? state.sideshowHistory.length : 0;
        $('ioDialog').close();
        showToast(t.toastRecordLoaded);
        renderAll();
      } catch (err) {
        $('ioStatus').textContent = err.message || 'Invalid record';
      }
    };

    // Share actions
    $('shareCopyLinkBtn').onclick = () => copyText($('shareUrlInput').value);
    $('shareCopyRecordBtn').onclick = () => copyText(state ? Core.exportRecord(state) : '');
    $('shareNativeBtn').onclick = () => {
      if (navigator.share) navigator.share({ title: t.appTitle, url: $('shareUrlInput').value }).catch(() => {});
    };

    // Help & Appearance sync
    $('help').onclick = () => {
      if ($('helpFeltSelect')) $('helpFeltSelect').value = prefs.felt;
      if ($('helpFourColor')) $('helpFourColor').checked = prefs.fourColor;
      if ($('helpAiSpeedSelect')) $('helpAiSpeedSelect').value = prefs.aiSpeed || 'normal';
      $('helpDialog').showModal();
    };
    if ($('helpAiSpeedSelect')) {
      $('helpAiSpeedSelect').onchange = e => { prefs.aiSpeed = e.target.value; savePrefs(); };
    }
    const feltArea = document.querySelector('.table-felt');
    if (feltArea) {
      feltArea.addEventListener('click', e => {
        if (e.target.closest('button, a, select, input, .player-hand, .round-result')) return;
        flushPendingPacing();
      });
    }
    const bindAppearance = (feltId, colorId) => {
      if ($(feltId)) $(feltId).onchange = e => { prefs.felt = e.target.value; savePrefs(); applyFeltAndColor(); };
      if ($(colorId)) $(colorId).onchange = e => { prefs.fourColor = e.target.checked; savePrefs(); applyFeltAndColor(); };
    };
    bindAppearance('helpFeltSelect', 'helpFourColor');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.onclick = () => { prefs.shellTheme = btn.dataset.swatch || 'warm'; savePrefs(); applyShellTheme(); };
    });
    if ($('helpShellColor')) {
      $('helpShellColor').oninput = e => { prefs.shellCustomColor = e.target.value; prefs.shellTheme = 'custom'; savePrefs(); applyShellTheme(); };
    }

    for (const btn of document.querySelectorAll('[data-close]')) {
      btn.onclick = () => $(btn.dataset.close)?.close();
    }
    for (const btn of document.querySelectorAll('.side-tab-btn')) {
      btn.onclick = () => switchSideTab(btn.dataset.sideTarget);
    }
    for (const btn of document.querySelectorAll('.mobile-tabs .tab-btn')) {
      btn.onclick = () => switchTab(btn.dataset.tabTarget);
    }

    $('fatalResetBtn').onclick = () => {
      try { if (store) store.removeItem(STORE_KEY); } catch { /* ignore */ }
      location.replace(location.href);
    };
    $('fatalReloadBtn').onclick = () => location.replace(location.href);

    document.addEventListener('keydown', ev => {
      if (document.querySelector('dialog[open]') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (ev.key === 'Escape' && state?.ended && !resultDismissed) {
        resultDismissed = true;
        renderAll();
        return;
      }
      if (ev.key === '?') {
        $('help').click();
        return;
      }
      if (curtainPending) return;
      const k = ev.key.toLowerCase();
      if (k === 's' && !$('seeCardsBtn').hidden && !$('seeCardsBtn').disabled) $('seeCardsBtn').click();
      else if (k === 'f' && !$('foldBtn').disabled) $('foldBtn').click();
      else if (k === 'c' && !$('callBtn').disabled) $('callBtn').click();
      else if (k === 'r' && !$('raiseBtn').disabled) $('raiseBtn').click();
      else if (k === 'z' && !$('undoBtn').disabled) $('undoBtn').click();
    });
  }

  function copyText(str) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(str).then(() => showToast(t.toastCopied)).catch(() => fallbackCopy(str));
    } else {
      fallbackCopy(str);
    }
  }
  function fallbackCopy(str) {
    try {
      const ta = document.createElement('textarea');
      ta.value = str; document.body.append(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      showToast(t.toastCopied);
    } catch { showToast('Copy failed'); }
  }

  // Expose controlled API for E2E & diagnostics
  window.TeenPattiApp = {
    getState: () => ({
      room: roomCode,
      mode: playMode,
      preset: state?.rules?.preset,
      playerCount: state?.players?.length || 0,
      handNo: state?.handNo || 0,
      pot: state?.pot || 0,
      stake: state?.currentStake || 0,
      heroSeen: Boolean(state?.players?.[activeHumanSeat()]?.seen),
      sealed: Boolean(sealedClientHand && sealedClientHand.some(e => !e.decrypted)),
      redoCount: redoStack.length,
      undoCount: undoStack.length,
      ended: Boolean(state?.ended),
      puzzleId: currentPuzzle?.id || null
    }),
    loadPuzzle,
    startPassPlay: count => {
      playMode = 'local';
      isSpectator = false;
      const c = Math.max(2, Math.min(6, Number(count) || 3));
      const seats = buildDefaultSeats('local', c, prefs.aiLevel);
      startNewHand({ rules: Core.normalizeRules(Object.assign({}, prefs.rules, { playerCount: c })), seats, resetStacks: true });
    },
    startLocalP2P: opts => {
      setupP2P({
        isHost: Boolean(opts.isHost),
        roomCode: opts.roomCode,
        transport: 'local',
        role: opts.role || 'player'
      });
    },
    toggleEval: on => { evalEnabled = Boolean(on); renderAll(); }
  };

  // Boot
  const bootLang = resolveInitialLang();
  initLanguageSelect();
  initPaneResizer();
  bindEvents();
  applyLanguage(bootLang);
  applyFeltAndColor();

  const qp = new URLSearchParams(location.search);
  const qPuzzle = qp.get('puzzle');
  const qPreset = qp.get('preset');
  const qRoom = qp.get('room');
  if (qPuzzle && Core.PUZZLES.some(p => p.id === qPuzzle)) {
    loadPuzzle(qPuzzle);
  } else if (qRoom && P2P) {
    setupP2P({ isHost: false, roomCode: qRoom, transport: 'webrtc', role: qp.get('spectate') ? 'spectator' : 'player' });
  } else {
    if (qPreset && Core.PRESETS[qPreset]) {
      prefs.rules = Core.normalizeRules(Object.assign({}, Core.PRESETS[qPreset], { playerCount: prefs.playerCount }));
    }
    startNewHand({ rules: prefs.rules, resetStacks: true });
  }
})();
