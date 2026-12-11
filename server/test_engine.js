'use strict';

const assert = require('assert');
const { ALL_CARDS, BALL_COLORS } = require('./cards');
const { createGame, applyAction, getPlayerBonuses, getAvailableEvolutions } = require('./gameEngine');
const { decideAIAction } = require('./aiBot');

console.log('1. Checking 90-card deck composition...');
assert.strictEqual(ALL_CARDS.length, 90, 'Must have exactly 90 cards');
assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level1').length, 35, '35 level1 cards');
assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level2').length, 30, '30 level2 cards');
assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level3').length, 15, '15 level3 cards');
assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'rare').length, 5, '5 rare cards');
assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'legendary').length, 5, '5 legendary cards');

for (const color of BALL_COLORS) {
  assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level1' && c.bonusColor === color).length, 7);
  assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level2' && c.bonusColor === color).length, 6);
  assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'level3' && c.bonusColor === color).length, 3);
  assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'rare' && c.bonusColor === color).length, 1);
  assert.strictEqual(ALL_CARDS.filter((c) => c.tierKey === 'legendary' && c.bonusColor === color).length, 1);
}

for (const c of ALL_CARDS) {
  if (c.tierKey === 'level1' || c.tierKey === 'level2') {
    assert.ok(
      typeof c.evolvesToArtwork === 'string' && c.evolvesToArtwork.includes(`/${c.evolvesToDexId}.png`),
      `Card ${c.id} must have valid evolvesToArtwork`
    );
  } else {
    assert.strictEqual(c.evolvesToArtwork, null, `Card ${c.id} should not have evolvesToArtwork`);
  }
}

console.log('2. Checking Rare/Legendary reserve ban and Master Ball requirement...');
const testGame = createGame(
  [
    { id: 'p1', name: 'A', isAI: false },
    { id: 'p2', name: 'B', isAI: false }
  ],
  { targetScore: 18 }
);
const curId = testGame.players[testGame.currentTurnIndex].id;
const resRare = applyAction(testGame, curId, { type: 'reserve_card', source: 'board', tierKey: 'rare', slotIndex: 0 });
assert.strictEqual(resRare.ok, false, 'Cannot reserve rare card');
const resLeg = applyAction(testGame, curId, { type: 'reserve_card', source: 'board', tierKey: 'legendary', slotIndex: 0 });
assert.strictEqual(resLeg.ok, false, 'Cannot reserve legendary card');

// Give player infinite regular tokens & bonuses, 0 purple -> still cannot catch Rare card!
const curPlayer = testGame.players[testGame.currentTurnIndex];
for (const c of BALL_COLORS) curPlayer.tokens[c] = 10;
curPlayer.tokens.purple = 0;
const catchRareNoMaster = applyAction(testGame, curId, { type: 'catch_card', source: 'board', tierKey: 'rare', slotIndex: 0 });
assert.strictEqual(catchRareNoMaster.ok, false, 'Cannot catch Rare card without Master Ball');

// Give 1 Master Ball -> now catchable!
curPlayer.tokens.purple = 1;
const catchRareWithMaster = applyAction(testGame, curId, { type: 'catch_card', source: 'board', tierKey: 'rare', slotIndex: 0 });
assert.strictEqual(catchRareWithMaster.ok, true, 'Should catch Rare card with Master Ball');
assert.strictEqual(curPlayer.caught[0].bonusCount, 2, 'Rare card grants 2 bonuses');

console.log('3. Checking Evolution rule (bonuses only, moves pre-evo under trainer tile)...');
const evoGame = createGame(
  [
    { id: 'p1', name: 'A', isAI: false },
    { id: 'p2', name: 'B', isAI: false }
  ],
  { targetScore: 18 }
);
const ep = evoGame.players[evoGame.currentTurnIndex];
const charmander = ALL_CARDS.find((c) => c.dexId === 4);
const charmeleon = ALL_CARDS.find((c) => c.dexId === 5);
ep.caught.push(charmander);
// Put charmeleon face-up on board
evoGame.board.level2[0] = charmeleon;
// Give tokens only (not bonuses) -> should NOT evolve!
ep.tokens[charmander.evolutionReq.color] = 5;
assert.strictEqual(getAvailableEvolutions(evoGame, ep).length, 0, 'Tokens cannot satisfy evolution');
// Give enough bonus cards of req color -> SHOULD evolve!
const filler = ALL_CARDS.filter((c) => c.bonusColor === charmander.evolutionReq.color && c.tierKey === 'rare')[0];
ep.caught.push(filler, filler);
const evos = getAvailableEvolutions(evoGame, ep);
assert.ok(evos.length >= 1, 'Bonuses satisfy evolution');

console.log('4. Simulating 5 full 4-player AI games (2 hard, 2 normal) to completion...');
for (let g = 0; g < 5; g++) {
  const sim = createGame(
    [
      { id: 'ai1', name: 'AI-1', isAI: true, aiDifficulty: 'hard' },
      { id: 'ai2', name: 'AI-2', isAI: true, aiDifficulty: 'normal' },
      { id: 'ai3', name: 'AI-3', isAI: true, aiDifficulty: 'hard' },
      { id: 'ai4', name: 'AI-4', isAI: true, aiDifficulty: 'easy' }
    ],
    { targetScore: 18 }
  );
  let steps = 0;
  let totalEvolutions = 0;
  while (sim.phase !== 'finished' && steps < 400) {
    const p = sim.players[sim.currentTurnIndex];
    const act = decideAIAction(sim, p.id);
    const res = applyAction(sim, p.id, act);
    assert.strictEqual(res.ok, true, `AI action failed: ${res.error} (${JSON.stringify(act)})`);
    if (act.type === 'evolve_pokemon') totalEvolutions++;
    steps++;
  }
  assert.strictEqual(sim.phase, 'finished', `Game ${g + 1} should finish within 400 steps`);
  const top = sim.rankings[0];
  console.log(
    `   Game #${g + 1}: finished in ${sim.roundNumber} rounds (${steps} steps), winner=${top.name} (${top.score}pts, ${top.evolutions} evos), total evos=${totalEvolutions}`
  );
}

console.log('✅ All Pokemon Splendor engine & AI tests passed!');
