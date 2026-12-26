// 1,000-game headless state machine & invariant stress test for teen-patti.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../tpt-core.js');
const AI = require('../tpt-ai.js');
const P2P = require('../p2p-net.js');

const PRESETS = ['teen-patti', 'zhajinhua', 'muflis', 'ak47'];
const GLOBAL_SECRET_KEYS = [
  'deck', 'seed', 'wall', 'stock', 'sealedEnvelope', 'sealedEnvelopes',
  'proof', 'undoStack', 'redoStack', 'ownerSecretKeys', 'processedReqIds', 'initialDeal'
];
const ALL_SECRET_KEYS = ['cards', ...GLOBAL_SECRET_KEYS];

const adapter = {
  createGame(seed) {
    const rng = Core.makeRng(seed);
    const count = 2 + (seed % 5); // 2..6 seats
    const preset = PRESETS[seed % PRESETS.length];
    const potLimitChoices = [64, 128, 256, 0];
    const rules = Core.normalizeRules({
      preset,
      playerCount: count,
      bootAmt: 10,
      buyInBoots: 100,
      potLimitMult: potLimitChoices[Math.floor(seed / 4) % potLimitChoices.length]
    });
    const seats = Array.from({ length: count }, (_, i) => {
      let stack = 1000;
      if (seed % 7 === 0 && i === 0) stack = 35; // short stack all-in & side-pot pressure
      else if (seed % 11 === 0 && i === 1) stack = 5; // all-in directly on boot!
      else if (seed % 13 === 0 && i === 2 % count) stack = 20;
      return {
        seat: i,
        name: `S${i}`,
        isAI: true,
        aiLevel: 1 + ((seed + i) % 6),
        stack
      };
    });
    return Core.startHand({
      rules,
      handNo: seed,
      dealer: seed % count,
      seats,
      rng
    });
  },

  getTotalResources(state) {
    const stacks = state.players.reduce((sum, p) => sum + p.stack, 0);
    return stacks + (state.ended ? 0 : state.pot);
  },

  isGameOver(state) {
    return Boolean(state.ended);
  },

  getCurrentActor(state) {
    return state.pendingSideshow ? state.pendingSideshow.target : state.turn;
  },

  generateRandomAction(state, actorId, seed) {
    const rng = Core.makeRng(seed);
    const leg = Core.legalActions(state, actorId);
    const legal = [];
    if (leg.canAcceptSideshow) legal.push({ seat: actorId, action: 'sideshow_accept' });
    if (leg.canDeclineSideshow) legal.push({ seat: actorId, action: 'sideshow_decline' });
    if (leg.canSee) legal.push({ seat: actorId, action: 'see' });
    if (leg.canCall) legal.push({ seat: actorId, action: 'call' });
    if (leg.canRaise) legal.push({ seat: actorId, action: 'raise' });
    if (leg.canSideshow) {
      for (const targetSeat of leg.sideshowTargets) {
        legal.push({ seat: actorId, action: 'sideshow', targetSeat });
      }
    }
    if (leg.canShow) legal.push({ seat: actorId, action: 'show' });
    if (leg.canFold) legal.push({ seat: actorId, action: 'fold' });
    assert.ok(legal.length > 0, `No legal action for seat ${actorId} in hand ${state.handNo}`);

    // Mix 75% AI strategy + 25% random legal fuzzing (including occasional custom raise amounts)
    if (rng() < 0.75) {
      const vs = Core.visibleState(state, actorId);
      const lvl = state.players[actorId].aiLevel;
      const move = AI.chooseAction(vs, actorId, lvl, { rng });
      return { seat: actorId, action: move.action, targetSeat: move.targetSeat };
    }
    const pick = legal[Math.floor(rng() * legal.length)];
    if (pick.action === 'raise' && rng() < 0.3) {
      const mid = Math.floor((leg.fullCallAmt + 1 + leg.raiseAmt) / 2);
      return { ...pick, amount: mid };
    }
    return pick;
  },

  applyAction(state, act) {
    return Core.applyAction(state, act.seat, act.action, {
      amount: act.amount,
      targetSeat: act.targetSeat,
      reqId: act.reqId,
      seq: act.seq,
      controllerEpoch: act.controllerEpoch
    });
  },

  simulateReconnectTakeover(state, actorId) {
    const before = JSON.stringify(state);
    const oldEpoch = state.controllerEpoch || 0;
    const next = Core.cloneState(state);
    next.controllerEpoch = oldEpoch + 1;
    next.seq = (next.seq || 0) + 1;
    if (next.players[actorId]) {
      next.players[actorId].isAI = !next.players[actorId].isAI;
    }
    // Verify stale controllerEpoch move is ignored after takeover
    const stale = Core.applyAction(next, actorId, 'fold', { controllerEpoch: oldEpoch });
    assert.equal(JSON.stringify(stale), JSON.stringify(next), '[#3] Stale controllerEpoch action was not dropped');
    assert.notEqual(JSON.stringify(next), before);
    return next;
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  sanitizeStateForPlayer(state, actorId) {
    const vs = Core.visibleState(state, actorId);
    // Strict side-channel checks for every viewer seat
    for (const p of vs.players) {
      if (p.seat !== actorId && !(vs.ended && p.revealed)) {
        assert.equal(p.cards.length, 0, `[#8] Opponent seat ${p.seat} cards leaked to ${actorId}`);
      } else if (p.seat === actorId && !p.seen && !(vs.ended && p.revealed)) {
        assert.equal(p.cards.length, 0, `[#8] Own blind cards leaked to ${actorId}`);
      }
    }
    if (!vs.ended) {
      Invariants.checkInfoIsolation(vs, actorId, ALL_SECRET_KEYS);
    }
    assert.equal(vs.deck, undefined, '[#8] deck leaked in visibleState');
    assert.equal(vs.processedReqIds, undefined, '[#8] processedReqIds leaked in visibleState');
    for (const h of vs.sideshowHistory) {
      if (h.from !== actorId && h.target !== actorId && (!vs.ended || vs.endReason === 'last_standing')) {
        assert.equal(h.cardsFrom, null, '[#8] sideshow cardsFrom leaked to third party');
        assert.equal(h.cardsTarget, null, '[#8] sideshow cardsTarget leaked to third party');
      }
    }
    return vs;
  },

  deriveUIState(state, actorId) {
    const vs = Core.visibleState(state, actorId);
    const leg = Core.legalActions(state, actorId);
    // Avoid doubling AK47 C(49,3) exact scans on every step while still exercising UI derivation each turn
    const ev = (!state.ended && (!state.rules.wildAk47 || state.seq % 4 === 0))
      ? AI.evaluateDecision(vs, actorId, { opponentLevel: 4 })
      : null;
    return { vs, leg, ev };
  },

  checkCustomInvariants(state) {
    assert.equal(state.deck.length, 52, '[#4] Deck must stay 52 cards');
    assert.equal(new Set(state.deck).size, 52, '[#4] Deck must contain 52 unique cards');
    assert.ok(Number.isInteger(state.pot) && state.pot >= 0 && !Object.is(state.pot, -0), '[#4] Invalid pot');
    assert.ok(Number.isInteger(state.currentStake) && state.currentStake > 0, '[#4] Invalid stake');
    const contribSum = state.players.reduce((s, p) => s + p.contributed, 0);
    assert.equal(contribSum, state.pot, `[#4] Contributed sum ${contribSum} != pot ${state.pot}`);
    for (const p of state.players) {
      assert.ok(Number.isInteger(p.stack) && p.stack >= 0 && !Object.is(p.stack, -0), `[#4] Bad stack on seat ${p.seat}`);
      assert.equal(p.cards.length, 3, `[#4] Seat ${p.seat} must hold 3 cards`);
    }
    if (state.ended) {
      assert.equal(state.turn, -1, '[#5] Ended hand must have turn = -1');
      assert.equal(state.pendingSideshow, null, '[#5] Ended hand must clear pendingSideshow');
      const paySum = Object.values(state.payouts).reduce((s, v) => s + v, 0);
      assert.equal(paySum, state.pot, `[#4] Payout sum ${paySum} != pot ${state.pot}`);
      const sidePotSum = state.sidePots.reduce((s, sp) => s + sp.amount, 0);
      assert.equal(sidePotSum, state.pot, `[#4] Side pot sum ${sidePotSum} != pot ${state.pot}`);
      for (const v of Object.values(state.payouts)) {
        assert.ok(Number.isInteger(v) && v >= 0 && !Object.is(v, -0), '[#4] Invalid payout value');
      }
    }
  },

  cleanup() {
    if (typeof global.gc === 'function') global.gc();
  }
};

// Standalone targeted checks covering KNOWN_BUGS.md #4, #5, #8, #15, #17, #19, #20, #26
{
  // #15 Post-end idempotency, stale seq, and stale controllerEpoch must never throw
  const st0 = Core.startHand({
    rules: Core.normalizeRules({ preset: 'teen-patti', playerCount: 2 }),
    seats: [{ seat: 0, stack: 500 }, { seat: 1, stack: 500 }],
    deck: Core.standardDeck(),
    dealer: 1
  });
  const endSt = Core.applyAction(st0, 0, 'fold', { reqId: 'end_1' });
  assert.equal(endSt.ended, true);
  assert.deepEqual(Core.applyAction(endSt, 0, 'fold', { reqId: 'end_1' }), endSt);
  assert.deepEqual(Core.applyAction(endSt, 1, 'call', { seq: 0 }), endSt);
  const bump = Core.cloneState(endSt);
  bump.controllerEpoch = 2;
  assert.deepEqual(Core.applyAction(bump, 1, 'call', { controllerEpoch: 1 }), bump);

  // #17 NaN/Infinity bootAmt & raise amount safety
  assert.equal(Core.normalizeRules({ bootAmt: Infinity }).bootAmt, 10);
  assert.equal(Core.normalizeRules({ bootAmt: NaN }).bootAmt, 10);
  const stRaise = Core.applyAction(st0, 0, 'raise', { amount: NaN });
  assert.ok(Number.isInteger(stRaise.pot) && stRaise.pot === 40);
  const stInf = Core.applyAction(st0, 0, 'raise', { amount: Infinity });
  assert.ok(Number.isInteger(stInf.pot) && stInf.pot === 40);

  // #20 / #26 Non-integer seats rejected / disabled
  assert.equal(Core.legalActions(st0, undefined).canFold, false);
  assert.equal(Core.legalActions(st0, null).canFold, false);
  assert.equal(Core.legalActions(st0, '0').canFold, false);
  assert.equal(Core.legalActions(st0, false).canFold, false);
  assert.throws(() => Core.applyAction(st0, undefined, 'fold'));
  assert.throws(() => Core.applyAction(st0, '0', 'fold'));

  // #5 All players all-in on boot settles immediately
  const stAllIn = Core.startHand({
    rules: Core.normalizeRules({ preset: 'teen-patti', playerCount: 3, bootAmt: 10 }),
    seats: [{ seat: 0, stack: 5 }, { seat: 1, stack: 10 }, { seat: 2, stack: 8 }],
    deck: Core.standardDeck()
  });
  assert.equal(stAllIn.ended, true);
  assert.equal(stAllIn.endReason, 'all_in_showdown');
  assert.equal(stAllIn.players.reduce((s, p) => s + p.stack, 0), 23);

  // #4 All 10 puzzles strictly conserve chips
  for (const pz of Core.PUZZLES) {
    const { state: pst } = Core.loadPuzzleState(pz.id);
    const startTotal = pst.players.reduce((s, p) => s + p.startStack, 0);
    const curTotal = pst.players.reduce((s, p) => s + p.stack, 0) + pst.pot;
    assert.equal(curTotal, startTotal, `Puzzle ${pz.id} chip mismatch: ${curTotal} != ${startTotal}`);
  }

  // #8 Sideshow history hidden from third party even after last_standing
  const deckSS = Core.makeFixedDeck({ 0: ['SA', 'SK', 'SQ'], 1: ['H2', 'H5', 'H9'], 2: ['C3', 'D6', 'S8'] });
  let sss = Core.startHand({
    rules: Core.normalizeRules({ preset: 'teen-patti', playerCount: 3 }),
    seats: [{ seat: 0, stack: 500 }, { seat: 1, stack: 500 }, { seat: 2, stack: 500 }],
    deck: deckSS,
    dealer: 2
  });
  sss = Core.applyAction(sss, 0, 'see');
  sss = Core.applyAction(sss, 0, 'call');
  sss = Core.applyAction(sss, 1, 'see');
  sss = Core.applyAction(sss, 1, 'sideshow', { targetSeat: 0 });
  sss = Core.applyAction(sss, 0, 'sideshow_accept');
  assert.equal(sss.players[1].folded, true);
  // Seat 2 (non-participant) must NOT see seat 0/1 sideshow cards mid-hand OR after last_standing
  const vs2Mid = Core.visibleState(sss, 2);
  assert.equal(vs2Mid.sideshowHistory[0].cardsFrom, null);
  assert.equal(vs2Mid.sideshowHistory[0].cardsTarget, null);
  sss = Core.applyAction(sss, 2, 'fold');
  assert.equal(sss.endReason, 'last_standing');
  const vs2End = Core.visibleState(sss, 2);
  assert.equal(vs2End.sideshowHistory[0].cardsFrom, null);
  assert.equal(vs2End.sideshowHistory[0].cardsTarget, null);

  // #8 / #19 filterSpectatorMessage strips extended secret keys without global MentalPoker
  const redacted = P2P.filterSpectatorMessage({
    type: 'state_sync',
    state: {
      deck: [0, 1],
      seed: 123,
      proof: { secret: true },
      undoStack: [{}],
      redoStack: [{}],
      processedReqIds: ['r1'],
      initialDeal: [1, 2],
      ownerSecretKeys: ['k'],
      sealedEnvelopes: { p0: [] },
      players: [{ seat: 0, cards: [1, 2, 3], sealedEnvelope: ['x'], revealed: false }]
    }
  });
  for (const k of ['deck', 'seed', 'proof', 'undoStack', 'redoStack', 'processedReqIds', 'initialDeal', 'ownerSecretKeys', 'sealedEnvelopes']) {
    assert.equal(redacted.state[k], undefined, `filterSpectatorMessage leaked ${k}`);
  }
  assert.deepEqual(redacted.state.players[0].cards, []);
  assert.equal(redacted.state.players[0].sealedEnvelope, undefined);
}

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: 300,
  baseSeed: 20261226,
  maxHeapGrowthMB: 100,
  secretKeys: GLOBAL_SECRET_KEYS,
  label: 'teen-patti'
});
