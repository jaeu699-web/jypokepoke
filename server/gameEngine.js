'use strict';

const { BALL_COLORS, ALL_COLORS, BALL_META, ALL_CARDS } = require('./cards');

function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function emptyTokens() {
  return { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };
}

function totalTokens(tokens) {
  let sum = 0;
  for (const c of ALL_COLORS) sum += tokens[c] || 0;
  return sum;
}

function getPlayerBonuses(player) {
  const bonuses = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0 };
  for (const card of player.caught) {
    if (card.bonusColor && bonuses[card.bonusColor] !== undefined) {
      bonuses[card.bonusColor] += card.bonusCount || 1;
    }
  }
  return bonuses;
}

function getPlayerScore(player) {
  let score = 0;
  for (const card of player.caught) {
    score += card.points || 0;
  }
  return score;
}

function calculatePayment(player, card) {
  const bonuses = getPlayerBonuses(player);
  const payment = emptyTokens();
  const requiredPurple = card.cost.purple || 0;

  if ((player.tokens.purple || 0) < requiredPurple) {
    return { affordable: false, payment, missing: requiredPurple - (player.tokens.purple || 0) };
  }

  let availableWild = (player.tokens.purple || 0) - requiredPurple;
  payment.purple = requiredPurple;
  let totalMissing = 0;

  for (const c of BALL_COLORS) {
    const costC = card.cost[c] || 0;
    const afterDiscount = Math.max(0, costC - (bonuses[c] || 0));
    const haveC = player.tokens[c] || 0;
    const payC = Math.min(haveC, afterDiscount);
    payment[c] = payC;
    const shortfall = afterDiscount - payC;
    if (shortfall > 0) {
      if (availableWild >= shortfall) {
        payment.purple += shortfall;
        availableWild -= shortfall;
      } else {
        totalMissing += shortfall - availableWild;
        payment.purple += availableWild;
        availableWild = 0;
      }
    }
  }

  return {
    affordable: totalMissing === 0,
    payment,
    missing: totalMissing
  };
}

function getAvailableEvolutions(state, player) {
  const bonuses = getPlayerBonuses(player);
  const options = [];
  const seenKey = new Set();

  for (const baseCard of player.caught) {
    if (!baseCard.evolvesToDexId || !baseCard.evolutionReq) continue;
    const req = baseCard.evolutionReq;
    if ((bonuses[req.color] || 0) < req.count) continue;

    // Search face-up board (level2 and level3)
    for (const tierKey of ['level2', 'level3']) {
      const row = state.board[tierKey];
      for (let i = 0; i < row.length; i++) {
        const target = row[i];
        if (target && target.dexId === baseCard.evolvesToDexId) {
          const k = `${baseCard.id}|board|${target.id}`;
          if (!seenKey.has(k)) {
            seenKey.add(k);
            options.push({
              baseCard,
              targetCard: target,
              targetSource: 'board',
              targetTierKey: tierKey,
              targetSlotIndex: i
            });
          }
        }
      }
    }

    // Search player's own reserved cards
    for (const res of player.reserved) {
      if (res.card.dexId === baseCard.evolvesToDexId) {
        const k = `${baseCard.id}|reserved|${res.card.id}`;
        if (!seenKey.has(k)) {
          seenKey.add(k);
          options.push({
            baseCard,
            targetCard: res.card,
            targetSource: 'reserved',
            targetCardId: res.card.id
          });
        }
      }
    }
  }

  return options;
}

