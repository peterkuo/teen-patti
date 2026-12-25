// Gate 1: Independent Reference Model Differential Tests (Teen Patti / Zha Jin Hua)
// Re-implements 3-card evaluation from scratch without reusing Core helpers.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../tpt-core.js');

function refRank(id) {
  const f = id % 13;
  return f === 0 ? 14 : f + 1;
}
function refSuit(id) { return Math.floor(id / 13); }

function refEval(cards, { flushBeatsStraight, a23Rank }) {
  const rs = cards.map(refRank).sort((a, b) => b - a);
  const ss = cards.map(refSuit);
  const flush = ss[0] === ss[1] && ss[1] === ss[2];
  const trail = rs[0] === rs[1] && rs[1] === rs[2];
  const isA23 = rs[0] === 14 && rs[1] === 3 && rs[2] === 2;
  // Strictly NO K-A-2 wrap-around!
  const isSeq = isA23 || (rs[0] - rs[1] === 1 && rs[1] - rs[2] === 1);

  const straightVal = isA23
    ? (a23Rank === 'second' ? 12.5 : 1)
    : (isSeq ? rs[0] : 0);

  if (trail) return { key: 'trail', tier: 5, tie: [rs[0], 0, 0] };
  if (flush && isSeq) return { key: 'pureSequence', tier: 4, tie: [straightVal, 0, 0] };
  if (isSeq) return { key: 'sequence', tier: flushBeatsStraight ? 2 : 3, tie: [straightVal, 0, 0] };
  if (flush) return { key: 'color', tier: flushBeatsStraight ? 3 : 2, tie: rs };
  if (rs[0] === rs[1]) return { key: 'pair', tier: 1, tie: [rs[0], rs[2], 0] };
  if (rs[1] === rs[2]) return { key: 'pair', tier: 1, tie: [rs[1], rs[0], 0] };
  return { key: 'highCard', tier: 0, tie: rs };
}

function refCmp(a, b, rules) {
  const ea = refEval(a, rules);
  const eb = refEval(b, rules);
  if (rules.muflis) {
    if (ea.tier !== eb.tier) return eb.tier - ea.tier;
    for (let i = 0; i < 3; i++) if (ea.tie[i] !== eb.tie[i]) return eb.tie[i] - ea.tie[i];
    return 0;
  }
  if (rules.rule235BeatsTrail) {
    const a235 = ea.key === 'highCard' && ea.tie[0] === 5 && ea.tie[1] === 3 && ea.tie[2] === 2;
    const b235 = eb.key === 'highCard' && eb.tie[0] === 5 && eb.tie[1] === 3 && eb.tie[2] === 2;
    if (a235 && eb.key === 'trail') return 1;
    if (b235 && ea.key === 'trail') return -1;
  }
  if (ea.tier !== eb.tier) return ea.tier - eb.tier;
  for (let i = 0; i < 3; i++) if (ea.tie[i] !== eb.tie[i]) return ea.tie[i] - eb.tie[i];
  return 0;
}

// 1. Exhaustive C(52,3) = 22,100 category count verification!
const counts = { trail: 0, pureSequence: 0, sequence: 0, color: 0, pair: 0, highCard: 0 };
const rIN = Core.normalizeRules({ preset: 'teen-patti' });
const rZJH = Core.normalizeRules({ preset: 'zhajinhua' });
let total = 0;
for (let a = 0; a < 50; a++) {
  for (let b = a + 1; b < 51; b++) {
    for (let c = b + 1; c < 52; c++) {
      const hand = [a, b, c];
      const eCore = Core.evalHand(hand, rIN);
      const eRef = refEval(hand, rIN);
      assert.equal(eCore.catKey, eRef.key, `Mismatch on [${hand}]`);
      assert.equal(Core.evalHand(hand, rZJH).catKey, refEval(hand, rZJH).key);
      counts[eCore.catKey]++;
      total++;
    }
  }
}
assert.equal(total, 22100);
assert.equal(counts.trail, 52);
assert.equal(counts.pureSequence, 48);
assert.equal(counts.sequence, 720);
assert.equal(counts.color, 1096);
assert.equal(counts.pair, 3744);
assert.equal(counts.highCard, 16440);

