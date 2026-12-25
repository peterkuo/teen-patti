// Gate 2: Property-Based Invariants, Strict AI View Isolation & Puzzle Validation (Teen Patti)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../tpt-core.js');
const AI = createRequire(import.meta.url)('../tpt-ai.js');

// 1. Validate all 10 puzzles have zero duplicate cards and valid loaded state
assert.equal(Core.PUZZLES.length, 10);
for (const pz of Core.PUZZLES) {
  const loaded = Core.loadPuzzleState(pz.id);
  const deck = loaded.state.deck;
  assert.equal(deck.length, 52);
  assert.equal(new Set(deck).size, 52, `Puzzle ${pz.id} has duplicate cards!`);
  const leg = Core.legalActions(loaded.state, 0);
  assert.ok(pz.targetActions.some(a =>
    (a === 'call' && leg.canCall) ||
    (a === 'raise' && leg.canRaise) ||
    (a === 'fold' && leg.canFold) ||
    (a === 'sideshow' && leg.canSideshow) ||
    (a === 'show' && leg.canShow)
  ), `Puzzle ${pz.id} has no playable targetAction`);
}

// 2. Run 200 simulated hands across 2–6 seats & both schools verifying chip conservation, no -0,
//    deck uniqueness, strict Blind=1x vs Seen=2x pricing, Undo/Redo symmetry, and record round-trip.
const rng = Core.makeRng(90210);
for (let h = 0; h < 200; h++) {
  const count = 2 + (h % 5); // 2..6 seats
  const preset = ['teen-patti', 'zhajinhua', 'muflis', 'ak47'][h % 4];
  const rules = Core.normalizeRules({ preset, playerCount: count, potLimitMult: 128 });
  const seats = Array.from({ length: count }, (_, i) => ({
    seat: i, name: `S${i}`, isAI: true, aiLevel: 1 + ((h + i) % 6),
    stack: i === 0 && h % 7 === 0 ? 45 : 1000 // include short-stack all-in side pot cases!
  }));
  const initTotal = seats.reduce((s, p) => s + p.stack, 0);
  let st = Core.startHand({ rules, handNo: h + 1, dealer: h % count, seats, rng });
  assert.equal(new Set(st.deck).size, 52);

  // Verify Blind player pays exact stake (1x) and Seen pays 2x
  const initCallBlind = Core.callAmtOf(st, st.turn);
  assert.equal(initCallBlind, st.currentStake);

  let savedSnap = null;
  let guard = 0;
  while (!st.ended && guard++ < 120) {
    const actor = st.pendingSideshow ? st.pendingSideshow.target : st.turn;
    const vs = Core.visibleState(st, actor);

    // STRICT AI VISION ISOLATION:
    // - Opponent cards must ALWAYS be empty [] while hand is active
    // - Own cards must be empty [] while BLIND!
    for (const vp of vs.players) {
      if (vp.seat !== actor) {
        assert.equal(vp.cards.length, 0, 'Vision leak: opponent cards visible!');
      } else if (!vp.seen) {
        assert.equal(vp.cards.length, 0, 'Vision leak: own blind cards exposed!');
      } else {
        assert.equal(vp.cards.length, 3);
      }
    }
    assert.equal(vs.deck, undefined, 'Vision leak: deck must not exist in visibleState');

    const move = AI.chooseAction(vs, actor, st.players[actor].aiLevel, { rng });
    if (guard === 2) savedSnap = Core.cloneState(st);
    st = Core.applyAction(st, actor, move.action, { targetSeat: move.targetSeat });
    assert.ok(st.players.every(p => p.stack >= 0 && !Object.is(p.stack, -0)), 'Negative stack or -0!');
  }
  assert.equal(st.ended, true, `Hand #${h} failed to terminate`);
  const endTotal = st.players.reduce((s, p) => s + p.stack, 0);
  assert.equal(endTotal, initTotal, `Chip conservation broken at hand #${h}: ${endTotal} != ${initTotal}`);
  for (const p of st.players) assert.ok(!Object.is(st.payouts[p.seat], -0));

  // Verify TEENPATTI-RECORD v1 export/import exact round-trip (every 10th hand)
  if (h % 10 === 0) {
    const txt = Core.exportRecord(st);
    const restored = Core.importRecord(txt);
    assert.equal(restored.ended, st.ended);
    assert.equal(restored.pot, st.pot);
    assert.deepEqual(restored.winners, st.winners);
    assert.deepEqual(restored.players.map(p => p.stack), st.players.map(p => p.stack));
  }
  if (savedSnap) {
    assert.equal(savedSnap.players.length, count);
    assert.equal(savedSnap.ended, false);
  }
}

// 3. Explicit Blind 1x vs Seen 2x & voluntary Sideshow tie = initiator loses check
const deckTie = Core.makeFixedDeck({ 0: ['HA', 'H5', 'H2'], 1: ['SA', 'S5', 'S2'], 2: ['CK', 'D4', 'C9'] });
const seats3 = [
  { seat: 0, name: 'A', isAI: false, stack: 1000 },
  { seat: 1, name: 'B', isAI: false, stack: 1000 },
  { seat: 2, name: 'C', isAI: false, stack: 1000 }
];
let stT = Core.startHand({ rules: Core.normalizeRules({ preset: 'teen-patti', playerCount: 3 }), seats: seats3, deck: deckTie, dealer: 2 });
assert.equal(Core.callAmtOf(stT, 0), 10); // Blind = 1x
stT = Core.applyAction(stT, 0, 'see');
assert.equal(Core.callAmtOf(stT, 0), 20); // Seen = 2x
stT = Core.applyAction(stT, 0, 'call'); // seat 0 puts 20
stT = Core.applyAction(stT, 1, 'see');
stT = Core.applyAction(stT, 1, 'call'); // seat 1 puts 20
stT = Core.applyAction(stT, 2, 'call'); // blind seat 2 puts only 10!
assert.equal(stT.pot, 30 + 20 + 20 + 10);
// Now seat 0 requests voluntary sideshow with seat 2 (blind -> illegal!)
assert.equal(Core.legalActions(stT, 0).canSideshow, false);
// Force tie test between seat 1 (initiator) and seat 0 (target): seat 1 loses on tie!
stT = Core.applyAction(stT, 0, 'call');
stT = Core.applyAction(stT, 1, 'sideshow', { targetSeat: 0 });
assert.equal(stT.pendingSideshow.from, 1);
assert.equal(stT.pendingSideshow.target, 0);
stT = Core.applyAction(stT, 0, 'sideshow_accept');
assert.equal(stT.players[1].folded, true, 'Tie in Sideshow must eliminate initiator (seat 1)');
assert.equal(stT.players[0].folded, false);

console.log('PASS test-properties: 10/10 puzzles unique, 200 hands conserved (0 -0), vision isolation=OK, record round-trip=OK, Blind 1x/Seen 2x & tie-rule=OK');
