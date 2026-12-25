// Gate 3: Duplicate Seat-Rotation AI Calibration (Teen Patti Lv.1–Lv.6)
// Uses identical shuffled decks swapped between Hi and Lo seats to eliminate card luck noise.
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../tpt-core.js');
const AI = createRequire(import.meta.url)('../tpt-ai.js');

const dealsArgIdx = process.argv.indexOf('--deals');
const DEALS = dealsArgIdx !== -1 ? Math.max(40, Number(process.argv[dealsArgIdx + 1]) || 160) : 160;

function p95(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

const rules = Core.normalizeRules({ preset: 'teen-patti', playerCount: 2, bootAmt: 10, buyInBoots: 100, potLimitMult: 128 });
const baseDeck = Core.standardDeck();
const boot = rules.bootAmt;

let illegalCount = 0;
const thinkTimes = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

function playDuplicateMatch(levelHi, levelLo, numDeals) {
  let hiNet = 0;
  let hiWins = 0;
  for (let d = 0; d < numDeals; d++) {
    const deck = Core.shuffleDeck(baseDeck, Core.makeRng(55000 + levelHi * 733 + levelLo * 109 + d));
    for (let swap = 0; swap < 2; swap++) {
      const hiSeat = swap;
      const seats = [
        { seat: 0, name: 'S0', isAI: true, aiLevel: swap === 0 ? levelHi : levelLo, stack: 1000 },
        { seat: 1, name: 'S1', isAI: true, aiLevel: swap === 0 ? levelLo : levelHi, stack: 1000 }
      ];
      let st = Core.startHand({ rules, seats, deck, dealer: d % 2 });
      let guard = 0;
      while (!st.ended && guard++ < 80) {
        const s = st.pendingSideshow ? st.pendingSideshow.target : st.turn;
        const lvl = st.players[s].aiLevel;
        const vs = Core.visibleState(st, s);
        const t0 = performance.now();
        const move = AI.chooseAction(vs, s, lvl, { seed: d * 197 + swap * 31 + guard });
        thinkTimes[lvl].push(performance.now() - t0);
        try {
          st = Core.applyAction(st, s, move.action, { targetSeat: move.targetSeat });
        } catch {
          illegalCount++;
          const leg = Core.legalActions(st, s);
          st = Core.applyAction(st, s, leg.canSee ? 'see' : 'fold');
        }
      }
      const delta = st.players[hiSeat].stack - st.players[hiSeat].startStack;
      hiNet += delta;
      if (delta > 0) hiWins++;
    }
  }
  const hands = numDeals * 2;
  const bbPer100 = (hiNet / boot) / hands * 100;
  return { bbPer100, winRate: (hiWins / hands) * 100, hands };
}

console.log(`Calibrating Teen Patti AI Lv.1–Lv.6 (${DEALS} duplicate pairs = ${DEALS * 2} hands/pair)...`);
let monotonicFails = 0;
for (let lo = 1; lo <= 5; lo++) {
  const hi = lo + 1;
  const res = playDuplicateMatch(hi, lo, DEALS);
  console.log(`  L${hi} vs L${lo}: ${res.bbPer100 >= 0 ? '+' : ''}${res.bbPer100.toFixed(1)} BB/100 (win=${res.winRate.toFixed(1)}%)`);
  if (res.bbPer100 < 0) monotonicFails++;
}

const anchor = playDuplicateMatch(6, 1, Math.min(100, DEALS));
console.log(`  L6 vs L1 anchor: ${anchor.bbPer100 >= 0 ? '+' : ''}${anchor.bbPer100.toFixed(1)} BB/100`);

const p95Summary = [1, 2, 3, 4, 5, 6].map(l => `L${l}=${p95(thinkTimes[l]).toFixed(1)}ms`).join(', ');
const timingFail = [1, 2, 3, 4, 5].some(l => p95(thinkTimes[l]) > 400) || p95(thinkTimes[6]) > 1000;

if (illegalCount > 0 || anchor.bbPer100 <= 30 || monotonicFails > 0 || timingFail) {
  console.error(`FAIL calibrate-levels: illegal=${illegalCount}, monotonicFails=${monotonicFails}, anchor=${anchor.bbPer100.toFixed(1)}, p95=[${p95Summary}]`);
  process.exit(1);
}
console.log(`PASS calibrate-levels: illegal=0, monotonic=OK(5/5), L6vL1=+${anchor.bbPer100.toFixed(1)}BB/100, p95=[${p95Summary}]`);
