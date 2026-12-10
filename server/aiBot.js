'use strict';

const { BALL_COLORS, ALL_COLORS } = require('./cards');
const {
  calculatePayment,
  getPlayerBonuses,
  getPlayerScore,
  getAvailableEvolutions,
  totalTokens
} = require('./gameEngine');

function countMissingByColor(player, card) {
  const bonuses = getPlayerBonuses(player);
  const missing = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };
  const reqPurple = card.cost.purple || 0;
  if ((player.tokens.purple || 0) < reqPurple) {
    missing.purple = reqPurple - (player.tokens.purple || 0);
  }
  let wildLeft = Math.max(0, (player.tokens.purple || 0) - reqPurple);
  let totalMissing = missing.purple;

  for (const c of BALL_COLORS) {
    const need = Math.max(0, (card.cost[c] || 0) - (bonuses[c] || 0));
    const have = player.tokens[c] || 0;
    let short = Math.max(0, need - have);
    if (short > 0 && wildLeft > 0) {
      const used = Math.min(short, wildLeft);
      short -= used;
      wildLeft -= used;
    }
    missing[c] = short;
    totalMissing += short;
  }

  return { missing, totalMissing };
}

function getNeededEvolutionColors(player) {
  const bonuses = getPlayerBonuses(player);
  const weights = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0 };
  for (const card of player.caught) {
    if (card.evolutionReq && card.evolvesToDexId) {
      const need = card.evolutionReq.count - (bonuses[card.evolutionReq.color] || 0);
      if (need > 0) {
        weights[card.evolutionReq.color] += Math.max(1, 4 - need);
      }
    }
  }
  return weights;
}

function evaluateCardValue(state, player, card, difficulty) {
  const currentScore = getPlayerScore(player);
  const evoColors = getNeededEvolutionColors(player);
  const totalCards = player.caught.length;

  let val = 0;

  // Immediate game-winning boost
  if (currentScore + card.points >= state.targetScore) {
    val += 60 + card.points * 8;
  } else {
    val += card.points * (totalCards >= 5 ? 6.5 : 4.5);
  }

  // Permanent bonus value (stronger early/mid game)
  const bonusMult = totalCards < 5 ? 4.2 : totalCards < 9 ? 2.8 : 1.5;
  val += (card.bonusCount || 1) * bonusMult;

  // Synergy with evolution requirements of already-caught Pokémon
  if (card.bonusColor && evoColors[card.bonusColor] > 0) {
    val += evoColors[card.bonusColor] * (card.bonusCount || 1) * 2.2;
  }

  // Check if catching this card immediately unlocks an evolution on board/reserved
  if (card.evolvesToDexId) {
    const nextVisible =
      state.board.level2.some((c) => c && c.dexId === card.evolvesToDexId) ||
      state.board.level3.some((c) => c && c.dexId === card.evolvesToDexId) ||
      player.reserved.some((r) => r.card.dexId === card.evolvesToDexId);
    if (nextVisible) val += 3.5;
  }

  // Rare & Legendary bonus appeal
  if (card.tierKey === 'rare') val += totalCards < 7 ? 7 : 3;
  if (card.tierKey === 'legendary') val += 14;

  if (difficulty === 'easy') {
    val += (Math.random() - 0.5) * 6;
  } else if (difficulty === 'normal') {
    val += (Math.random() - 0.5) * 1.8;
  }

  return val;
}

function chooseDiscardAction(state, player) {
  const excess = totalTokens(player.tokens) - 10;
  const toReturn = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };

  // Compute color priority based on reserved & affordable-soon board cards
  const colorKeepPriority = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 99 };
  const targets = [
    ...player.reserved.map((r) => r.card),
    ...state.board.level1.filter(Boolean),
    ...state.board.level2.filter(Boolean),
    ...state.board.level3.filter(Boolean),
    ...state.board.rare.filter(Boolean),
    ...state.board.legendary.filter(Boolean)
  ];

  for (const card of targets) {
    const { missing, totalMissing } = countMissingByColor(player, card);
    if (totalMissing <= 4) {
      const weight = (card.points + 2) / (totalMissing + 1);
      for (const c of BALL_COLORS) {
        if ((card.cost[c] || 0) > 0) {
          colorKeepPriority[c] += weight + (missing[c] > 0 ? 1 : 0);
        }
      }
    }
  }

  let remaining = excess;
  while (remaining > 0) {
    let worstColor = null;
    let worstScore = Infinity;
    for (const c of ALL_COLORS) {
      if ((player.tokens[c] || 0) - toReturn[c] <= 0) continue;
      const score = colorKeepPriority[c] - ((player.tokens[c] || 0) - toReturn[c]) * 0.15;
      if (score < worstScore) {
        worstScore = score;
        worstColor = c;
      }
    }
    if (!worstColor) break;
    toReturn[worstColor] += 1;
    remaining -= 1;
  }

  return { type: 'discard_tokens', tokens: toReturn };
}

