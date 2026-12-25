// Gate 5: Mental Poker 257-bit SRA + True Blind Sealed Envelopes + Sideshow Pairwise + Spectator Redaction
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const MP = createRequire(import.meta.url)('../mental-poker.js');
const P2P = createRequire(import.meta.url)('../p2p-net.js');

// 1. Run 4-player 52-card / 3-card-per-seat SRA protocol
const pids = ['p0', 'p1', 'p2', 'p3'];
const session = MP.runFullProtocol(pids, { deckSize: 52, handSize: 3 });

// 2. TRUE BLIND: verify sealed envelopes are STILL encrypted and unreadable without owner's final lock!
const envelopes = session.createSealedEnvelopes();
const lookup = MP.buildCardLookup(52);
for (const pid of pids) {
  assert.equal(envelopes[pid].length, 3);
  for (const item of envelopes[pid]) {
    assert.equal(item.decrypted, false);
    assert.equal(item.card, null);
    // Sealed ciphertext must NOT match raw plaintext card encoding!
    assert.equal(lookup.has(item.sealedHex), false, 'Blind ciphertext leaked plaintext before See Cards!');
  }
}

// Wrong player's key MUST NOT decrypt another player's sealed blind card
assert.throws(() => MP.unsealOwnBlindCard(envelopes.p0[0].sealedHex, session.participants[1].cardKeys[envelopes.p0[0].slot].d, lookup));

// Owner unseals their OWN blind envelope only when clicking "See Cards"
const p0Cards = session.unsealOwnerEnvelope('p0', envelopes);
assert.equal(p0Cards.length, 3);
assert.equal(new Set(p0Cards).size, 3);
assert.ok(p0Cards.every(c => c >= 0 && c < 52));
// Meanwhile p1 remains SEALED & unread!
assert.ok(envelopes.p1.every(e => !e.decrypted && e.card === null));

// 3. Sideshow pairwise compare only exchanges the 2 involved seats' slot keys
const ss = session.openSideshowForPair('p0', 'p1');
assert.equal(ss.p0.length, 3);
assert.equal(ss.p1.length, 3);
assert.deepEqual(ss.p0, p0Cards);
assert.equal(ss.keysFromA.length, 3);
assert.equal(ss.keysFromB.length, 3);
assert.equal(ss.p2, undefined, 'Third party cards must not appear in sideshow');

// 4. Full deck proof bundle verification passes cleanly
const proof = session.buildProofBundle();
const verified = MP.verifyProofBundle(proof);
assert.equal(verified.ok, true, 'Valid proof failed: ' + verified.errors.join('; '));
assert.equal(verified.deckOrder.length, 52);
assert.equal(new Set(verified.deckOrder).size, 52);

// 5. Adversarial tampering detection:
// (a) Shuffle tampering
const badShuffle = structuredClone(proof);
badShuffle.shuffleTranscript[1][0] = badShuffle.shuffleTranscript[1][1];
assert.equal(MP.verifyProofBundle(badShuffle).ok, false);

// (b) Relock key tampering
const badRelock = structuredClone(proof);
badRelock.relockTranscript[1][0] = badRelock.relockTranscript[1][1];
assert.equal(MP.verifyProofBundle(badRelock).ok, false);

// (c) Forged key pair
const badKey = structuredClone(proof);
badKey.participants[0].outerKey.e = '5';
assert.equal(MP.verifyProofBundle(badKey).ok, false);

// 6. Spectator redaction & Array.isArray safety checks
assert.equal(P2P.filterSpectatorMessage({ type: 'mp_sideshow_keys', data: 'secret' }), null);
assert.equal(P2P.filterSpectatorMessage({ type: 'tpt_private_hand', sealedEnvelope: [] }), null);
assert.equal(P2P.filterSpectatorMessage({ type: 'mp_card_key', scope: 'private' }), null);

const leakedState = {
  type: 'state_sync',
  state: {
    deck: [0, 1, 2],
    revealedSeats: [],
    sideshowHistory: [{ from: 0, target: 1, loser: 1, declined: false, cardsFrom: [1, 2, 3], cardsTarget: [4, 5, 6] }],
    players: [
      { seat: 0, cards: [10, 11, 12], sealedEnvelope: ['x'], revealed: false },
      { seat: 1, cards: [20, 21, 22], revealed: true }
    ]
  }
};
const safeSpec = P2P.filterSpectatorMessage(leakedState);
assert.equal(safeSpec.state.deck, undefined);
assert.deepEqual(safeSpec.state.players[0].cards, []);
assert.equal(safeSpec.state.players[0].sealedEnvelope, undefined);
assert.deepEqual(safeSpec.state.players[1].cards, [20, 21, 22]);
assert.equal(safeSpec.state.sideshowHistory[0].cardsFrom, undefined);

// Malformed missing arrays in state_sync must not crash filterSpectatorMessage
const malformed = P2P.filterSpectatorMessage({ type: 'state_sync', state: { players: [{ seat: 0 }] } });
assert.deepEqual(malformed.state.players[0].cards, []);
assert.deepEqual(malformed.state.revealedCards, []);
assert.equal(P2P.PEER_PREFIX, 'taione-tpt-');

console.log('PASS test-crypto-p2p: SRA-257=OK, true-blind-sealed=OK, sideshow-pairwise=OK, tamper-reject=3/3, spectator-redact=OK');
