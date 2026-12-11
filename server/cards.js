'use strict';

const BALL_COLORS = ['red', 'blue', 'black', 'pink', 'yellow'];
const ALL_COLORS = ['red', 'blue', 'black', 'pink', 'yellow', 'purple'];

const BALL_META = {
  red: { id: 'red', name: '몬스터볼', eng: 'Poké Ball', hex: '#E3350D', light: '#FDE8E4' },
  blue: { id: 'blue', name: '슈퍼볼', eng: 'Great Ball', hex: '#2B72C9', light: '#E3EFFD' },
  black: { id: 'black', name: '하이퍼볼', eng: 'Ultra Ball', hex: '#383B42', light: '#ECEEF2' },
  pink: { id: 'pink', name: '힐볼', eng: 'Heal Ball', hex: '#E45A92', light: '#FCE7F0' },
  yellow: { id: 'yellow', name: '퀵볼', eng: 'Quick Ball', hex: '#E8A817', light: '#FEF6DF' },
  purple: { id: 'purple', name: '마스터볼', eng: 'Master Ball', hex: '#7C3AED', light: '#F1E8FE' }
};

const TRAINERS = [
  { id: 'ash', name: '지우 & 피카츄', shortName: '지우', partnerId: 25, color: '#D93829', accent: '#F5B82E' },
  { id: 'misty', name: '이슬 & 고라파덕', shortName: '이슬', partnerId: 54, color: '#2B72C9', accent: '#56B4E9' },
  { id: 'brock', name: '웅 & 롱스톤', shortName: '웅', partnerId: 95, color: '#5E6E47', accent: '#9B8562' },
  { id: 'rocket', name: '로사·로이 & 나옹', shortName: '로켓단', partnerId: 52, color: '#583A7E', accent: '#E45A92' }
];

