/*
 * Human-ceiling Teen Patti / Zha Jin Hua AI (Lv.1–Lv.6) & Live Decision Evaluator.
 * Strictly isolated to visibleState (NEVER peeks at opponent hole cards or own blind cards!).
 * Uses exact 22,100-combo 3-card percentile rankings, Blind half-stake EV vs See EV math
 * (stay Blind for pot odds in multiway pots; switch to Seen information edge heads-up!),
 * Seen/Blind Bayesian rangeWeight, Sideshow targeting, and balanced bluff/value play.
 * MIT License (c) 2026 TaiOne.
 */
(function (root) {
  'use strict';

  const Core = (typeof module !== 'undefined' && module.exports)
    ? require('./tpt-core.js')
    : root.TeenPattiCore;

  function makeRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function estimateRangeExponent(vs, seat, lvl) {
    const level = lvl == null ? 6 : lvl;
    const acts = Array.isArray(vs.actions) ? vs.actions : [];
    let exp = 0;
    for (const p of vs.players) {
      if (p.seat === seat || !p.activeInHand || p.folded) continue;
      if (!p.seen) {
        exp += 1.0;
      } else {
        let w = level >= 6 ? 1.50 : (level >= 5 ? 1.40 : 1.25);
        if (p.lastAction === 'raise' || p.lastAction === 'allin') {
          w = level >= 6 ? 2.25 : (level >= 5 ? 2.00 : 1.70);
        } else if (p.lastAction === 'chaal' || p.lastAction === 'sideshow') {
          w = level >= 6 ? 1.75 : (level >= 5 ? 1.55 : 1.35);
        } else if (p.lastAction === 'see') {
          w = 1.08;
        }
        if (level >= 5) {
          let oppRaises = 0, oppSeenCalls = 0;
          for (const a of acts) {
            if (a.seat === p.seat && !a.blind) {
              if (a.action === 'raise') oppRaises++;
              else if (a.action === 'call') oppSeenCalls++;
            }
          }
          w += Math.min(0.85, oppRaises * 0.30 + oppSeenCalls * 0.10) * (level === 6 ? 1.0 : 0.65);
        }
        exp += w;
      }
    }
    return Math.max(0.95, exp);
  }

  function computeEquity(pRaw, vs, seat, opts) {
    const o = opts || {};
    const lvl = o.level != null ? o.level : 6;
    const activeOpps = vs.players.filter(p => p.seat !== seat && p.activeInHand && !p.folded);
    if (activeOpps.length === 0) return 1;

    let exp = activeOpps.length;
    if (lvl >= 4) exp = estimateRangeExponent(vs, seat, lvl);
    else if (lvl === 3) exp = activeOpps.length * 1.08;

    let eq = Math.pow(Math.max(0.001, Math.min(0.999, pRaw)), exp);
    if (o.opponentLevel != null && o.opponentLevel < 5) {
      const bonus = (5 - o.opponentLevel) * 0.045;
      eq = Math.min(0.985, eq + (1 - eq) * bonus * 0.55);
    }
    return Math.max(0.005, Math.min(0.995, eq));
  }

  function deadCardsFromVisible(vs) {
    const out = [];
    if (Array.isArray(vs.revealedCards)) {
      for (const c of vs.revealedCards) if (c >= 0 && c < 52 && !out.includes(c)) out.push(c);
    }
    return out;
  }

  function evaluateBlindEV(vs, seat, leg) {
    const active = vs.players.filter(p => p.activeInHand && !p.folded);
    const nAct = Math.max(2, active.length);
    const callCost = leg.callAmt || 1;
    const seenCost = vs.currentStake * 2;
    const pot = vs.pot;

    const pWinBlind = 1 / nAct;
    const potOddsBlind = callCost / (pot + callCost);
    const evBlindCall = pWinBlind * (pot + callCost) - callCost;

    const tFair = seenCost / Math.max(1, pot + seenCost);
    const cutoff = Math.min(0.92, Math.pow(tFair, 1 / Math.max(1, nAct - 1)));
    const avgTopEq = (1 - Math.pow(cutoff, nAct)) / Math.max(0.01, nAct * (1 - cutoff));
    const evSeeNow = (1 - cutoff) * (avgTopEq * (pot + seenCost) - seenCost);

    const multiwayBonus = (nAct >= 3 && vs.players[seat].blindRounds < 2 && pot >= callCost * 3) ? callCost * 0.45 : 0;
    const evBlindAdj = evBlindCall + multiwayBonus;

    return {
      activeCount: nAct,
      potOddsBlind,
      evBlindCall: Math.round(evBlindCall * 10) / 10,
      evSeeNow: Math.round(evSeeNow * 10) / 10,
      shouldStayBlind: !leg.mustSee && (evBlindAdj >= evSeeNow) && (vs.players[seat].blindRounds < Math.min(3, vs.rules.maxBlindRounds)),
      shouldRaiseBlind: !leg.mustSee && leg.canRaise && nAct >= 4 && pot >= callCost * 4 && vs.players[seat].blindRounds === 0
    };
  }

  function chooseAction(vs, seat, level, opts) {
    const lvl = Math.max(1, Math.min(6, Number(level) || 4));
    const o = opts || {};
    const rng = o.rng || makeRng(o.seed != null ? o.seed : (vs.handNo * 9973 + seat * 131 + vs.actions.length * 17 + 7));
    const leg = Core.legalActions(vs, seat);
    const p = vs.players[seat];

    if (leg.canAcceptSideshow || leg.canDeclineSideshow) {
      if (!p.seen) return { action: 'sideshow_accept', reason: 'blind_accept' };
      const dead = lvl >= 6 ? deadCardsFromVisible(vs) : [];
      const pctInfo = Core.exactHandPercentile(p.cards, vs.rules, dead);
      if (lvl === 1) return { action: rng() < 0.5 ? 'sideshow_accept' : 'sideshow_decline', reason: 'l1_coin' };
      if (lvl === 2) return { action: pctInfo.winVsRandom > 0.35 ? 'sideshow_accept' : 'sideshow_decline', reason: 'l2_loose' };
      if (lvl >= 5 && pctInfo.winVsRandom >= 0.90) return { action: 'sideshow_decline', reason: 'slowplay_monster' };
      if (pctInfo.winVsRandom >= 0.58) return { action: 'sideshow_accept', reason: 'value_knockout' };
      return { action: 'sideshow_decline', reason: 'protect_equity' };
    }

    const pot = Math.max(1, vs.pot);
    const callAmt = leg.callAmt || 0;
    const potOdds = callAmt / (pot + callAmt);
    const activeCount = vs.players.filter(pl => pl.activeInHand && !pl.folded).length;
    const activeOpps = vs.players.filter(pl => pl.seat !== seat && pl.activeInHand && !pl.folded);
    const oppAllSeen = activeOpps.length > 0 && activeOpps.every(pl => pl.seen);

    if (!p.seen) {
      if (leg.mustSee) return { action: 'see', reason: 'max_blind_rounds' };

      if (lvl === 1) {
        const r = rng();
        if (leg.canFold && r < 0.30) return { action: 'fold', reason: 'l1_random_fold' };
        if (leg.canRaise && r < 0.56) return { action: 'raise', reason: 'l1_blind_punt' };
        if (leg.canSee && r < 0.72) return { action: 'see', reason: 'l1_early_see' };
        return { action: leg.canCall ? 'call' : 'fold', reason: 'l1_blind_call' };
      }

      if (lvl === 2) {
        if (leg.canSee && (p.blindRounds >= 1 || rng() < 0.55)) return { action: 'see', reason: 'l2_see' };
        if (leg.canRaise && rng() < 0.14) return { action: 'raise', reason: 'l2_blind_raise' };
        return { action: leg.canCall ? 'call' : 'fold', reason: 'l2_blind_call' };
      }

      if (lvl === 3) {
        if (activeCount === 2 && leg.canSee && p.blindRounds >= 1) return { action: 'see', reason: 'l3_hu_see' };
        if (vs.currentStake >= vs.rules.bootAmt * 2 && leg.canSee) return { action: 'see', reason: 'l3_stake_see' };
        return { action: leg.canCall ? 'call' : 'see', reason: 'l3_blind_call' };
      }

      if (lvl === 4) {
        if (activeCount === 2 && oppAllSeen && leg.canSee) return { action: 'see', reason: 'l4_see_vs_seen' };
        if (activeCount >= 3 && p.blindRounds < 2 && vs.currentStake <= vs.rules.bootAmt * 2 && leg.canCall) {
          return { action: 'call', reason: 'l4_multi_blind' };
        }
        return { action: leg.canSee ? 'see' : 'call', reason: 'l4_see' };
      }

      const bev = evaluateBlindEV(vs, seat, leg);
      if (lvl === 6 && leg.canShow && activeCount === 2 && oppAllSeen && pot >= callAmt * 4) {
        return { action: 'show', reason: 'blind_show_vs_seen_odds' };
      }
      if (activeCount === 2) {
        if (leg.canSee) return { action: 'see', reason: 'hu_see_for_edge' };
      }
      if (bev.shouldStayBlind && leg.canCall) {
        if (lvl === 6 && bev.shouldRaiseBlind && rng() < 0.18) {
          return { action: 'raise', reason: 'blind_squeeze' };
        }
        return { action: 'call', reason: 'blind_half_stake_ev' };
      }
      if (leg.canSee) return { action: 'see', reason: 'see_for_edge' };
      return { action: leg.canCall ? 'call' : 'fold', reason: 'blind_fallback' };
    }

    const dead = lvl >= 6 ? deadCardsFromVisible(vs) : [];
    const pctInfo = Core.exactHandPercentile(p.cards, vs.rules, dead);
    const pRaw = pctInfo.winVsRandom;
    const eq = computeEquity(pRaw, vs, seat, { level: lvl });
    const evCall = eq * (pot + callAmt) - callAmt;

    const is235Killer = !vs.rules.muflis && vs.rules.rule235BeatsTrail &&
      (!vs.rules.wildAk47 ? Core.isNatural235Unsuited(p.cards) : false);
    const facingRaise = activeOpps.some(pl => pl.lastAction === 'raise' || pl.lastAction === 'allin');

    if (lvl === 1) {
      const r = rng();
      if (leg.canFold && pRaw < 0.78 && r < 0.36) return { action: 'fold', reason: 'l1_leak_fold' };
      if (leg.canRaise && pRaw < 0.40 && r < 0.65) return { action: 'raise', reason: 'l1_spew_raise' };
      if (leg.canShow && r < 0.50) return { action: 'show', reason: 'l1_random_show' };
      if (leg.canCall && (pRaw > 0.15 || r < 0.65)) return { action: 'call', reason: 'l1_loose_call' };
      return { action: leg.canFold ? 'fold' : 'call', reason: 'l1_fold' };
    }

    if (lvl === 2) {
      if (pRaw >= 0.90 && leg.canRaise) return { action: 'raise', reason: 'l2_big_hand' };
      if (leg.canShow && pRaw >= 0.55) return { action: 'show', reason: 'l2_show' };
      if (pRaw >= 0.22 && leg.canCall) return { action: 'call', reason: 'l2_loose_call' };
      return { action: leg.canFold ? 'fold' : 'call', reason: 'l2_fold' };
    }

    if (lvl === 3) {
      if (leg.canRaise && pRaw >= 0.88) return { action: 'raise', reason: 'l3_value_raise' };
      if (leg.canShow && pRaw >= 0.46 && pot >= callAmt * 2) return { action: 'show', reason: 'l3_show' };
      if (leg.canCall && (pRaw >= potOdds * 0.92 || is235Killer)) return { action: 'call', reason: 'l3_odds_call' };
      return { action: leg.canFold ? 'fold' : 'call', reason: 'l3_fold' };
    }

    if (lvl === 4) {
      if (leg.canSideshow && pRaw >= 0.58 && pRaw < 0.85 && rng() < 0.40) {
        return { action: 'sideshow', targetSeat: leg.sideshowTarget, reason: 'l4_sideshow' };
      }
      if (leg.canRaise && eq >= potOdds + 0.30) return { action: 'raise', reason: 'l4_value_raise' };
      if (leg.canShow && activeCount === 2 && eq >= 0.50 && vs.currentStake >= vs.rules.bootAmt * 2) {
        return { action: 'show', reason: 'l4_show' };
      }
      if (leg.canCall && (eq >= potOdds - 0.06 || is235Killer)) return { action: 'call', reason: 'l4_call' };
      return { action: leg.canFold ? 'fold' : 'call', reason: 'l4_fold' };
    }

    if (lvl === 5) {
      if (leg.canSideshow && pRaw >= 0.60 && pRaw < 0.88 && facingRaise) {
        return { action: 'sideshow', targetSeat: leg.sideshowTarget, reason: 'sideshow_isolate' };
      }
      if (leg.canShow && activeCount === 2) {
        if (is235Killer && facingRaise) return { action: 'show', reason: '235_hunt_trail' };
        if (eq >= 0.44 && eq < 0.84 && vs.currentStake >= vs.rules.bootAmt * 2) {
          return { action: 'show', reason: 'optimal_show' };
        }
      }
      if (leg.canRaise && eq >= potOdds + 0.24) return { action: 'raise', reason: 'value_raise' };
      if (is235Killer && facingRaise && pot >= callAmt * 5 && leg.canCall) return { action: 'call', reason: '235_spec_call' };
      if (leg.canCall && evCall >= 0) return { action: 'call', reason: 'ev_call' };
      if (leg.canFold) return { action: 'fold', reason: 'ev_fold' };
      return { action: leg.canCall ? 'call' : 'see', reason: 'fallback' };
    }

    if (leg.canSideshow) {
      if (pRaw >= 0.62 && pRaw < 0.86 && facingRaise) {
        return { action: 'sideshow', targetSeat: leg.sideshowTarget, reason: 'sideshow_isolate' };
      }
      if (pRaw >= 0.56 && pRaw < 0.78 && pot >= callAmt * 3) {
        return { action: 'sideshow', targetSeat: leg.sideshowTarget, reason: 'sideshow_knockout' };
      }
    }

    if (leg.canShow && activeCount === 2) {
      if (is235Killer && facingRaise) return { action: 'show', reason: '235_hunt_trail' };
      if (eq >= 0.78 && leg.canRaise && vs.currentStake <= vs.rules.bootAmt * 4) {
        return { action: 'raise', reason: 'value_monster' };
      }
      if (eq >= potOdds + 0.02 && eq < 0.78 && (vs.currentStake >= vs.rules.bootAmt * 2 || pot >= callAmt * 2.5)) {
        return { action: 'show', reason: 'optimal_show' };
      }
    }

    if (leg.canRaise && eq >= potOdds + 0.19 && pRaw >= 0.62) {
      if (pRaw >= 0.98 && activeCount >= 3 && rng() < 0.25) {
        return { action: 'call', reason: 'slowplay_trap' };
      }
      return { action: 'raise', reason: 'value_raise' };
    }

    // Balanced low-frequency bluff raise heads-up against passive lines (never with showdown value)
    if (leg.canRaise && activeCount === 2 && !facingRaise && pRaw < 0.22 &&
        vs.currentStake <= vs.rules.bootAmt * 2 && pot >= callAmt * 2.5 && rng() < 0.12) {
      return { action: 'raise', reason: 'balanced_bluff' };
    }

    if (is235Killer && facingRaise && pot >= callAmt * 4 && leg.canCall) {
      return { action: 'call', reason: '235_spec_call' };
    }
    if (leg.canCall && evCall >= callAmt * 0.02) {
      return { action: 'call', reason: 'ev_call' };
    }
    if (leg.canShow && activeCount === 2 && eq >= potOdds && pot >= callAmt * 3) {
      return { action: 'show', reason: 'bluff_catch_show' };
    }
    if (leg.canFold) return { action: 'fold', reason: 'ev_fold' };
    return { action: leg.canCall ? 'call' : 'see', reason: 'fallback' };
  }

  function evaluateDecision(vs, seat, opts) {
    const o = opts || {};
    const p = vs.players[seat];
    const leg = Core.legalActions(vs, seat);
    if (!p || vs.ended) return { mode: 'ended' };

    const activeCount = vs.players.filter(pl => pl.activeInHand && !pl.folded).length;
    const callAmt = leg.callAmt || 0;
    const potOddsPct = callAmt > 0 ? (callAmt / (vs.pot + callAmt)) * 100 : 0;

    if (!p.seen) {
      const bev = evaluateBlindEV(vs, seat, leg);
      const best = chooseAction(vs, seat, 6, { rng: () => 0.99 });
      return {
        mode: 'blind',
        activeCount,
        potOddsPct,
        blindRoundsLeft: Math.max(0, vs.rules.maxBlindRounds - p.blindRounds),
        mustSee: leg.mustSee,
        evBlindCall: bev.evBlindCall,
        evSeeNow: bev.evSeeNow,
        recommendedAction: best.action,
        recommendedReason: best.reason
      };
    }

    const dead = deadCardsFromVisible(vs);
    const pct = Core.exactHandPercentile(p.cards, vs.rules, dead);
    const eq = computeEquity(pct.winVsRandom, vs, seat, {
      level: 6,
      opponentLevel: o.opponentLevel
    });
    const evCall = eq * (vs.pot + callAmt) - callAmt;
    const best = chooseAction(vs, seat, 6, { rng: () => 0.99 });
    const is235Killer = !vs.rules.muflis && vs.rules.rule235BeatsTrail &&
      (!vs.rules.wildAk47 ? Core.isNatural235Unsuited(p.cards) : false);

    return {
      mode: 'seen',
      category: pct.category,
      activeCount,
      percentile: pct.percentile,
      topPct: pct.topPct,
      winVsRandomPct: pct.winVsRandom * 100,
      equityPct: eq * 100,
      potOddsPct,
      evCall: Math.round(evCall * 10) / 10,
      evFold: 0,
      deadCount: dead.length,
      is235Killer,
      recommendedAction: best.action,
      recommendedReason: best.reason,
      sideshowTarget: leg.sideshowTarget
    };
  }

  const api = {
    makeRng,
    estimateRangeExponent,
    computeEquity,
    evaluateBlindEV,
    chooseAction,
    evaluateDecision
  };

  root.TeenPattiAI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