function createGame(seatPlayers, options = {}) {
  const playerCount = seatPlayers.length;
  if (playerCount < 2 || playerCount > 4) {
    throw new Error('플레이어 수는 2~4명이어야 합니다.');
  }

  const regularSupply = playerCount === 2 ? 4 : playerCount === 3 ? 5 : 7;
  const supply = {
    red: regularSupply,
    blue: regularSupply,
    black: regularSupply,
    pink: regularSupply,
    yellow: regularSupply,
    purple: 5
  };

  const decks = {
    level1: shuffle(ALL_CARDS.filter((c) => c.tierKey === 'level1')),
    level2: shuffle(ALL_CARDS.filter((c) => c.tierKey === 'level2')),
    level3: shuffle(ALL_CARDS.filter((c) => c.tierKey === 'level3')),
    rare: shuffle(ALL_CARDS.filter((c) => c.tierKey === 'rare')),
    legendary: shuffle(ALL_CARDS.filter((c) => c.tierKey === 'legendary'))
  };

  const board = {
    level1: [],
    level2: [],
    level3: [],
    rare: [],
    legendary: []
  };

  for (let i = 0; i < 4; i++) {
    board.level1.push(decks.level1.pop() || null);
    board.level2.push(decks.level2.pop() || null);
    board.level3.push(decks.level3.pop() || null);
  }
  board.rare.push(decks.rare.pop() || null);
  board.legendary.push(decks.legendary.pop() || null);

  const players = seatPlayers.map((p, idx) => ({
    id: p.id,
    name: p.name,
    isAI: Boolean(p.isAI),
    aiDifficulty: p.aiDifficulty || 'normal',
    trainerId: p.trainerId || ['ash', 'misty', 'brock', 'rocket'][idx % 4],
    seatIndex: idx,
    tokens: emptyTokens(),
    caught: [],
    reserved: [], // { card, blind: boolean }
    evolvedUnderTile: [],
    pokedex: [] // unique dexIds caught/evolved this game
  }));

  const startingPlayerIndex = Math.floor(Math.random() * playerCount);

  const state = {
    id: `game-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    targetScore: options.targetScore || 18,
    turnTimeLimit: options.turnTimeLimit || 0, // seconds, 0 = unlimited
    supply,
    decks,
    board,
    players,
    startingPlayerIndex,
    currentTurnIndex: startingPlayerIndex,
    turnNumber: 1,
    roundNumber: 1,
    phase: 'action', // 'action' | 'discard' | 'evolve' | 'finished'
    finalRound: false,
    finalRoundTriggeredBy: null,
    winners: [],
    rankings: [],
    lastAction: null,
    turnStartedAt: Date.now(),
    logs: [
      {
        id: 1,
        turn: 1,
        text: `게임이 시작되었습니다! 목표 점수: ${options.targetScore || 18}점 · 선공: ${players[startingPlayerIndex].name}`,
        type: 'system',
        ts: Date.now()
      }
    ]
  };

  return state;
}

function addLog(state, text, type = 'action', playerId = null) {
  state.logs.push({
    id: state.logs.length + 1,
    turn: state.turnNumber,
    text,
    type,
    playerId,
    ts: Date.now()
  });
  if (state.logs.length > 120) {
    state.logs = state.logs.slice(-120);
  }
}

function recordPokedex(player, dexId) {
  if (!player.pokedex.includes(dexId)) {
    player.pokedex.push(dexId);
  }
}

function formatTokenList(tokensOrColors) {
  if (Array.isArray(tokensOrColors)) {
    const counts = {};
    for (const c of tokensOrColors) counts[c] = (counts[c] || 0) + 1;
    return Object.entries(counts)
      .map(([c, n]) => `${BALL_META[c].name}×${n}`)
      .join(', ');
  }
  return Object.entries(tokensOrColors)
    .filter(([, n]) => n > 0)
    .map(([c, n]) => `${BALL_META[c].name}×${n}`)
    .join(', ');
}

function computeRankings(state) {
  const scored = state.players.map((p) => ({
    id: p.id,
    name: p.name,
    isAI: p.isAI,
    trainerId: p.trainerId,
    score: getPlayerScore(p),
    evolutions: p.evolvedUnderTile.length,
    pokemonCount: p.caught.length,
    pokedexCount: p.pokedex.length
  }));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.evolutions !== a.evolutions) return b.evolutions - a.evolutions;
    if (b.pokemonCount !== a.pokemonCount) return b.pokemonCount - a.pokemonCount;
    return 0;
  });

  const top = scored[0];
  const winners = scored.filter(
    (s) => s.score === top.score && s.evolutions === top.evolutions && s.pokemonCount === top.pokemonCount
  );

  return { rankings: scored, winners: winners.map((w) => w.id) };
}

function finishTurnOrPromptEvolution(state, skipEvolutionCheck = false) {
  const player = state.players[state.currentTurnIndex];

  // Check token limit (>10 requires discard before evolution!)
  if (totalTokens(player.tokens) > 10) {
    state.phase = 'discard';
    return;
  }

  // Check evolution phase
  if (!skipEvolutionCheck) {
    const evos = getAvailableEvolutions(state, player);
    if (evos.length > 0) {
      state.phase = 'evolve';
      return;
    }
  }

  // Check final round trigger
  const score = getPlayerScore(player);
  if (!state.finalRound && score >= state.targetScore) {
    state.finalRound = true;
    state.finalRoundTriggeredBy = player.id;
    addLog(
      state,
      `⚡ ${player.name}님이 ${score}점을 달성했습니다! 마지막 라운드가 시작됩니다!`,
      'milestone',
      player.id
    );
  }

  // Advance turn
  const nextIndex = (state.currentTurnIndex + 1) % state.players.length;
  if (state.finalRound && nextIndex === state.startingPlayerIndex) {
    state.phase = 'finished';
    const { rankings, winners } = computeRankings(state);
    state.rankings = rankings;
    state.winners = winners;
    const winnerNames = rankings
      .filter((r) => winners.includes(r.id))
      .map((r) => `${r.name}(${r.score}점)`)
      .join(', ');
    addLog(state, `🏆 게임 종료! 우승: ${winnerNames}`, 'victory');
    return;
  }

  state.currentTurnIndex = nextIndex;
  state.turnNumber += 1;
  if (nextIndex === state.startingPlayerIndex) {
    state.roundNumber += 1;
  }
  state.phase = 'action';
  state.turnStartedAt = Date.now();
}

function hasAnyLegalMainAction(state, player) {
  // Can take at least 1 non-purple token?
  for (const c of BALL_COLORS) {
    if (state.supply[c] > 0) return true;
  }
  // Can reserve?
  if (player.reserved.length < 3) {
    for (const tk of ['level1', 'level2', 'level3']) {
      if (state.board[tk].some(Boolean) || state.decks[tk].length > 0) return true;
    }
  }
  // Can catch?
  for (const tk of ['level1', 'level2', 'level3', 'rare', 'legendary']) {
    for (const c of state.board[tk]) {
      if (c && calculatePayment(player, c).affordable) return true;
    }
  }
  for (const res of player.reserved) {
    if (calculatePayment(player, res.card).affordable) return true;
  }
  return false;
}

function applyAction(state, playerId, action) {
  if (state.phase === 'finished') {
    return { ok: false, error: '이미 종료된 게임입니다.' };
  }

  const player = state.players[state.currentTurnIndex];
  if (!player || player.id !== playerId) {
    return { ok: false, error: '지금은 내 차례가 아닙니다.' };
  }

  // ---- DISCARD PHASE ----
  if (state.phase === 'discard') {
    if (action.type !== 'discard_tokens') {
      return { ok: false, error: '볼 토큰이 10개를 초과했습니다. 먼저 토큰을 반납해 주세요.' };
    }
    const toReturn = action.tokens || {};
    const excess = totalTokens(player.tokens) - 10;
    let returnSum = 0;
    for (const c of ALL_COLORS) {
      const n = Number(toReturn[c] || 0);
      if (!Number.isInteger(n) || n < 0) return { ok: false, error: '올바른 토큰 개수가 아닙니다.' };
      if (n > (player.tokens[c] || 0)) return { ok: false, error: '보유한 토큰보다 많이 반납할 수 없습니다.' };
      returnSum += n;
    }
    if (returnSum !== excess) {
      return { ok: false, error: `정확히 ${excess}개의 토큰을 반납해야 합니다.` };
    }
    for (const c of ALL_COLORS) {
      const n = Number(toReturn[c] || 0);
      if (n > 0) {
        player.tokens[c] -= n;
        state.supply[c] += n;
      }
    }
    addLog(state, `${player.name}님이 토큰을 반납했습니다 (${formatTokenList(toReturn)}).`, 'discard', player.id);
    state.lastAction = { type: 'discard_tokens', playerId: player.id, tokens: toReturn, ts: Date.now() };
    finishTurnOrPromptEvolution(state, false);
    return { ok: true };
  }

  // ---- EVOLVE PHASE ----
  if (state.phase === 'evolve') {
    if (action.type === 'skip_evolution') {
      addLog(state, `${player.name}님이 진화를 건너뛰었습니다.`, 'info', player.id);
      state.lastAction = { type: 'skip_evolution', playerId: player.id, ts: Date.now() };
      finishTurnOrPromptEvolution(state, true);
      return { ok: true };
    }

    if (action.type !== 'evolve_pokemon') {
      return { ok: false, error: '진화할 포켓몬을 선택하거나 건너뛰기를 눌러 주세요.' };
    }

    const evos = getAvailableEvolutions(state, player);
    const match = evos.find((e) => {
      if (e.baseCard.id !== action.baseCardId) return false;
      if (e.targetSource !== action.targetSource) return false;
      if (e.targetSource === 'board') {
        return e.targetTierKey === action.targetTierKey && e.targetSlotIndex === action.targetSlotIndex;
      }
      return e.targetCardId === action.targetCardId;
    });

    if (!match) {
      return { ok: false, error: '선택한 포켓몬은 현재 진화 조건을 충족하지 않습니다.' };
    }

    // Move baseCard under Trainer Tile
    const baseIdx = player.caught.findIndex((c) => c.id === match.baseCard.id);
    const [removedBase] = player.caught.splice(baseIdx, 1);
    player.evolvedUnderTile.push(removedBase);

    // Acquire evolved card
    let evolvedCard;
    if (match.targetSource === 'board') {
      evolvedCard = state.board[match.targetTierKey][match.targetSlotIndex];
      state.board[match.targetTierKey][match.targetSlotIndex] = state.decks[match.targetTierKey].pop() || null;
    } else {
      const rIdx = player.reserved.findIndex((r) => r.card.id === match.targetCardId);
      const [removedRes] = player.reserved.splice(rIdx, 1);
      evolvedCard = removedRes.card;
    }

    player.caught.push(evolvedCard);
    recordPokedex(player, evolvedCard.dexId);

    addLog(
      state,
      `✨ 진화 성공! ${player.name}님의 ${removedBase.name} → ${evolvedCard.name}(${evolvedCard.points}점)!`,
      'evolve',
      player.id
    );
    state.lastAction = {
      type: 'evolve_pokemon',
      playerId: player.id,
      fromName: removedBase.name,
      toName: evolvedCard.name,
      toCard: evolvedCard,
      ts: Date.now()
    };
    finishTurnOrPromptEvolution(state, true);
    return { ok: true };
  }

  // ---- MAIN ACTION PHASE ----
  if (action.type === 'take_tokens') {
    const colors = Array.isArray(action.colors) ? action.colors : [];
    if (colors.length === 0 || colors.length > 3) {
      return { ok: false, error: '볼 토큰은 서로 다른 색 3개 또는 같은 색 2개를 가져올 수 있습니다.' };
    }
    for (const c of colors) {
      if (!BALL_COLORS.includes(c)) {
        return { ok: false, error: '마스터볼은 직접 가져올 수 없습니다 (포켓몬 찜하기로 획득).' };
      }
    }

    const uniqueColors = [...new Set(colors)];
    const availableRegularColors = BALL_COLORS.filter((c) => state.supply[c] > 0);

    if (colors.length === 2 && uniqueColors.length === 1) {
      // Take 2 of the same color: requires >= 4 in supply!
      const c = uniqueColors[0];
      if (state.supply[c] < 4) {
        return { ok: false, error: `같은 색 볼 2개를 가져오려면 공급처에 최소 4개 이상 남아 있어야 합니다.` };
      }
      state.supply[c] -= 2;
      player.tokens[c] += 2;
    } else if (uniqueColors.length === colors.length) {
      // Distinct colors: must be 3, or if fewer than 3 regular colors remain in supply, all remaining distinct colors
      const expected = Math.min(3, availableRegularColors.length);
      if (colors.length !== expected) {
        return { ok: false, error: `서로 다른 색 볼을 ${expected}개 선택해 주세요.` };
      }
      for (const c of colors) {
        if (state.supply[c] < 1) {
          return { ok: false, error: `${BALL_META[c].name}이(가) 공급처에 부족합니다.` };
        }
      }
      for (const c of colors) {
        state.supply[c] -= 1;
        player.tokens[c] += 1;
      }
    } else {
      return { ok: false, error: '서로 다른 색 3개 또는 같은 색 2개만 가져올 수 있습니다.' };
    }

    addLog(state, `${player.name}님이 볼 토큰 획득: ${formatTokenList(colors)}`, 'tokens', player.id);
    state.lastAction = { type: 'take_tokens', playerId: player.id, colors, ts: Date.now() };
    finishTurnOrPromptEvolution(state, false);
    return { ok: true };
  }

  if (action.type === 'reserve_card') {
    if (player.reserved.length >= 3) {
      return { ok: false, error: '찜한 포켓몬은 최대 3장까지만 보관할 수 있습니다.' };
    }

    const tierKey = action.tierKey;
    if (!['level1', 'level2', 'level3'].includes(tierKey)) {
      return { ok: false, error: '희귀 및 전설·환상 포켓몬은 찜할 수 없습니다.' };
    }

    let card = null;
    let blind = false;

    if (action.source === 'board') {
      const idx = Number(action.slotIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= state.board[tierKey].length) {
        return { ok: false, error: '올바른 카드 위치가 아닙니다.' };
      }
      card = state.board[tierKey][idx];
      if (!card) return { ok: false, error: '해당 슬롯에 카드가 없습니다.' };
      state.board[tierKey][idx] = state.decks[tierKey].pop() || null;
    } else if (action.source === 'deck') {
      if (state.decks[tierKey].length === 0) {
        return { ok: false, error: '해당 단계의 카드 더미가 비어 있습니다.' };
      }
      card = state.decks[tierKey].pop();
      blind = true;
    } else {
      return { ok: false, error: '올바른 찜하기 방식이 아닙니다.' };
    }

    player.reserved.push({ card, blind });
    let gotMaster = false;
    if (state.supply.purple > 0) {
      state.supply.purple -= 1;
      player.tokens.purple += 1;
      gotMaster = true;
    }

    const tierLabel = tierKey === 'level1' ? '1단계' : tierKey === 'level2' ? '2단계' : '3단계';
    const cardLabel = blind ? `${tierLabel} 비공개 카드` : card.name;
    addLog(
      state,
      `${player.name}님이 ${cardLabel}을(를) 찜했습니다${gotMaster ? ' (+마스터볼 1개)' : ''}.`,
      'reserve',
      player.id
    );
    state.lastAction = {
      type: 'reserve_card',
      playerId: player.id,
      blind,
      cardName: cardLabel,
      gotMaster,
      ts: Date.now()
    };
    finishTurnOrPromptEvolution(state, false);
    return { ok: true };
  }

  if (action.type === 'catch_card') {
    let card = null;
    let fromReservedIdx = -1;
    let tierKey = null;
    let slotIndex = -1;

    if (action.source === 'board') {
      tierKey = action.tierKey;
      slotIndex = Number(action.slotIndex);
      if (!state.board[tierKey] || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= state.board[tierKey].length) {
        return { ok: false, error: '올바른 카드 위치가 아닙니다.' };
      }
      card = state.board[tierKey][slotIndex];
      if (!card) return { ok: false, error: '해당 슬롯에 포켓몬이 없습니다.' };
    } else if (action.source === 'reserved') {
      fromReservedIdx = player.reserved.findIndex((r) => r.card.id === action.cardId);
      if (fromReservedIdx === -1) return { ok: false, error: '찜한 목록에서 해당 포켓몬을 찾을 수 없습니다.' };
      card = player.reserved[fromReservedIdx].card;
    } else {
      return { ok: false, error: '올바른 포획 대상이 아닙니다.' };
    }

    const { affordable, payment } = calculatePayment(player, card);
    if (!affordable) {
      if (card.requiresMasterBall && (player.tokens.purple || 0) < (card.cost.purple || 1)) {
        return { ok: false, error: '희귀/전설 포켓몬을 잡으려면 마스터볼이 반드시 필요합니다!' };
      }
      return { ok: false, error: '보유한 볼 토큰과 보너스가 부족하여 포획할 수 없습니다.' };
    }

    // Pay tokens back to supply
    for (const c of ALL_COLORS) {
      if (payment[c] > 0) {
        player.tokens[c] -= payment[c];
        state.supply[c] += payment[c];
      }
    }

    // Move card
    if (action.source === 'board') {
      state.board[tierKey][slotIndex] = state.decks[tierKey].pop() || null;
    } else {
      player.reserved.splice(fromReservedIdx, 1);
    }

    player.caught.push(card);
    recordPokedex(player, card.dexId);

    const specialTag =
      card.tierKey === 'legendary' ? '🌟 전설 포켓몬 ' : card.tierKey === 'rare' ? '💎 희귀 포켓몬 ' : '';
    const ptsText = card.points > 0 ? ` (+${card.points}점)` : '';
    addLog(
      state,
      `${player.name}님이 ${specialTag}${card.name}을(를) 포획했습니다!${ptsText}`,
      card.tierKey === 'legendary' ? 'legendary' : 'catch',
      player.id
    );
    state.lastAction = {
      type: 'catch_card',
      playerId: player.id,
      card,
      payment,
      ts: Date.now()
    };
    finishTurnOrPromptEvolution(state, false);
    return { ok: true };
  }

  if (action.type === 'pass') {
    if (!action.forceTimeout && hasAnyLegalMainAction(state, player)) {
      return { ok: false, error: '수행 가능한 행동이 남아 있어 턴을 넘길 수 없습니다.' };
    }
    addLog(
      state,
      action.forceTimeout
        ? `⏱️ 시간 초과로 ${player.name}님의 차례가 자동으로 넘어갔습니다.`
        : `${player.name}님이 행동할 수 없어 차례를 넘겼습니다.`,
      'info',
      player.id
    );
    state.lastAction = { type: 'pass', playerId: player.id, ts: Date.now() };
    finishTurnOrPromptEvolution(state, false);
    return { ok: true };
  }

  return { ok: false, error: '알 수 없는 행동입니다.' };
}

function sanitizeGameForViewer(state, viewerId) {
  const currentPlayer = state.players[state.currentTurnIndex];
  const availableEvolutions =
    state.phase === 'evolve' && currentPlayer && currentPlayer.id === viewerId
      ? getAvailableEvolutions(state, currentPlayer).map((e) => ({
          baseCardId: e.baseCard.id,
          baseCard: e.baseCard,
          targetCard: e.targetCard,
          targetSource: e.targetSource,
          targetTierKey: e.targetTierKey,
          targetSlotIndex: e.targetSlotIndex,
          targetCardId: e.targetCardId
        }))
      : [];

  return {
    id: state.id,
    targetScore: state.targetScore,
    turnTimeLimit: state.turnTimeLimit,
    supply: { ...state.supply },
    deckCounts: {
      level1: state.decks.level1.length,
      level2: state.decks.level2.length,
      level3: state.decks.level3.length,
      rare: state.decks.rare.length,
      legendary: state.decks.legendary.length
    },
    board: {
      level1: state.board.level1,
      level2: state.board.level2,
      level3: state.board.level3,
      rare: state.board.rare,
      legendary: state.board.legendary
    },
    players: state.players.map((p) => {
      const isSelf = p.id === viewerId;
      return {
        id: p.id,
        name: p.name,
        isAI: p.isAI,
        aiDifficulty: p.aiDifficulty,
        trainerId: p.trainerId,
        seatIndex: p.seatIndex,
        tokens: { ...p.tokens },
        totalTokens: totalTokens(p.tokens),
        bonuses: getPlayerBonuses(p),
        score: getPlayerScore(p),
        caught: p.caught,
        evolvedCount: p.evolvedUnderTile.length,
        evolvedUnderTile: p.evolvedUnderTile.map((c) => ({
          id: c.id,
          dexId: c.dexId,
          name: c.name,
          artwork: c.artwork
        })),
        pokedex: p.pokedex,
        reserved: p.reserved.map((r) => {
          if (!r.blind || isSelf || state.phase === 'finished') {
            return { blind: r.blind, hidden: false, card: r.card };
          }
          return {
            blind: true,
            hidden: true,
            tier: r.card.tier,
            tierKey: r.card.tierKey
          };
        })
      };
    }),
    startingPlayerIndex: state.startingPlayerIndex,
    currentTurnIndex: state.currentTurnIndex,
    currentPlayerId: currentPlayer ? currentPlayer.id : null,
    turnNumber: state.turnNumber,
    roundNumber: state.roundNumber,
    phase: state.phase,
    finalRound: state.finalRound,
    finalRoundTriggeredBy: state.finalRoundTriggeredBy,
    winners: state.winners,
    rankings: state.rankings,
    lastAction: state.lastAction,
    turnStartedAt: state.turnStartedAt,
    availableEvolutions,
    logs: state.logs.slice(-50)
  };
}

module.exports = {
  createGame,
  applyAction,
  sanitizeGameForViewer,
  calculatePayment,
  getPlayerBonuses,
  getPlayerScore,
  getAvailableEvolutions,
  totalTokens,
  hasAnyLegalMainAction
};