function artworkUrl(dexId) {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dexId}.png`;
}

// 15 official Gen-1 3-stage families from Splendor: Pokémon (Korea Boardgames / Space Cowboys)
// 3 families per Pokéball bonus color (perfect 5-color symmetry)
const FAMILIES = [
  // RED (몬스터볼)
  {
    color: 'red',
    s1: { dexId: 4, name: '파이리', eng: 'Charmander' },
    s2: { dexId: 5, name: '리자드', eng: 'Charmeleon' },
    s3: { dexId: 6, name: '리자몽', eng: 'Charizard' }
  },
  {
    color: 'red',
    s1: { dexId: 16, name: '구구', eng: 'Pidgey' },
    s2: { dexId: 17, name: '피죤', eng: 'Pidgeotto' },
    s3: { dexId: 18, name: '피죤투', eng: 'Pidgeot' }
  },
  {
    color: 'red',
    s1: { dexId: 66, name: '알통몬', eng: 'Machop' },
    s2: { dexId: 67, name: '근육몬', eng: 'Machoke' },
    s3: { dexId: 68, name: '괴력몬', eng: 'Machamp' }
  },

  // BLUE (슈퍼볼)
  {
    color: 'blue',
    s1: { dexId: 7, name: '꼬부기', eng: 'Squirtle' },
    s2: { dexId: 8, name: '어니부기', eng: 'Wartortle' },
    s3: { dexId: 9, name: '거북왕', eng: 'Blastoise' }
  },
  {
    color: 'blue',
    s1: { dexId: 60, name: '발챙이', eng: 'Poliwag' },
    s2: { dexId: 61, name: '슈룩챙이', eng: 'Poliwhirl' },
    s3: { dexId: 62, name: '강챙이', eng: 'Poliwrath' }
  },
  {
    color: 'blue',
    s1: { dexId: 147, name: '미뇽', eng: 'Dratini' },
    s2: { dexId: 148, name: '신뇽', eng: 'Dragonair' },
    s3: { dexId: 149, name: '망나뇽', eng: 'Dragonite' }
  },

  // PINK (힐볼)
  {
    color: 'pink',
    s1: { dexId: 1, name: '이상해씨', eng: 'Bulbasaur' },
    s2: { dexId: 2, name: '이상해풀', eng: 'Ivysaur' },
    s3: { dexId: 3, name: '이상해꽃', eng: 'Venusaur' }
  },
  {
    color: 'pink',
    s1: { dexId: 69, name: '모다피', eng: 'Bellsprout' },
    s2: { dexId: 70, name: '우츠동', eng: 'Weepinbell' },
    s3: { dexId: 71, name: '우츠보트', eng: 'Victreebel' }
  },
  {
    color: 'pink',
    s1: { dexId: 43, name: '뚜벅쵸', eng: 'Oddish' },
    s2: { dexId: 44, name: '냄새꼬', eng: 'Gloom' },
    s3: { dexId: 45, name: '라플레시아', eng: 'Vileplume' }
  },

  // YELLOW (퀵볼)
  {
    color: 'yellow',
    s1: { dexId: 10, name: '캐터피', eng: 'Caterpie' },
    s2: { dexId: 11, name: '단데기', eng: 'Metapod' },
    s3: { dexId: 12, name: '버터플', eng: 'Butterfree' }
  },
  {
    color: 'yellow',
    s1: { dexId: 63, name: '캐이시', eng: 'Abra' },
    s2: { dexId: 64, name: '윤겔라', eng: 'Kadabra' },
    s3: { dexId: 65, name: '후딘', eng: 'Alakazam' }
  },
  {
    color: 'yellow',
    s1: { dexId: 13, name: '뿔충이', eng: 'Weedle' },
    s2: { dexId: 14, name: '딱충이', eng: 'Kakuna' },
    s3: { dexId: 15, name: '독침붕', eng: 'Beedrill' }
  },

  // BLACK (하이퍼볼)
  {
    color: 'black',
    s1: { dexId: 92, name: '고오스', eng: 'Gastly' },
    s2: { dexId: 93, name: '고우스트', eng: 'Haunter' },
    s3: { dexId: 94, name: '팬텀', eng: 'Gengar' }
  },
  {
    color: 'black',
    s1: { dexId: 29, name: '니드런♀', eng: 'Nidoran♀' },
    s2: { dexId: 30, name: '니드리나', eng: 'Nidorina' },
    s3: { dexId: 31, name: '니드퀸', eng: 'Nidoqueen' }
  },
  {
    color: 'black',
    s1: { dexId: 74, name: '꼬마돌', eng: 'Geodude' },
    s2: { dexId: 75, name: '데구리', eng: 'Graveler' },
    s3: { dexId: 76, name: '딱구리', eng: 'Golem' }
  }
];

function rotateColor(color, shift) {
  const idx = BALL_COLORS.indexOf(color);
  return BALL_COLORS[(idx + shift + BALL_COLORS.length) % BALL_COLORS.length];
}

function buildCost(baseColor, spec) {
  const cost = {};
  for (const [shift, amount] of Object.entries(spec)) {
    if (shift === 'purple') {
      cost.purple = amount;
    } else {
      const c = rotateColor(baseColor, Number(shift));
      cost[c] = (cost[c] || 0) + amount;
    }
  }
  return cost;
}

function buildAllCards() {
  const cards = [];
  let seq = 1;

  // For each color, get its 3 families
  for (const color of BALL_COLORS) {
    const fams = FAMILIES.filter((f) => f.color === color);

    // ---- LEVEL 1: 7 cards per color (35 total) ----
    // Templates balanced directly on classic Splendor Tier 1 + official Pokémon Splendor evolution reqs
    const lv1Specs = [
      { famIdx: 0, points: 0, cost: { 1: 1, 2: 1, 3: 1, 4: 1 }, evoShift: 0, evoCount: 3 },
      { famIdx: 0, points: 0, cost: { 1: 2, 2: 1 }, evoShift: 1, evoCount: 3 },
      { famIdx: 0, points: 1, cost: { 2: 4 }, evoShift: 2, evoCount: 4 },
      { famIdx: 1, points: 0, cost: { 2: 1, 3: 2, 4: 1 }, evoShift: 3, evoCount: 3 },
      { famIdx: 1, points: 0, cost: { 3: 3 }, evoShift: 4, evoCount: 3 },
      { famIdx: 2, points: 0, cost: { 1: 2, 4: 2 }, evoShift: 0, evoCount: 3 },
      { famIdx: 2, points: 0, cost: { 1: 1, 2: 2, 3: 1, 4: 1 }, evoShift: 2, evoCount: 3 }
    ];

    for (const spec of lv1Specs) {
      const fam = fams[spec.famIdx];
      cards.push({
        id: `L1-${seq++}`,
        tier: 1,
        tierKey: 'level1',
        dexId: fam.s1.dexId,
        name: fam.s1.name,
        eng: fam.s1.eng,
        artwork: artworkUrl(fam.s1.dexId),
        bonusColor: color,
        bonusCount: 1,
        points: spec.points,
        cost: buildCost(color, spec.cost),
        evolvesToDexId: fam.s2.dexId,
        evolvesToName: fam.s2.name,
        evolvesToArtwork: artworkUrl(fam.s2.dexId),
        evolutionReq: {
          color: rotateColor(color, spec.evoShift),
          count: spec.evoCount
        },
        requiresMasterBall: false,
        canReserve: true
      });
    }

    // ---- LEVEL 2: 6 cards per color (30 total) ----
    const lv2Specs = [
      { famIdx: 0, points: 1, cost: { 0: 2, 1: 2, 2: 3 }, evoShift: 0, evoCount: 4 },
      { famIdx: 0, points: 2, cost: { 1: 5 }, evoShift: 1, evoCount: 4 },
      { famIdx: 1, points: 1, cost: { 2: 3, 3: 2, 4: 2 }, evoShift: 2, evoCount: 4 },
      { famIdx: 1, points: 2, cost: { 1: 1, 2: 4, 3: 2 }, evoShift: 3, evoCount: 4 },
      { famIdx: 2, points: 2, cost: { 3: 5, 4: 3 }, evoShift: 4, evoCount: 5 },
      { famIdx: 2, points: 3, cost: { 0: 6 }, evoShift: 0, evoCount: 5 }
    ];

    for (const spec of lv2Specs) {
      const fam = fams[spec.famIdx];
      cards.push({
        id: `L2-${seq++}`,
        tier: 2,
        tierKey: 'level2',
        dexId: fam.s2.dexId,
        name: fam.s2.name,
        eng: fam.s2.eng,
        artwork: artworkUrl(fam.s2.dexId),
        bonusColor: color,
        bonusCount: 1,
        points: spec.points,
        cost: buildCost(color, spec.cost),
        evolvesToDexId: fam.s3.dexId,
        evolvesToName: fam.s3.name,
        evolvesToArtwork: artworkUrl(fam.s3.dexId),
        evolutionReq: {
          color: rotateColor(color, spec.evoShift),
          count: spec.evoCount
        },
        requiresMasterBall: false,
        canReserve: true
      });
    }

    // ---- LEVEL 3: 3 cards per color (15 total) ----
    const lv3Specs = [
      { famIdx: 0, points: 3, cost: { 1: 3, 2: 3, 3: 5, 4: 3 } },
      { famIdx: 1, points: 4, cost: { 0: 3, 1: 6, 4: 3 } },
      { famIdx: 2, points: 5, cost: { 0: 3, 2: 7 } }
    ];

    for (const spec of lv3Specs) {
      const fam = fams[spec.famIdx];
      cards.push({
        id: `L3-${seq++}`,
        tier: 3,
        tierKey: 'level3',
        dexId: fam.s3.dexId,
        name: fam.s3.name,
        eng: fam.s3.eng,
        artwork: artworkUrl(fam.s3.dexId),
        bonusColor: color,
        bonusCount: 1,
        points: spec.points,
        cost: buildCost(color, spec.cost),
        evolvesToDexId: null,
        evolvesToName: null,
        evolvesToArtwork: null,
        evolutionReq: null,
        requiresMasterBall: false,
        canReserve: true
      });
    }
  }

  // ---- RARE POKÉMON: 5 cards (1 per color, 0 VP, +2 permanent bonus, requires 1 Master Ball) ----
  const rareList = [
    { dexId: 131, name: '라프라스', eng: 'Lapras', color: 'red', cost: { blue: 2, yellow: 2, purple: 1 } },
    { dexId: 143, name: '잠만보', eng: 'Snorlax', color: 'blue', cost: { pink: 2, black: 2, purple: 1 } },
    { dexId: 142, name: '프테라', eng: 'Aerodactyl', color: 'black', cost: { red: 2, yellow: 2, purple: 1 } },
    { dexId: 132, name: '메타몽', eng: 'Ditto', color: 'pink', cost: { blue: 2, red: 2, purple: 1 } },
    { dexId: 133, name: '이브이', eng: 'Eevee', color: 'yellow', cost: { black: 2, pink: 2, purple: 1 } }
  ];

  for (const r of rareList) {
    cards.push({
      id: `R-${seq++}`,
      tier: 4,
      tierKey: 'rare',
      dexId: r.dexId,
      name: r.name,
      eng: r.eng,
      artwork: artworkUrl(r.dexId),
      bonusColor: r.color,
      bonusCount: 2,
      points: 0,
      cost: { ...r.cost },
      evolvesToDexId: null,
      evolvesToName: null,
      evolvesToArtwork: null,
      evolutionReq: null,
      requiresMasterBall: true,
      canReserve: false
    });
  }

  // ---- LEGENDARY / MYTHICAL POKÉMON: 5 cards (1 per color, 5 VP, +2 permanent bonus, requires 1 Master Ball) ----
  const legendaryList = [
    { dexId: 146, name: '파이어', eng: 'Moltres', color: 'red', cost: { red: 3, yellow: 4, black: 3, purple: 1 } },
    { dexId: 144, name: '프리져', eng: 'Articuno', color: 'blue', cost: { blue: 3, pink: 4, yellow: 3, purple: 1 } },
    { dexId: 150, name: '뮤츠', eng: 'Mewtwo', color: 'black', cost: { black: 3, red: 4, blue: 3, purple: 1 } },
    { dexId: 151, name: '뮤', eng: 'Mew', color: 'pink', cost: { pink: 3, black: 4, red: 3, purple: 1 } },
    { dexId: 145, name: '썬더', eng: 'Zapdos', color: 'yellow', cost: { yellow: 3, blue: 4, pink: 3, purple: 1 } }
  ];

  for (const l of legendaryList) {
    cards.push({
      id: `LEG-${seq++}`,
      tier: 5,
      tierKey: 'legendary',
      dexId: l.dexId,
      name: l.name,
      eng: l.eng,
      artwork: artworkUrl(l.dexId),
      bonusColor: l.color,
      bonusCount: 2,
      points: 5,
      cost: { ...l.cost },
      evolvesToDexId: null,
      evolvesToName: null,
      evolvesToArtwork: null,
      evolutionReq: null,
      requiresMasterBall: true,
      canReserve: false
    });
  }

  return cards;
}

const ALL_CARDS = buildAllCards();

// Unique Pokédex catalog (55 distinct Gen-1 Pokémon appearing in the 90-card set)
const POKEDEX_CATALOG = (() => {
  const seen = new Map();
  for (const c of ALL_CARDS) {
    if (!seen.has(c.dexId)) {
      seen.set(c.dexId, {
        dexId: c.dexId,
        name: c.name,
        eng: c.eng,
        artwork: c.artwork,
        tierKey: c.tierKey,
        bonusColor: c.bonusColor
      });
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.dexId - b.dexId);
})();

module.exports = {
  BALL_COLORS,
  ALL_COLORS,
  BALL_META,
  TRAINERS,
  ALL_CARDS,
  POKEDEX_CATALOG,
  artworkUrl
};
