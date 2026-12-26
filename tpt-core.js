/*
 * Teen Patti / Zha Jin Hua (3-Card Brag) core engine.
 * Dual-school rules: Indian Teen Patti (default) & Chinese Zha Jin Hua,
 * plus 2-3-5 beats Trail, Muflis (lowball reverse), and AK47 wildcards.
 * Pure JS, zero dependencies. MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const SUIT_CODES = ['C', 'D', 'H', 'S'];
  const SUIT_SYMBOLS = ['♣', '♦', '♥', '♠'];
  const FACE_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const HAND_CATEGORY_KEYS = ['highCard', 'pair', 'color', 'sequence', 'pureSequence', 'trail'];
  const TOTAL_3CARD_COMBOS = 22100; // C(52,3)

  // Exact combinatorial distribution across all 22,100 3-card hands in a 52-card deck.
  const HAND_ODDS_52 = [
    { key: 'trail', count: 52, pct: 0.235 },
    { key: 'pureSequence', count: 48, pct: 0.217 },
    { key: 'sequence', count: 720, pct: 3.258 },
    { key: 'color', count: 1096, pct: 4.959 },
    { key: 'pair', count: 3744, pct: 16.941 },
    { key: 'highCard', count: 16440, pct: 74.389 }
  ];

  const PRESETS = {
    'teen-patti': {
      preset: 'teen-patti',
      flushBeatsStraight: false,
      a23Rank: 'second',
      sideshowRule: 'voluntary',
      rule235BeatsTrail: false,
      muflis: false,
      wildAk47: false,
      maxBlindRounds: 4,
      potLimitMult: 128
    },
    zhajinhua: {
      preset: 'zhajinhua',
      flushBeatsStraight: true,
      a23Rank: 'lowest',
      sideshowRule: 'forced',
      rule235BeatsTrail: true,
      muflis: false,
      wildAk47: false,
      maxBlindRounds: 99,
      potLimitMult: 128
    },
    muflis: {
      preset: 'muflis',
      flushBeatsStraight: false,
      a23Rank: 'second',
      sideshowRule: 'voluntary',
      rule235BeatsTrail: false,
      muflis: true,
      wildAk47: false,
      maxBlindRounds: 4,
      potLimitMult: 128
    },
    ak47: {
      preset: 'ak47',
      flushBeatsStraight: false,
      a23Rank: 'second',
      sideshowRule: 'voluntary',
      rule235BeatsTrail: false,
      muflis: false,
      wildAk47: true,
      maxBlindRounds: 4,
      potLimitMult: 128
    }
  };

  function nz(x) { return Math.abs(x) < 1e-9 ? 0 : x; }
  function suitOf(id) { return (id / 13) | 0; }
  function faceOf(id) { return id % 13; }
  // A=14, 2=2 .. 13=K
  function rankValue(id) {
    const f = id % 13;
    return f === 0 ? 14 : f + 1;
  }
  function cardCode(id) {
    if (id < 0 || id > 51) return '??';
    return SUIT_CODES[suitOf(id)] + FACE_LABELS[faceOf(id)];
  }
  function parseCard(str) {
    if (typeof str !== 'string') return -1;
    let s = str.trim().toUpperCase().replace('♣', 'C').replace('♦', 'D').replace('♥', 'H').replace('♠', 'S');
    if (s.length < 2) return -1;
    if (s.length === 2) {
      if (s[1] === 'T' && SUIT_CODES.indexOf(s[0]) !== -1) s = s[0] + '10';
      else if (s[0] === 'T' && SUIT_CODES.indexOf(s[1]) !== -1) s = '10' + s[1];
    }
    const sc = SUIT_CODES.indexOf(s[0]);
    if (sc !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(1));
      if (f !== -1) return sc * 13 + f;
    }
    const scEnd = SUIT_CODES.indexOf(s[s.length - 1]);
    if (scEnd !== -1) {
      const f = FACE_LABELS.indexOf(s.slice(0, -1));
      if (f !== -1) return scEnd * 13 + f;
    }
    return -1;
  }

  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function standardDeck() {
    const d = new Array(52);
    for (let i = 0; i < 52; i++) d[i] = i;
    return d;
  }

  function shuffleDeck(deck, rng) {
    const a = deck.slice();
    const rand = rng || (() => {
      if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues) {
        const b = new Uint32Array(1);
        globalThis.crypto.getRandomValues(b);
        return b[0] / 4294967296;
      }
      return Math.random();
    });
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function normalizeRules(raw) {
    const input = raw || {};
    const pName = PRESETS[input.preset] ? input.preset : 'teen-patti';
    const base = PRESETS[pName];
    const pc = Number(input.playerCount);
    const playerCount = Number.isInteger(pc) ? Math.max(2, Math.min(6, pc)) : 4;
    const bootAmt = Number.isFinite(Number(input.bootAmt)) && Number(input.bootAmt) > 0 ? Math.round(Number(input.bootAmt)) : 10;
    const buyInBoots = [50, 100, 200].includes(Number(input.buyInBoots)) ? Number(input.buyInBoots) : 100;
    const maxBlindRounds = [2, 4, 6, 99].includes(Number(input.maxBlindRounds)) ? Number(input.maxBlindRounds) : base.maxBlindRounds;
    const potLimitMult = [0, 64, 128, 256].includes(Number(input.potLimitMult)) ? Number(input.potLimitMult) : base.potLimitMult;
    const flushBeatsStraight = typeof input.flushBeatsStraight === 'boolean' ? input.flushBeatsStraight : base.flushBeatsStraight;
    const a23Rank = (input.a23Rank === 'lowest' || input.a23Rank === 'second') ? input.a23Rank : base.a23Rank;
    const sideshowRule = (input.sideshowRule === 'forced' || input.sideshowRule === 'voluntary') ? input.sideshowRule : base.sideshowRule;
    const rule235BeatsTrail = typeof input.rule235BeatsTrail === 'boolean' ? input.rule235BeatsTrail : base.rule235BeatsTrail;
    const muflis = typeof input.muflis === 'boolean' ? input.muflis : base.muflis;
    const wildAk47 = typeof input.wildAk47 === 'boolean' ? input.wildAk47 : base.wildAk47;
    return {
      preset: pName,
      playerCount,
      bootAmt,
      buyInBoots,
      flushBeatsStraight,
      a23Rank,
      sideshowRule,
      rule235BeatsTrail,
      muflis,
      wildAk47,
      maxBlindRounds,
      potLimitMult
    };
  }

  function ruleSummaryTag(rules) {
    const r = normalizeRules(rules);
    if (r.muflis) return r.flushBeatsStraight ? 'Muflis ZJH' : 'Muflis TP';
    if (r.wildAk47) return 'AK47';
    if (r.flushBeatsStraight && r.a23Rank === 'lowest' && r.sideshowRule === 'forced') {
      return r.rule235BeatsTrail ? 'ZJH 235' : 'ZJH';
    }
    if (!r.flushBeatsStraight && r.a23Rank === 'second' && r.sideshowRule === 'voluntary') {
      return 'TP Classic';
    }
    return (r.flushBeatsStraight ? 'ZJH*' : 'TP*') + (r.rule235BeatsTrail ? ' 235' : '');
  }

  function isWildCard(id, rules) {
    if (!rules || !rules.wildAk47) return false;
    const r = rankValue(id);
    return r === 14 || r === 13 || r === 4 || r === 7;
  }

  function isNatural235Unsuited(cards) {
    if (!Array.isArray(cards) || cards.length !== 3) return false;
    const s0 = suitOf(cards[0]), s1 = suitOf(cards[1]), s2 = suitOf(cards[2]);
    if (s0 === s1 && s1 === s2) return false; // Suited 2-3-5 is Flush, not 2-3-5 unsuited killer!
    const rs = [rankValue(cards[0]), rankValue(cards[1]), rankValue(cards[2])].sort((a, b) => a - b);
    return rs[0] === 2 && rs[1] === 3 && rs[2] === 5;
  }

  // Exact collision-free straight ranking (strictly NO K-A-2 wrap-around!):
  //   'second' (Indian Teen Patti): A-K-Q=13, A-2-3=12, K-Q-J=11, Q-J-10=10, ..., 4-3-2=2
  //   'lowest' (Zha Jin Hua):       A-K-Q=13, K-Q-J=12, Q-J-10=11, ..., 4-3-2=3, A-2-3=1
  function calcStraightRank(r0, r1, r2, a23Rank) {
    // r0 >= r1 >= r2
    if (r0 === 14 && r1 === 3 && r2 === 2) {
      return a23Rank === 'lowest' ? 1 : 12;
    }
    if (r0 - r1 === 1 && r1 - r2 === 1) {
      if (a23Rank === 'lowest') return r0 - 1;
      return r0 === 14 ? 13 : r0 - 2;
    }
    return 0;
  }

  function evalNatural3(cards, rules) {
    const c0 = cards[0], c1 = cards[1], c2 = cards[2];
    const s0 = suitOf(c0), s1 = suitOf(c1), s2 = suitOf(c2);
    let r0 = rankValue(c0), r1 = rankValue(c1), r2 = rankValue(c2);
    // Sort descending: r0 >= r1 >= r2
    if (r0 < r1) { const t = r0; r0 = r1; r1 = t; }
    if (r1 < r2) { const t = r1; r1 = r2; r2 = t; }
    if (r0 < r1) { const t = r0; r0 = r1; r1 = t; }

    const isFlush = (s0 === s1 && s1 === s2);
    const isTrail = (r0 === r1 && r1 === r2);
    const a23Rank = (rules && rules.a23Rank === 'lowest') ? 'lowest' : 'second';
    const flushBeats = Boolean(rules && rules.flushBeatsStraight);
    const stRank = calcStraightRank(r0, r1, r2, a23Rank);
    const isStraight = stRank > 0;

    let catKey = 'highCard';
    let catRank = 0;
    let tieA = r0, tieB = r1, tieC = r2;

    if (isTrail) {
      catKey = 'trail';
      catRank = 5;
      tieA = r0; tieB = 0; tieC = 0;
    } else if (isFlush && isStraight) {
      catKey = 'pureSequence';
      catRank = 4;
      tieA = stRank; tieB = 0; tieC = 0;
    } else if (isStraight) {
      catKey = 'sequence';
      catRank = flushBeats ? 2 : 3;
      tieA = stRank; tieB = 0; tieC = 0;
    } else if (isFlush) {
      catKey = 'color';
      catRank = flushBeats ? 3 : 2;
      tieA = r0; tieB = r1; tieC = r2;
    } else if (r0 === r1) {
      catKey = 'pair';
      catRank = 1;
      tieA = r0; tieB = r2; tieC = 0;
    } else if (r1 === r2) {
      catKey = 'pair';
      catRank = 1;
      tieA = r1; tieB = r0; tieC = 0;
    } else {
      catKey = 'highCard';
      catRank = 0;
      tieA = r0; tieB = r1; tieC = r2;
    }

    const score = catRank * 100000 + tieA * 3000 + tieB * 200 + tieC;
    const is235 = !isFlush && r0 === 5 && r1 === 3 && r2 === 2;
    return {
      catKey,
      catRank,
      score,
      tieA,
      tieB,
      tieC,
      ranksDesc: [r0, r1, r2],
      isTrail,
      is235,
      isNatural235: is235,
      usedWild: false,
      bestCards: [c0, c1, c2]
    };
  }

  function evalHand(cards, rules) {
    if (!Array.isArray(cards) || cards.length !== 3) throw new Error('Hand must have 3 cards');
    const r = rules || PRESETS['teen-patti'];
    if (!r.wildAk47) {
      return evalNatural3(cards, r);
    }
    const wilds = [];
    const naturals = [];
    for (let i = 0; i < 3; i++) {
      if (isWildCard(cards[i], r)) wilds.push(cards[i]);
      else naturals.push(cards[i]);
    }
    if (wilds.length === 0) return evalNatural3(cards, r);

    const muflis = Boolean(r.muflis);
    if (wilds.length === 3) {
      // Max = AAA trail; Min (Muflis) = 2-3-5 unsuited high card (since 2-3-4 is a sequence!).
      const synth = muflis ? [1, 15, 4] : [0, 13, 26]; // [2C, 3D, 5C] vs [AC, AD, AH]
      const res = evalNatural3(synth, r);
      res.usedWild = true;
      res.isNatural235 = false;
      res.bestCards = synth;
      return res;
    }
    if (wilds.length === 2) {
      const nat = naturals[0];
      if (!muflis) {
        const face = faceOf(nat);
        const s0 = suitOf(nat);
        const synth = [nat, ((s0 + 1) % 4) * 13 + face, ((s0 + 2) % 4) * 13 + face];
        const res = evalNatural3(synth, r);
        res.usedWild = true;
        res.isNatural235 = false;
        res.bestCards = synth;
        return res;
      }
      // Muflis with 2 wilds: pick two low unsuited cards to minimize score (avoid pair/straight/flush).
      const lowPool = [1, 2, 4, 5, 14, 15, 17, 18, 27, 28, 30, 31];
      let best = null;
      for (let i = 0; i < lowPool.length; i++) {
        if (lowPool[i] === nat) continue;
        for (let j = i + 1; j < lowPool.length; j++) {
          if (lowPool[j] === nat) continue;
          const cand = evalNatural3([nat, lowPool[i], lowPool[j]], r);
          if (!best || cand.score < best.score) best = cand;
        }
      }
      best.usedWild = true;
      best.isNatural235 = false;
      return best;
    }
    // 1 wild + 2 naturals: enumerate all 52 replacements (excluding exact duplicates of natural cards)
    let best = null;
    for (let rep = 0; rep < 52; rep++) {
      if (rep === naturals[0] || rep === naturals[1]) continue;
      const cand = evalNatural3([naturals[0], naturals[1], rep], r);
      if (!best || (muflis ? cand.score < best.score : cand.score > best.score)) {
        best = cand;
      }
    }
    best.usedWild = true;
    best.isNatural235 = false;
    return best;
  }

  // Pairwise showdown comparison: returns >0 if A wins, <0 if B wins, 0 if tie.
  function compareHands(cardsA, cardsB, rules) {
    const r = rules || PRESETS['teen-patti'];
    const eA = evalHand(cardsA, r);
    const eB = evalHand(cardsB, r);
    if (r.muflis) {
      return eB.score - eA.score;
    }
    if (r.rule235BeatsTrail) {
      const a235 = !r.wildAk47 ? eA.is235 : (eA.isNatural235 && !eA.usedWild);
      const b235 = !r.wildAk47 ? eB.is235 : (eB.isNatural235 && !eB.usedWild);
      if (a235 && eB.isTrail) return 1;
      if (b235 && eA.isTrail) return -1;
    }
    return eA.score - eB.score;
  }

  // Multi-player showdown resolution handles the 235 > Trail > Pair > 235 cycle cleanly:
  // If any active seat holds a Trail AND another active seat holds natural unsuited 2-3-5
  // (when rule235BeatsTrail && !muflis), all Trails are eliminated by 2-3-5 before scoring!
  function resolveShowdownWinners(activeSeats, handsBySeat, rules) {
    const r = rules || PRESETS['teen-patti'];
    const evals = {};
    let hasTrail = false;
    let hasKiller235 = false;
    for (const s of activeSeats) {
      const ev = evalHand(handsBySeat[s], r);
      evals[s] = ev;
      if (ev.isTrail) hasTrail = true;
      const isKiller = !r.muflis && r.rule235BeatsTrail && (!r.wildAk47 ? ev.is235 : (ev.isNatural235 && !ev.usedWild));
      if (isKiller) hasKiller235 = true;
    }
    const killedTrails = [];
    let contenders = activeSeats.slice();
    if (!r.muflis && r.rule235BeatsTrail && hasTrail && hasKiller235) {
      const survivors = [];
      for (const s of contenders) {
        if (evals[s].isTrail) killedTrails.push(s);
        else survivors.push(s);
      }
      if (survivors.length > 0) contenders = survivors;
    }
    let bestScore = r.muflis ? Infinity : -Infinity;
    for (const s of contenders) {
      const sc = evals[s].score;
      if (r.muflis ? sc < bestScore : sc > bestScore) bestScore = sc;
    }
    const winners = contenders.filter(s => evals[s].score === bestScore);
    return { winners, evals, killedTrails, killer235Triggered: killedTrails.length > 0 };
  }

  // Precomputed 22,100-hand distribution cache (for instant O(1) percentile & O(1) base equity)
  const distCache = new Map();
  function getScoreDistribution(rules) {
    const r = normalizeRules(rules);
    const key = `${r.flushBeatsStraight ? 1 : 0}_${r.a23Rank}_${r.muflis ? 1 : 0}_${r.wildAk47 ? 1 : 0}`;
    if (distCache.has(key)) return distCache.get(key);
    const scores = new Int32Array(TOTAL_3CARD_COMBOS);
    let idx = 0;
    for (let a = 0; a < 50; a++) {
      for (let b = a + 1; b < 51; b++) {
        for (let c = b + 1; c < 52; c++) {
          scores[idx++] = evalHand([a, b, c], r).score;
        }
      }
    }
    scores.sort();
    distCache.set(key, scores);
    return scores;
  }

  function exactHandPercentile(cards, rules, deadCards) {
    const r = normalizeRules(rules);
    const myEv = evalHand(cards, r);
    const myScore = myEv.score;
    const dead = new Set(cards);
    if (Array.isArray(deadCards)) {
      for (const d of deadCards) if (d >= 0 && d < 52) dead.add(d);
    }

    // Fast path when no extra dead cards (or AK47 off -> exact C(49,3)=18,424 scan in <1ms)
    if (!r.wildAk47 && dead.size <= 3) {
      const dist = getScoreDistribution(r);
      let lo = 0, hi = dist.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (dist[mid] < myScore) lo = mid + 1;
        else hi = mid;
      }
      const lower = lo;
      let hi2 = dist.length;
      while (lo < hi2) {
        const mid = (lo + hi2) >> 1;
        if (dist[mid] <= myScore) lo = mid + 1;
        else hi2 = mid;
      }
      const ties = lo - lower;
      const winCount = r.muflis ? (dist.length - lo) : lower;
      // Approximate removing self only doesn't change 22,100 ratio noticeably, but still exact for ranking:
      const winPct = (winCount / dist.length) * 100;
      const tiePct = (ties / dist.length) * 100;
      const equity = (winCount + ties * 0.5) / dist.length;
      return {
        category: myEv.catKey,
        score: myScore,
        percentile: equity * 100,
        winVsRandom: equity,
        winPct,
        tiePct,
        topPct: Math.max(0.01, (1 - equity) * 100),
        combosChecked: dist.length
      };
    }

    // Exact scan over remaining deck (skipping hero cards + known dead cards)
    const avail = [];
    for (let i = 0; i < 52; i++) if (!dead.has(i)) avail.push(i);
    const n = avail.length;
    let total = 0, wins = 0, ties = 0;
    const myKiller235 = !r.muflis && r.rule235BeatsTrail && (!r.wildAk47 ? myEv.is235 : (myEv.isNatural235 && !myEv.usedWild));
    for (let i = 0; i < n - 2; i++) {
      for (let j = i + 1; j < n - 1; j++) {
        for (let k = j + 1; k < n; k++) {
          const opp = [avail[i], avail[j], avail[k]];
          let cmp;
          if (!r.wildAk47) {
            const evO = evalNatural3(opp, r);
            if (r.muflis) cmp = evO.score - myScore;
            else if (myKiller235 && evO.isTrail) cmp = 1;
            else if (r.rule235BeatsTrail && evO.is235 && myEv.isTrail) cmp = -1;
            else cmp = myScore - evO.score;
          } else {
            cmp = compareHands(cards, opp, r);
          }
          total++;
          if (cmp > 0) wins++;
          else if (cmp === 0) ties++;
        }
      }
    }
    const equity = total > 0 ? (wins + ties * 0.5) / total : 0.5;
    return {
      category: myEv.catKey,
      score: myScore,
      percentile: equity * 100,
      winVsRandom: equity,
      winPct: total > 0 ? (wins / total) * 100 : 50,
      tiePct: total > 0 ? (ties / total) * 100 : 0,
      topPct: Math.max(0.01, (1 - equity) * 100),
      combosChecked: total
    };
  }

  function cloneState(st) {
    return {
      rules: Object.assign({}, st.rules),
      handNo: st.handNo,
      dealer: st.dealer,
      deck: st.deck.slice(),
      pot: st.pot,
      currentStake: st.currentStake,
      turn: st.turn,
      ended: st.ended,
      endReason: st.endReason,
      puzzleId: st.puzzleId || null,
      cryptoVerified: st.cryptoVerified == null ? null : Boolean(st.cryptoVerified),
      seq: st.seq || 0,
      controllerEpoch: st.controllerEpoch || 0,
      processedReqIds: Array.isArray(st.processedReqIds) ? st.processedReqIds.slice() : [],
      pendingSideshow: st.pendingSideshow ? Object.assign({}, st.pendingSideshow) : null,
      players: st.players.map(p => ({
        seat: p.seat,
        name: p.name,
        isAI: Boolean(p.isAI),
        aiLevel: p.aiLevel,
        stack: p.stack,
        startStack: p.startStack,
        contributed: p.contributed,
        cards: p.cards.slice(),
        seen: Boolean(p.seen),
        folded: Boolean(p.folded),
        allIn: Boolean(p.allIn),
        blindRounds: p.blindRounds,
        lastAction: p.lastAction,
        activeInHand: Boolean(p.activeInHand),
        revealed: Boolean(p.revealed)
      })),
      sideshowHistory: st.sideshowHistory.map(h => ({
        from: h.from,
        target: h.target,
        loser: h.loser,
        declined: Boolean(h.declined),
        tied: Boolean(h.tied),
        amount: h.amount,
        cardsFrom: Array.isArray(h.cardsFrom) ? h.cardsFrom.slice() : null,
        cardsTarget: Array.isArray(h.cardsTarget) ? h.cardsTarget.slice() : null
      })),
      actions: st.actions.map(a => Object.assign({}, a)),
      winners: st.winners.slice(),
      killedTrails: st.killedTrails.slice(),
      payouts: Object.assign({}, st.payouts),
      sidePots: st.sidePots.map(sp => ({ amount: sp.amount, eligible: sp.eligible.slice() }))
    };
  }

  function activeSeatsOf(st) {
    const out = [];
    for (const p of st.players) {
      if (p.activeInHand && !p.folded) out.push(p.seat);
    }
    return out;
  }

  function nextActiveSeat(st, fromSeat) {
    const n = st.players.length;
    for (let step = 1; step <= n; step++) {
      const s = (fromSeat + step) % n;
      const p = st.players[s];
      if (p.activeInHand && !p.folded && !p.allIn) return s;
    }
    return -1;
  }

  function nextNonFoldedSeat(st, fromSeat) {
    const n = st.players.length;
    for (let step = 1; step <= n; step++) {
      const s = (fromSeat + step) % n;
      const p = st.players[s];
      if (p.activeInHand && !p.folded) return s;
    }
    return -1;
  }

  function prevNonFoldedSeat(st, fromSeat) {
    const n = st.players.length;
    for (let step = 1; step <= n; step++) {
      const s = (fromSeat - step + n) % n;
      const p = st.players[s];
      if (p.activeInHand && !p.folded) return s;
    }
    return -1;
  }

  function potLimitOf(rules) {
    return rules.potLimitMult > 0 ? rules.bootAmt * rules.potLimitMult : 0;
  }

  function callAmtOf(st, seat) {
    const p = st.players[seat];
    return p.seen ? st.currentStake * 2 : st.currentStake;
  }

  function raiseAmtOf(st, seat) {
    const p = st.players[seat];
    return p.seen ? st.currentStake * 4 : st.currentStake * 2;
  }

  function buildSidePots(players) {
    const levels = Array.from(new Set(
      players.filter(p => p.contributed > 0 && p.activeInHand && !p.folded).map(p => p.contributed)
    )).sort((a, b) => a - b);

    const maxCont = players.reduce((m, p) => Math.max(m, p.contributed), 0);
    if (levels.length === 0 || levels[levels.length - 1] < maxCont) {
      levels.push(maxCont);
    }

    const pots = [];
    let prev = 0;
    for (const lvl of levels) {
      if (lvl <= prev) continue;
      let amt = 0;
      const eligible = [];
      for (const p of players) {
        const take = Math.max(0, Math.min(p.contributed, lvl) - prev);
        amt += take;
        if (p.activeInHand && !p.folded && p.contributed >= lvl) eligible.push(p.seat);
      }
      if (amt > 0) {
        if (eligible.length === 0 && pots.length > 0) {
          pots[pots.length - 1].amount += amt;
        } else {
          pots.push({ amount: amt, eligible });
        }
      }
      prev = lvl;
    }
    return pots;
  }

  function settleHand(st, reason, revealAll) {
    st.ended = true;
    st.endReason = reason;
    st.pendingSideshow = null;
    st.turn = -1;
    const active = activeSeatsOf(st);
    const payouts = {};
    for (const p of st.players) payouts[p.seat] = 0;
    st.killedTrails = [];
    st.sidePots = [];

    if (active.length === 1) {
      const winSeat = active[0];
      payouts[winSeat] = st.pot;
      st.players[winSeat].stack += st.pot;
      st.winners = [winSeat];
      st.sidePots = [{ amount: st.pot, eligible: [winSeat] }];
      if (revealAll) {
        for (const s of active) st.players[s].revealed = true;
      }
    } else if (active.length >= 2) {
      for (const s of active) st.players[s].revealed = true;
      const handsBySeat = {};
      for (const s of active) handsBySeat[s] = st.players[s].cards;
      const pots = buildSidePots(st.players);
      st.sidePots = pots;
      const overallWinners = new Set();
      const killedSet = new Set();

      for (const pot of pots) {
        const elig = pot.eligible.length > 0 ? pot.eligible : active;
        const res = resolveShowdownWinners(elig, handsBySeat, st.rules);
        for (const k of res.killedTrails) killedSet.add(k);
        const share = Math.floor(pot.amount / res.winners.length);
        let rem = pot.amount - share * res.winners.length;
        for (const w of res.winners) {
          payouts[w] += share + (rem > 0 ? 1 : 0);
          if (rem > 0) rem--;
          overallWinners.add(w);
        }
      }
      for (const p of st.players) {
        if (payouts[p.seat] > 0) p.stack += payouts[p.seat];
      }
      st.winners = Array.from(overallWinners).sort((a, b) => a - b);
      st.killedTrails = Array.from(killedSet).sort((a, b) => a - b);
    }

    for (const p of st.players) {
      if (Math.abs(payouts[p.seat]) < 1e-9) payouts[p.seat] = 0;
    }
    st.payouts = payouts;
    return st;
  }

  function startHand(opts) {
    const o = opts || {};
    const rules = normalizeRules(o.rules);
    const handNo = o.handNo || 1;
    const dealer = (o.dealer != null ? o.dealer : 0) % rules.playerCount;
    const deck = Array.isArray(o.deck) && o.deck.length === 52
      ? o.deck.slice()
      : shuffleDeck(standardDeck(), o.rng);
    const boot = rules.bootAmt;

    const players = [];
    for (let i = 0; i < rules.playerCount; i++) {
      const cfg = (o.seats && o.seats[i]) || {};
      const startStack = Number.isFinite(cfg.stack) && cfg.stack > 0 ? Math.round(cfg.stack) : boot * rules.buyInBoots;
      const cards = [deck[i * 3], deck[i * 3 + 1], deck[i * 3 + 2]];
      const paid = Math.min(startStack, boot);
      players.push({
        seat: i,
        name: cfg.name || (cfg.isAI ? `AI ${i + 1}` : `P${i + 1}`),
        isAI: Boolean(cfg.isAI),
        aiLevel: Math.max(1, Math.min(6, Number(cfg.aiLevel) || 4)),
        stack: startStack - paid,
        startStack,
        contributed: paid,
        cards,
        seen: false,
        folded: false,
        allIn: (startStack - paid) === 0,
        blindRounds: 0,
        lastAction: 'boot',
        activeInHand: true,
        revealed: false
      });
    }

    const pot = players.reduce((s, p) => s + p.contributed, 0);
    const firstTurn = (dealer + 1) % rules.playerCount;
    const st = {
      rules,
      handNo,
      dealer,
      deck,
      pot,
      currentStake: boot,
      turn: firstTurn,
      ended: false,
      endReason: null,
      puzzleId: o.puzzleId || null,
      cryptoVerified: null,
      seq: 0,
      controllerEpoch: 0,
      processedReqIds: [],
      pendingSideshow: null,
      players,
      sideshowHistory: [],
      actions: [],
      winners: [],
      killedTrails: [],
      payouts: {},
      sidePots: []
    };

    const lim = potLimitOf(rules);
    if (lim > 0 && st.pot >= lim) {
      return settleHand(st, 'pot_limit', true);
    }
    const withChips = st.players.filter(p => !p.allIn);
    if (withChips.length === 0) {
      return settleHand(st, 'all_in_showdown', true);
    }
    if (withChips.length === 1) {
      const lone = withChips[0];
      const maxAllIn = Math.max(...st.players.filter(p => p.seat !== lone.seat).map(p => p.contributed));
      if (lone.contributed >= maxAllIn) return settleHand(st, 'all_in_showdown', true);
      st.turn = lone.seat;
    } else if (st.players[st.turn].allIn) {
      st.turn = nextActiveSeat(st, st.dealer);
    }
    return st;
  }

  function legalActions(st, seat) {
    if (st.ended) {
      return {
        canSee: false, canFold: false, canCall: false, canRaise: false,
        canSideshow: false, canShow: false, canAcceptSideshow: false, canDeclineSideshow: false,
        mustSee: false, callAmt: 0, raiseAmt: 0, showAmt: 0, sideshowTarget: -1, sideshowTargets: []
      };
    }

    const p = Number.isInteger(seat) ? st.players[seat] : undefined;
    if (!p || !p.activeInHand || p.folded) {
      return {
        canSee: false, canFold: false, canCall: false, canRaise: false,
        canSideshow: false, canShow: false, canAcceptSideshow: false, canDeclineSideshow: false,
        mustSee: false, callAmt: 0, raiseAmt: 0, showAmt: 0, sideshowTarget: -1, sideshowTargets: []
      };
    }

    // Responding to an incoming Indian-style voluntary sideshow request.
    if (st.pendingSideshow) {
      const isTarget = st.pendingSideshow.target === seat;
      return {
        canSee: false, canFold: false, canCall: false, canRaise: false,
        canSideshow: false, canShow: false,
        canAcceptSideshow: isTarget,
        canDeclineSideshow: isTarget,
        mustSee: false, callAmt: 0, raiseAmt: 0, showAmt: 0,
        sideshowTarget: st.pendingSideshow.from, sideshowTargets: []
      };
    }

    if (st.turn !== seat) {
      return {
        canSee: !p.seen,
        canFold: false, canCall: false, canRaise: false,
        canSideshow: false, canShow: false, canAcceptSideshow: false, canDeclineSideshow: false,
        mustSee: false, callAmt: 0, raiseAmt: 0, showAmt: 0, sideshowTarget: -1, sideshowTargets: []
      };
    }

    const active = activeSeatsOf(st);
    const callAmt = callAmtOf(st, seat);
    const raiseAmt = raiseAmtOf(st, seat);
    const mustSee = !p.seen && p.blindRounds >= st.rules.maxBlindRounds;
    const canSee = !p.seen;
    const canFold = true;
    const canCall = !mustSee && p.stack > 0;
    const canRaise = !mustSee && p.stack > callAmt;

    // Sideshow: >=3 active, self is Seen, and valid Seen target exists.
    let sideshowTargets = [];
    if (active.length >= 3 && p.seen && p.stack >= callAmt) {
      if (st.rules.sideshowRule === 'forced') {
        sideshowTargets = active.filter(s => s !== seat && st.players[s].seen);
      } else {
        const prev = prevNonFoldedSeat(st, seat);
        if (prev !== -1 && prev !== seat && st.players[prev].seen) sideshowTargets = [prev];
      }
    }
    const canSideshow = sideshowTargets.length > 0;
    const sideshowTarget = canSideshow ? (
      (() => {
        const prev = prevNonFoldedSeat(st, seat);
        return sideshowTargets.includes(prev) ? prev : sideshowTargets[0];
      })()
    ) : -1;

    // Show: exactly 2 active seats remain.
    let canShow = false;
    let showAmt = 0;
    if (active.length === 2 && !mustSee) {
      const oppSeat = active[0] === seat ? active[1] : active[0];
      const opp = st.players[oppSeat];
      if (!p.seen) {
        // Blind player can call Show against either Blind or Seen (standard Blind privilege = 1x stake).
        canShow = p.stack > 0;
        showAmt = Math.min(p.stack, st.currentStake);
      } else if (opp.seen) {
        canShow = p.stack > 0;
        showAmt = Math.min(p.stack, callAmt);
      } else if (st.rules.sideshowRule === 'forced') {
        // Zha Jin Hua forced compare allows Seen player to challenge remaining Blind player.
        canShow = p.stack > 0;
        showAmt = Math.min(p.stack, callAmt);
      }
    }

    return {
      canSee,
      canFold,
      canCall,
      canRaise,
      canSideshow,
      canShow,
      canAcceptSideshow: false,
      canDeclineSideshow: false,
      mustSee,
      callAmt: Math.min(p.stack, callAmt),
      raiseAmt: Math.min(p.stack, raiseAmt),
      fullCallAmt: callAmt,
      fullRaiseAmt: raiseAmt,
      showAmt,
      sideshowTarget,
      sideshowTargets
    };
  }

  function applyAction(stInput, seat, action, opts) {
    const st = cloneState(stInput);
    const o = opts || {};
    // Check idempotency, stale seq, and controllerEpoch BEFORE ended/legality checks.
    if (typeof o.reqId === 'string' && o.reqId && st.processedReqIds.includes(o.reqId)) {
      return st;
    }
    if (typeof o.seq === 'number' && Number.isFinite(o.seq) && o.seq < st.seq) {
      return st;
    }
    if (typeof o.controllerEpoch === 'number' && Number.isFinite(o.controllerEpoch) && o.controllerEpoch < st.controllerEpoch) {
      return st;
    }
    if (!Number.isInteger(seat)) throw new Error('Invalid seat');
    const leg = legalActions(st, seat);
    const p = st.players[seat];

    const record = extra => {
      st.actions.push(Object.assign({ seat, action, stakeAfter: st.currentStake, potAfter: st.pot }, extra || {}));
    };
    const commit = nextSt => {
      nextSt.seq = (st.seq || 0) + 1;
      if (typeof o.reqId === 'string' && o.reqId) {
        nextSt.processedReqIds.push(o.reqId);
        if (nextSt.processedReqIds.length > 100) nextSt.processedReqIds.shift();
      }
      return nextSt;
    };

    if (action === 'see') {
      if (!leg.canSee) throw new Error('Cannot see cards right now');
      p.seen = true;
      p.lastAction = 'see';
      record({ seen: true });
      return commit(st);
    }

    if (action === 'sideshow_accept') {
      if (!leg.canAcceptSideshow) throw new Error('No sideshow to accept');
      const req = st.pendingSideshow;
      const fromP = st.players[req.from];
      const tgtP = st.players[req.target];
      const cmp = compareHands(fromP.cards, tgtP.cards, st.rules);
      // Tie: initiator (from) loses!
      const loser = cmp > 0 ? req.target : req.from;
      st.players[loser].folded = true;
      st.players[loser].lastAction = 'sideshow_lost';
      st.players[loser === req.target ? req.from : req.target].lastAction = 'sideshow_won';
      st.sideshowHistory.push({
        from: req.from, target: req.target, loser, declined: false, tied: cmp === 0, amount: req.amount,
        cardsFrom: fromP.cards.slice(), cardsTarget: tgtP.cards.slice()
      });
      st.pendingSideshow = null;
      record({ from: req.from, target: req.target, loser, tied: cmp === 0 });
      return commit(advanceAfterBet(st, req.from));
    }

    if (action === 'sideshow_decline') {
      if (!leg.canDeclineSideshow) throw new Error('No sideshow to decline');
      const req = st.pendingSideshow;
      st.sideshowHistory.push({
        from: req.from, target: req.target, loser: -1, declined: true, tied: false, amount: req.amount,
        cardsFrom: null, cardsTarget: null
      });
      st.players[req.target].lastAction = 'sideshow_declined';
      st.pendingSideshow = null;
      record({ from: req.from, target: req.target });
      return commit(advanceAfterBet(st, req.from));
    }

    if (action === 'fold' || action === 'pack') {
      if (!leg.canFold) throw new Error('Cannot fold right now');
      p.folded = true;
      p.lastAction = 'fold';
      record({});
      return commit(advanceAfterBet(st, seat));
    }

    if (action === 'call') {
      if (!leg.canCall) throw new Error('Cannot call right now');
      const pay = leg.callAmt;
      const wasBlind = !p.seen;
      p.stack -= pay;
      p.contributed += pay;
      st.pot += pay;
      if (p.stack === 0) p.allIn = true;
      if (wasBlind) p.blindRounds++;
      p.lastAction = p.allIn ? 'allin' : (wasBlind ? 'blind' : 'chaal');
      record({ amount: pay, blind: wasBlind });
      return commit(advanceAfterBet(st, seat));
    }

    if (action === 'raise') {
      if (!leg.canRaise) throw new Error('Cannot raise right now');
      const targetRaise = Number.isFinite(o.amount) ? Math.min(leg.raiseAmt, Math.max(leg.fullCallAmt + 1, Math.round(o.amount))) : leg.raiseAmt;
      const pay = Math.min(p.stack, targetRaise);
      const wasBlind = !p.seen;
      p.stack -= pay;
      p.contributed += pay;
      st.pot += pay;
      if (p.stack === 0) p.allIn = true;
      if (wasBlind) p.blindRounds++;
      // Standard doubling raises the blind stake unit by 2x (clamped safely for custom amounts).
      const newBlindStake = Math.max(st.currentStake * 2, Math.round(wasBlind ? pay / 2 : pay / 4));
      if (pay >= leg.fullRaiseAmt) st.currentStake = st.currentStake * 2;
      else st.currentStake = Math.max(st.currentStake, newBlindStake);
      p.lastAction = p.allIn ? 'allin' : (wasBlind ? 'blind_2x' : 'raise');
      record({ amount: pay, blind: wasBlind });
      return commit(advanceAfterBet(st, seat));
    }

    if (action === 'sideshow') {
      if (!leg.canSideshow) throw new Error('Cannot request sideshow right now');
      const targetSeat = (o.targetSeat != null && leg.sideshowTargets.includes(o.targetSeat))
        ? o.targetSeat
        : leg.sideshowTarget;
      const pay = leg.callAmt;
      p.stack -= pay;
      p.contributed += pay;
      st.pot += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = 'sideshow';

      if (st.rules.sideshowRule === 'forced') {
        const cmp = compareHands(p.cards, st.players[targetSeat].cards, st.rules);
        const loser = cmp > 0 ? targetSeat : seat;
        st.players[loser].folded = true;
        st.players[loser].lastAction = 'sideshow_lost';
        st.players[loser === targetSeat ? seat : targetSeat].lastAction = 'sideshow_won';
        st.sideshowHistory.push({
          from: seat, target: targetSeat, loser, declined: false, tied: cmp === 0, amount: pay,
          cardsFrom: p.cards.slice(), cardsTarget: st.players[targetSeat].cards.slice()
        });
        record({ amount: pay, target: targetSeat, loser, forced: true, tied: cmp === 0 });
        return commit(advanceAfterBet(st, seat));
      }

      // Voluntary Indian sideshow: pause turn for target response!
      st.pendingSideshow = { from: seat, target: targetSeat, amount: pay };
      st.turn = targetSeat;
      record({ amount: pay, target: targetSeat, pending: true });
      return commit(st);
    }

    if (action === 'show') {
      if (!leg.canShow) throw new Error('Cannot call show right now');
      const pay = leg.showAmt;
      const wasBlind = !p.seen;
      p.stack -= pay;
      p.contributed += pay;
      st.pot += pay;
      if (p.stack === 0) p.allIn = true;
      p.lastAction = 'show';
      record({ amount: pay, blind: wasBlind });
      return commit(settleHand(st, 'show', true));
    }

    throw new Error('Unknown action: ' + action);
  }

  function advanceAfterBet(st, lastSeat) {
    const lim = potLimitOf(st.rules);
    if (lim > 0 && st.pot >= lim) return settleHand(st, 'pot_limit', true);
    const active = activeSeatsOf(st);
    if (active.length <= 1) return settleHand(st, 'last_standing', false);
    const withChips = active.filter(s => !st.players[s].allIn);
    if (withChips.length <= 1) {
      // If only 0 or 1 player still has chips and everyone else is all-in, settle immediately if leader already matched
      if (withChips.length === 0) return settleHand(st, 'all_in_showdown', true);
      const lone = withChips[0];
      const maxAllIn = Math.max(...active.filter(s => s !== lone).map(s => st.players[s].contributed));
      if (st.players[lone].contributed >= maxAllIn) return settleHand(st, 'all_in_showdown', true);
      st.turn = lone;
      return st;
    }
    const next = nextActiveSeat(st, lastSeat);
    if (next === -1) return settleHand(st, 'all_in_showdown', true);
    st.turn = next;
    return st;
  }

  // Strictly isolated view for AI and UI rendering: NEVER leaks unseen opponent cards or own blind cards!
  function visibleState(st, viewerSeat) {
    const revealedCards = [];
    const players = st.players.map(p => {
      const canSeeCards = st.ended
        ? Boolean(p.revealed)
        : (p.seat === viewerSeat && p.seen);
      const cards = canSeeCards ? p.cards.slice() : [];
      if (st.ended && p.revealed) {
        for (const c of p.cards) revealedCards.push(c);
      }
      return {
        seat: p.seat,
        name: p.name,
        isAI: p.isAI,
        aiLevel: p.aiLevel,
        stack: p.stack,
        startStack: p.startStack,
        contributed: p.contributed,
        cards,
        cardCount: p.cards.length,
        seen: p.seen,
        folded: p.folded,
        allIn: p.allIn,
        blindRounds: p.blindRounds,
        lastAction: p.lastAction,
        activeInHand: p.activeInHand,
        revealed: p.revealed
      };
    });

    // Sideshow private memory: ONLY participants of that sideshow see the exchanged cards!
    const sideshowHistory = st.sideshowHistory.map(h => {
      const isParty = (st.ended && st.endReason !== 'last_standing') || h.from === viewerSeat || h.target === viewerSeat;
      if (isParty && !h.declined) {
        if (Array.isArray(h.cardsFrom)) for (const c of h.cardsFrom) if (!revealedCards.includes(c)) revealedCards.push(c);
        if (Array.isArray(h.cardsTarget)) for (const c of h.cardsTarget) if (!revealedCards.includes(c)) revealedCards.push(c);
      }
      return {
        from: h.from,
        target: h.target,
        loser: h.loser,
        declined: h.declined,
        tied: h.tied,
        amount: h.amount,
        cardsFrom: (isParty && Array.isArray(h.cardsFrom)) ? h.cardsFrom.slice() : null,
        cardsTarget: (isParty && Array.isArray(h.cardsTarget)) ? h.cardsTarget.slice() : null
      };
    });

    return {
      rules: Object.assign({}, st.rules),
      handNo: st.handNo,
      dealer: st.dealer,
      pot: st.pot,
      currentStake: st.currentStake,
      turn: st.turn,
      ended: st.ended,
      endReason: st.endReason,
      puzzleId: st.puzzleId || null,
      cryptoVerified: st.cryptoVerified,
      seq: st.seq || 0,
      controllerEpoch: st.controllerEpoch || 0,
      pendingSideshow: st.pendingSideshow ? Object.assign({}, st.pendingSideshow) : null,
      players,
      sideshowHistory,
      revealedCards,
      actions: st.actions.map(a => Object.assign({}, a)),
      winners: st.winners.slice(),
      killedTrails: st.killedTrails.slice(),
      payouts: Object.assign({}, st.payouts),
      sidePots: st.sidePots.map(sp => ({ amount: sp.amount, eligible: sp.eligible.slice() }))
    };
  }

  // Record export / import (TEENPATTI-RECORD v1) — full rule chain sync!
  function exportRecord(st) {
    const payload = {
      format: 'TEENPATTI-RECORD v1',
      rules: normalizeRules(st.rules),
      dealer: st.dealer,
      handNo: st.handNo,
      initialStacks: st.players.map(p => p.startStack),
      names: st.players.map(p => p.name),
      isAI: st.players.map(p => p.isAI),
      aiLevels: st.players.map(p => p.aiLevel),
      deck: st.deck.map(cardCode),
      actions: st.actions.map(a => ({
        s: a.seat,
        a: a.action,
        amt: a.amount,
        t: a.target
      }))
    };
    return 'TEENPATTI-RECORD v1\n' + JSON.stringify(payload, null, 2);
  }

  function importRecord(text) {
    const raw = String(text || '').trim();
    if (!raw.startsWith('TEENPATTI-RECORD v1')) {
      throw new Error('Header must start with TEENPATTI-RECORD v1');
    }
    const jsonStart = raw.indexOf('{');
    if (jsonStart === -1) throw new Error('Missing JSON payload');
    let data;
    try {
      data = JSON.parse(raw.slice(jsonStart));
    } catch {
      throw new Error('Malformed JSON payload');
    }
    const rules = normalizeRules(data.rules);
    if (!Array.isArray(data.deck) || data.deck.length !== 52) throw new Error('Invalid 52-card deck');
    const deck = data.deck.map(parseCard);
    if (deck.some(c => c < 0 || c > 51) || new Set(deck).size !== 52) {
      throw new Error('Deck must contain 52 unique cards');
    }
    const seats = [];
    for (let i = 0; i < rules.playerCount; i++) {
      seats.push({
        seat: i,
        name: Array.isArray(data.names) && data.names[i] ? String(data.names[i]).slice(0, 16) : `P${i + 1}`,
        isAI: Array.isArray(data.isAI) ? Boolean(data.isAI[i]) : (i > 0),
        aiLevel: Array.isArray(data.aiLevels) ? (Number(data.aiLevels[i]) || 4) : 4,
        stack: Array.isArray(data.initialStacks) && Number(data.initialStacks[i]) > 0 ? Number(data.initialStacks[i]) : rules.bootAmt * rules.buyInBoots
      });
    }
    const rawDealer = Number.isInteger(Number(data.dealer)) ? Number(data.dealer) : 0;
    const normDealer = ((rawDealer % rules.playerCount) + rules.playerCount) % rules.playerCount;
    let st = startHand({ rules, handNo: Number.isInteger(Number(data.handNo)) && Number(data.handNo) > 0 ? Number(data.handNo) : 1, dealer: normDealer, seats, deck });
    if (Array.isArray(data.actions)) {
      for (const item of data.actions) {
        if (st.ended) break;
        st = applyAction(st, Number(item.s), String(item.a), {
          amount: item.amt,
          targetSeat: item.t
        });
      }
    }
    return st;
  }

  // Build a deterministic deck putting specified cards into seat hands without duplicates.
  function makeFixedDeck(handsMap) {
    const used = new Set();
    const out = new Array(52).fill(-1);
    for (const [seatStr, codes] of Object.entries(handsMap)) {
      const seat = Number(seatStr);
      codes.forEach((code, idx) => {
        const cid = typeof code === 'number' ? code : parseCard(code);
        if (cid < 0 || cid > 51 || used.has(cid)) {
          throw new Error('Duplicate or invalid puzzle card: ' + code + ' at seat ' + seat);
        }
        used.add(cid);
        out[seat * 3 + idx] = cid;
      });
    }
    let cursor = 0;
    for (let i = 0; i < 52; i++) {
      if (out[i] === -1) {
        while (used.has(cursor)) cursor++;
        out[i] = cursor;
        used.add(cursor);
      }
    }
    return out;
  }

  // 10 Classic Curated Teen Patti / Zha Jin Hua Puzzles (zero duplicate cards verified by Gate 2).
  const PUZZLES = [
    {
      id: 'p1-blind-pot-odds',
      titleKey: 'pz1Title',
      descKey: 'pz1Desc',
      hintKey: 'pz1Hint',
      targetActions: ['call', 'raise'],
      rules: { preset: 'teen-patti', playerCount: 4, bootAmt: 10, potLimitMult: 128 },
      hands: { 0: ['S9', 'H4', 'C2'], 1: ['HA', 'DK', 'CJ'], 2: ['D7', 'S7', 'C3'], 3: ['DQ', 'C10', 'S8'] },
      setupActions: [],
      heroSeen: false,
      extraPot: 60,
      stake: 20
    },
    {
      id: 'p2-a23-second-high',
      titleKey: 'pz2Title',
      descKey: 'pz2Desc',
      hintKey: 'pz2Hint',
      targetActions: ['raise', 'call'],
      rules: { preset: 'teen-patti', playerCount: 3, bootAmt: 10, flushBeatsStraight: false, a23Rank: 'second' },
      hands: { 0: ['SA', 'H2', 'D3'], 1: ['CK', 'DQ', 'SJ'], 2: ['H9', 'D9', 'C4'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 80,
      stake: 20
    },
    {
      id: 'p3-zjh-flush-over-seq',
      titleKey: 'pz3Title',
      descKey: 'pz3Desc',
      hintKey: 'pz3Hint',
      targetActions: ['call', 'sideshow', 'fold'],
      rules: { preset: 'zhajinhua', playerCount: 3, bootAmt: 10, flushBeatsStraight: true, a23Rank: 'lowest', sideshowRule: 'forced', rule235BeatsTrail: true },
      hands: { 0: ['SA', 'HK', 'DQ'], 1: ['C9', 'C6', 'C2'], 2: ['H8', 'D8', 'S5'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1, 2],
      extraPot: 120,
      stake: 20
    },
    {
      id: 'p4-zjh-a23-lowest',
      titleKey: 'pz4Title',
      descKey: 'pz4Desc',
      hintKey: 'pz4Hint',
      targetActions: ['fold', 'sideshow', 'call'],
      rules: { preset: 'zhajinhua', playerCount: 3, bootAmt: 10, flushBeatsStraight: true, a23Rank: 'lowest', sideshowRule: 'forced', rule235BeatsTrail: true },
      hands: { 0: ['CA', 'D2', 'H3'], 1: ['S4', 'C3', 'S2'], 2: ['CK', 'HQ', 'D10'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 100,
      stake: 40
    },
    {
      id: 'p5-235-kills-trail',
      titleKey: 'pz5Title',
      descKey: 'pz5Desc',
      hintKey: 'pz5Hint',
      targetActions: ['show', 'call', 'raise'],
      rules: { preset: 'zhajinhua', playerCount: 2, bootAmt: 10, flushBeatsStraight: true, a23Rank: 'lowest', sideshowRule: 'forced', rule235BeatsTrail: true },
      hands: { 0: ['C2', 'D3', 'H5'], 1: ['SA', 'HA', 'DA'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 180,
      stake: 20
    },
    {
      id: 'p6-sideshow-timing',
      titleKey: 'pz6Title',
      descKey: 'pz6Desc',
      hintKey: 'pz6Hint',
      targetActions: ['sideshow'],
      rules: { preset: 'teen-patti', playerCount: 3, bootAmt: 10, sideshowRule: 'voluntary' },
      hands: { 0: ['H10', 'C10', 'S6'], 1: ['DK', 'SQ', 'C2'], 2: ['D8', 'S8', 'H4'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1, 2],
      extraPot: 100,
      stake: 20
    },
    {
      id: 'p7-muflis-low-monster',
      titleKey: 'pz7Title',
      descKey: 'pz7Desc',
      hintKey: 'pz7Hint',
      targetActions: ['raise', 'call'],
      rules: { preset: 'muflis', playerCount: 3, bootAmt: 10, muflis: true },
      hands: { 0: ['S2', 'H3', 'C5'], 1: ['DK', 'CK', 'SK'], 2: ['DA', 'HQ', 'S9'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 80,
      stake: 20
    },
    {
      id: 'p8-ak47-wild-trail',
      titleKey: 'pz8Title',
      descKey: 'pz8Desc',
      hintKey: 'pz8Hint',
      targetActions: ['raise', 'call'],
      rules: { preset: 'ak47', playerCount: 3, bootAmt: 10, wildAk47: true },
      hands: { 0: ['SA', 'HK', 'SQ'], 1: ['D10', 'H10', 'C9'], 2: ['C8', 'S8', 'D3'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 90,
      stake: 20
    },
    {
      id: 'p9-heads-up-show',
      titleKey: 'pz9Title',
      descKey: 'pz9Desc',
      hintKey: 'pz9Hint',
      targetActions: ['show', 'call', 'raise'],
      rules: { preset: 'teen-patti', playerCount: 2, bootAmt: 10 },
      hands: { 0: ['SK', 'HK', 'D9'], 1: ['CQ', 'HQ', 'S5'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1],
      extraPot: 140,
      stake: 20
    },
    {
      id: 'p10-pure-seq-trap',
      titleKey: 'pz10Title',
      descKey: 'pz10Desc',
      hintKey: 'pz10Hint',
      targetActions: ['raise', 'call'],
      rules: { preset: 'teen-patti', playerCount: 3, bootAmt: 10 },
      hands: { 0: ['SA', 'SK', 'SQ'], 1: ['HA', 'DA', 'CA'], 2: ['H10', 'H7', 'H2'] },
      setupActions: [],
      heroSeen: true,
      oppSeen: [1, 2],
      extraPot: 120,
      stake: 20
    }
  ];

  function loadPuzzleState(puzzleId) {
    const pz = PUZZLES.find(p => p.id === puzzleId);
    if (!pz) throw new Error('Unknown puzzle: ' + puzzleId);
    const rules = normalizeRules(pz.rules);
    const deck = makeFixedDeck(pz.hands);
    const seats = [];
    for (let i = 0; i < rules.playerCount; i++) {
      seats.push({ seat: i, name: i === 0 ? 'You' : `AI ${i + 1}`, isAI: i > 0, aiLevel: 4, stack: 1000 });
    }
    const st = startHand({ rules, handNo: 1, dealer: rules.playerCount - 1, seats, deck, puzzleId: pz.id });
    if (pz.heroSeen) st.players[0].seen = true;
    if (Array.isArray(pz.oppSeen)) {
      for (const s of pz.oppSeen) if (st.players[s]) st.players[s].seen = true;
    }
    if (pz.stake) st.currentStake = pz.stake;
    if (pz.extraPot) {
      const per = Math.floor(pz.extraPot / rules.playerCount);
      for (let i = 0; i < rules.playerCount; i++) {
        st.players[i].contributed += per;
        st.players[i].stack = Math.max(200, st.players[i].stack - per);
        st.pot += per;
      }
      const rem = pz.extraPot - per * rules.playerCount;
      if (rem > 0) {
        st.players[0].contributed += rem;
        st.players[0].stack = Math.max(200, st.players[0].stack - rem);
        st.pot += rem;
      }
    }
    st.turn = 0;
    return { state: st, puzzle: pz };
  }

  const api = {
    SUIT_CODES,
    SUIT_SYMBOLS,
    FACE_LABELS,
    HAND_CATEGORY_KEYS,
    TOTAL_3CARD_COMBOS,
    HAND_ODDS_52,
    PRESETS,
    nz,
    suitOf,
    faceOf,
    rankValue,
    cardCode,
    parseCard,
    makeRng,
    standardDeck,
    shuffleDeck,
    normalizeRules,
    ruleSummaryTag,
    isWildCard,
    isNatural235Unsuited,
    evalNatural3,
    evalHand,
    compareHands,
    resolveShowdownWinners,
    getScoreDistribution,
    exactHandPercentile,
    cloneState,
    activeSeatsOf,
    nextActiveSeat,
    nextNonFoldedSeat,
    prevNonFoldedSeat,
    potLimitOf,
    callAmtOf,
    raiseAmtOf,
    buildSidePots,
    settleHand,
    startHand,
    legalActions,
    applyAction,
    visibleState,
    exportRecord,
    importRecord,
    makeFixedDeck,
    PUZZLES,
    loadPuzzleState
  };

  root.TeenPattiCore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