function chooseEvolveAction(state, player) {
  const evos = getAvailableEvolutions(state, player);
  if (evos.length === 0) return { type: 'skip_evolution' };

  let best = evos[0];
  let bestGain = -Infinity;
  for (const e of evos) {
    const netVP = (e.targetCard.points || 0) - (e.baseCard.points || 0);
    const gain = netVP * 10 + (e.targetCard.tier || 2) * 2 + (e.targetSource === 'reserved' ? 2 : 0);
    if (gain > bestGain) {
      bestGain = gain;
      best = e;
    }
  }

  return {
    type: 'evolve_pokemon',
    baseCardId: best.baseCard.id,
    targetSource: best.targetSource,
    targetTierKey: best.targetTierKey,
    targetSlotIndex: best.targetSlotIndex,
    targetCardId: best.targetCardId
  };
}

function chooseMainAction(state, player) {
  const difficulty = player.aiDifficulty || 'normal';

  // 1. Collect all affordable cards (board + reserved)
  const affordable = [];
  for (const tierKey of ['legendary', 'rare', 'level3', 'level2', 'level1']) {
    const row = state.board[tierKey];
    for (let i = 0; i < row.length; i++) {
      const card = row[i];
      if (!card) continue;
      const pay = calculatePayment(player, card);
      if (pay.affordable) {
        affordable.push({
          action: { type: 'catch_card', source: 'board', tierKey, slotIndex: i },
          card,
          score: evaluateCardValue(state, player, card, difficulty)
        });
      }
    }
  }
  for (const res of player.reserved) {
    const pay = calculatePayment(player, res.card);
    if (pay.affordable) {
      affordable.push({
        action: { type: 'catch_card', source: 'reserved', cardId: res.card.id },
        card: res.card,
        score: evaluateCardValue(state, player, res.card, difficulty) + 1.5
      });
    }
  }

  if (affordable.length > 0) {
    affordable.sort((a, b) => b.score - a.score);
    return affordable[0].action;
  }

  // 2. Gather candidate future target cards
  const targets = [];
  for (const res of player.reserved) {
    const { missing, totalMissing } = countMissingByColor(player, res.card);
    targets.push({
      card: res.card,
      source: 'reserved',
      missing,
      totalMissing,
      value: evaluateCardValue(state, player, res.card, difficulty) + 3
    });
  }
  for (const tierKey of ['legendary', 'rare', 'level3', 'level2', 'level1']) {
    const row = state.board[tierKey];
    for (let i = 0; i < row.length; i++) {
      const card = row[i];
      if (!card) continue;
      const { missing, totalMissing } = countMissingByColor(player, card);
      targets.push({
        card,
        source: 'board',
        tierKey,
        slotIndex: i,
        missing,
        totalMissing,
        value: evaluateCardValue(state, player, card, difficulty)
      });
    }
  }

  // Sort targets by value / turns-to-reach
  targets.sort((a, b) => b.value / (b.totalMissing + 1.2) - a.value / (a.totalMissing + 1.2));

  // 3. Should we reserve a card to gain a Master Ball or secure a key card?
  const canReserveMore = player.reserved.length < 3;
  const masterAvailable = state.supply.purple > 0;
  const heldCount = totalTokens(player.tokens);

  if (canReserveMore && masterAvailable && heldCount <= 9) {
    // Case A: Top Rare or Legendary card is within reach EXCEPT we need a Master Ball!
    const specialNeedsMaster = targets.find(
      (t) =>
        (t.card.tierKey === 'rare' || t.card.tierKey === 'legendary') &&
        t.missing.purple > 0 &&
        t.totalMissing <= (t.card.tierKey === 'rare' ? 2 : 3)
    );

    // Case B: High-value Level 2/3 card that we can nearly buy (or opponent can buy on Hard)
    const reservableCandidates = targets.filter((t) => t.source === 'board' && t.card.canReserve);

    if (specialNeedsMaster && reservableCandidates.length > 0) {
      // Reserve the best reservable card (also helps us later!) to get the Master Ball
      const pick = reservableCandidates[0];
      return {
        type: 'reserve_card',
        source: 'board',
        tierKey: pick.tierKey,
        slotIndex: pick.slotIndex
      };
    }

    // Hard/Normal strategic reserve of high-VP card
    const highValueClose = reservableCandidates.find(
      (t) => t.card.points >= 3 && t.totalMissing <= 3 && (difficulty === 'hard' || Math.random() < 0.45)
    );
    if (highValueClose) {
      return {
        type: 'reserve_card',
        source: 'board',
        tierKey: highValueClose.tierKey,
        slotIndex: highValueClose.slotIndex
      };
    }

    // Hard AI opponent denial: reserve a high-VP card an opponent can afford next turn
    if (difficulty === 'hard') {
      const opponents = state.players.filter((p) => p.id !== player.id);
      for (const opp of opponents) {
        if (getPlayerScore(opp) >= state.targetScore - 5) {
          for (const tk of ['level3', 'level2']) {
            for (let i = 0; i < state.board[tk].length; i++) {
              const c = state.board[tk][i];
              if (c && c.points >= 3 && calculatePayment(opp, c).affordable) {
                return { type: 'reserve_card', source: 'board', tierKey: tk, slotIndex: i };
              }
            }
          }
        }
      }
    }
  }

  // 4. Take optimal tokens toward top target cards
  const colorDemand = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0 };
  const topTargets = targets.slice(0, 4);
  topTargets.forEach((t, idx) => {
    const weight = (4 - idx) * (t.value / (t.totalMissing + 1));
    for (const c of BALL_COLORS) {
      if (t.missing[c] > 0) {
        colorDemand[c] += weight * (1 + t.missing[c] * 0.35);
      }
    }
  });

  const availableColors = BALL_COLORS.filter((c) => state.supply[c] > 0);
  if (availableColors.length > 0) {
    // Compare taking 2 of the same color vs 3 distinct colors
    let bestDouble = null;
    let bestDoubleScore = -1;
    for (const c of availableColors) {
      if (state.supply[c] >= 4) {
        const topNeed = topTargets[0] ? topTargets[0].missing[c] : 0;
        const sc = colorDemand[c] * (topNeed >= 2 ? 1.85 : 1.1);
        if (sc > bestDoubleScore) {
          bestDoubleScore = sc;
          bestDouble = c;
        }
      }
    }

    const sortedAvail = availableColors.slice().sort((a, b) => {
      if (colorDemand[b] !== colorDemand[a]) return colorDemand[b] - colorDemand[a];
      return state.supply[b] - state.supply[a];
    });
    const pickCount = Math.min(3, sortedAvail.length);
    const triplePick = sortedAvail.slice(0, pickCount);
    const tripleScore = triplePick.reduce((sum, c) => sum + colorDemand[c], 0) + pickCount * 0.5;

    // Prefer taking 2 if we have 8+ tokens already or if 2 of a needed color strongly beats 3 distinct
    if (bestDouble && (bestDoubleScore > tripleScore * 1.12 || (heldCount === 8 && topTargets[0]?.missing[bestDouble] >= 2))) {
      return { type: 'take_tokens', colors: [bestDouble, bestDouble] };
    }
    return { type: 'take_tokens', colors: triplePick };
  }

  // 5. Fallback: reserve any card if possible
  if (canReserveMore) {
    for (const tk of ['level2', 'level1', 'level3']) {
      for (let i = 0; i < state.board[tk].length; i++) {
        if (state.board[tk][i]) {
          return { type: 'reserve_card', source: 'board', tierKey: tk, slotIndex: i };
        }
      }
      if (state.decks[tk].length > 0) {
        return { type: 'reserve_card', source: 'deck', tierKey: tk };
      }
    }
  }

  return { type: 'pass' };
}

function decideAIAction(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return null;

  if (state.phase === 'discard') return chooseDiscardAction(state, player);
  if (state.phase === 'evolve') return chooseEvolveAction(state, player);
  if (state.phase === 'action') return chooseMainAction(state, player);
  return null;
}

module.exports = { decideAIAction };