// 2. Crucial dual-school boundary checks
const p = s => Core.parseCard(s);
const AKQ = [p('SA'), p('HK'), p('DQ')];
const A23 = [p('SA'), p('H2'), p('D3')];
const KQJ = [p('SK'), p('HQ'), p('DJ')];
const S432 = [p('S4'), p('H3'), p('D2')];
const KA2 = [p('SK'), p('HA'), p('D2')]; // NEVER a straight!
const FLUSH_LOW = [p('C7'), p('C4'), p('C2')];
const K235_OFF = [p('C2'), p('D3'), p('H5')];
const K235_SUITED = [p('C2'), p('C3'), p('C5')];
const AAA = [p('SA'), p('HA'), p('DA')];

// Indian Teen Patti: AKQ > A23 > KQJ, Sequence > Flush
assert.ok(Core.compareHands(AKQ, A23, rIN) > 0);
assert.ok(Core.compareHands(A23, KQJ, rIN) > 0);
assert.ok(Core.compareHands(S432, FLUSH_LOW, rIN) > 0, 'IN: Sequence beats Color');
assert.equal(Core.evalHand(KA2, rIN).catKey, 'highCard', 'K-A-2 must never wrap as straight');

// Zha Jin Hua: Flush > Sequence, KQJ > ... > 432 > A23, 235 unsuited beats Trail
assert.ok(Core.compareHands(FLUSH_LOW, AKQ, rZJH) > 0, 'ZJH: Color beats Sequence');
assert.ok(Core.compareHands(KQJ, S432, rZJH) > 0);
assert.ok(Core.compareHands(S432, A23, rZJH) > 0, 'ZJH: A-2-3 is lowest straight');
assert.ok(Core.compareHands(K235_OFF, AAA, rZJH) > 0, 'ZJH: unsuited 2-3-5 kills AAA Trail');
assert.ok(Core.compareHands(AAA, K235_SUITED, rZJH) > 0, 'Suited 2-3-5 is Flush, must NOT kill Trail');

// Multi-player 2-3-5 cycle resolution: Trail + 235 + Pair => Trail eliminated, Pair beats 235!
const pair55 = [p('H5'), p('S5'), p('C9')];
const cycleRes = Core.resolveShowdownWinners([0, 1, 2], { 0: AAA, 1: K235_OFF, 2: pair55 }, rZJH);
assert.deepEqual(cycleRes.killedTrails, [0]);
assert.deepEqual(cycleRes.winners, [2]);

// Muflis lowball reverse: 2-3-5 unsuited is the absolute nuts!
const rMuf = Core.normalizeRules({ preset: 'muflis' });
assert.ok(Core.compareHands(K235_OFF, AAA, rMuf) > 0);
assert.ok(Core.compareHands(K235_OFF, [p('C2'), p('D3'), p('H4')], rMuf) > 0, '235 High Card beats 234 Sequence in Muflis');
assert.ok(Core.compareHands(K235_OFF, [p('C2'), p('D3'), p('H6')], rMuf) > 0);

// AK47 wildcards
const rWild = Core.normalizeRules({ preset: 'ak47' });
assert.equal(Core.evalHand([p('SA'), p('HK'), p('SQ')], rWild).catKey, 'trail');
assert.equal(Core.evalHand([p('SA'), p('HK'), p('SQ')], rWild).tieA, 12, 'A+K+Q with A,K wild -> QQQ trail');
assert.equal(Core.evalHand([p('C4'), p('D7'), p('SA')], rWild).tieA, 14, '3 wilds -> AAA trail');

// 3. 3,000 randomized pairwise comparisons vs independent reference model
const rng = Core.makeRng(20261230);
const ruleVariants = [
  rIN,
  rZJH,
  Core.normalizeRules({ preset: 'teen-patti', flushBeatsStraight: true, a23Rank: 'second' }),
  Core.normalizeRules({ preset: 'muflis', flushBeatsStraight: true, a23Rank: 'lowest' })
];
for (let i = 0; i < 3000; i++) {
  const rv = ruleVariants[i % ruleVariants.length];
  const deck = Core.shuffleDeck(Core.standardDeck(), rng);
  const hA = deck.slice(0, 3);
  const hB = deck.slice(3, 6);
  const cCore = Math.sign(Core.compareHands(hA, hB, rv));
  const cRef = Math.sign(refCmp(hA, hB, rv));
  assert.equal(cCore, cRef, `Pairwise mismatch at #${i}: [${hA}] vs [${hB}]`);
}

console.log('PASS test-differential: 22,100 exhaustive hands exact, dual-school/235/Muflis/AK47 OK, 3,000 random diffs=0');
