(function (global) {
  'use strict';

  const BALL_INFO = {
    red: { name: '몬스터볼', short: '몬스터', hex: '#DF2910', dark: '#A61B07', tint: '#FDE8E4' },
    blue: { name: '슈퍼볼', short: '슈퍼', hex: '#2B72C9', dark: '#1D5091', tint: '#E3EFFD' },
    black: { name: '하이퍼볼', short: '하이퍼', hex: '#383B42', dark: '#1F2126', tint: '#ECEEF2' },
    pink: { name: '힐볼', short: '힐', hex: '#F056A8', dark: '#BE185D', tint: '#FCE7F3' },
    yellow: { name: '퀵볼', short: '퀵', hex: '#E8A817', dark: '#B37B06', tint: '#FEF6DF' },
    purple: { name: '마스터볼', short: '마스터', hex: '#7C3AED', dark: '#5621B8', tint: '#F1E8FE' }
  };

  function pokeballSVG(color, size = 28) {
    const uid = `pb-${color}-${Math.random().toString(36).slice(2, 7)}`;
    let topFill = '#DF2910';
    let bottomFill = '#F8FAFC';
    let details = '';
    let btnOuter = '#FFFFFF';
    let btnInner = '#E2E8F0';
    let btnInnerStroke = '#94A3B8';

    if (color === 'red') {
      topFill = '#DF2910';
      bottomFill = '#FFFFFF';
    } else if (color === 'blue') {
      topFill = '#2B72C9';
      // Great Ball red side stripes
      details = `
        <path d="M 12 22 L 26 30 L 21 37 L 9 29 Z" fill="#E3350D"/>
        <path d="M 88 22 L 74 30 L 79 37 L 91 29 Z" fill="#E3350D"/>
      `;
    } else if (color === 'black') {
      topFill = '#2F333A';
      // Ultra Ball iconic yellow H/U stripe
      details = `
        <path d="M 28 11 L 39 11 L 39 39 L 28 39 Z" fill="#F4C430"/>
        <path d="M 61 11 L 72 11 L 72 39 L 61 39 Z" fill="#F4C430"/>
        <path d="M 28 11 Q 50 4 72 11 L 72 21 Q 50 15 28 21 Z" fill="#F4C430"/>
      `;
    } else if (color === 'pink') {
      // Heal Ball: unmistakable pastel-magenta dome + soft pink lower half + bold yellow bands + vivid sky-blue center!
      topFill = '#FF74C3';
      bottomFill = '#FFD6EE';
      btnOuter = '#38BDF8';
      btnInner = '#BAE6FD';
      btnInnerStroke = '#0284C7';
      details = `
        <path d="M 10 28 Q 50 2 90 28 L 82 39 Q 50 18 18 39 Z" fill="#FDE047"/>
        <path d="M 28 74 Q 50 86 72 74 L 66 86 Q 50 94 34 86 Z" fill="#FDE047"/>
        <circle cx="24" cy="64" r="5" fill="#7DD3FC" opacity="0.9"/>
        <circle cx="76" cy="64" r="5" fill="#7DD3FC" opacity="0.9"/>
      `;
    } else if (color === 'yellow') {
      // Quick Ball golden yellow dome with crisp blue X/V accent
      topFill = '#F4BA1A';
      details = `
        <path d="M 20 17 L 36 10 L 50 32 L 64 10 L 80 17 L 58 44 L 42 44 Z" fill="#2573C4" opacity="0.95"/>
      `;
    } else if (color === 'purple') {
      topFill = '#7C3AED';
      // Master Ball pink bumps + crisp white M
      details = `
        <ellipse cx="24" cy="27" rx="10" ry="7" transform="rotate(-25 24 27)" fill="#EC4899"/>
        <ellipse cx="76" cy="27" rx="10" ry="7" transform="rotate(25 76 27)" fill="#EC4899"/>
        <text x="50" y="38" text-anchor="middle" font-family="Outfit, sans-serif" font-weight="800" font-size="22" fill="#FFFFFF">M</text>
      `;
    }

    return `
      <svg class="pokeball-svg pokeball-${color}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <clipPath id="${uid}">
            <circle cx="50" cy="50" r="45"/>
          </clipPath>
          <radialGradient id="${uid}-shine" cx="32%" cy="25%" r="60%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.45"/>
            <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0.22"/>
          </radialGradient>
        </defs>
        <g clip-path="url(#${uid})">
          <rect x="0" y="0" width="100" height="50" fill="${topFill}"/>
          <rect x="0" y="50" width="100" height="50" fill="${bottomFill}"/>
          ${details}
          <rect x="0" y="45" width="100" height="10" fill="#1E242B"/>
          <circle cx="50" cy="50" r="45" fill="url(#${uid}-shine)"/>
        </g>
        <circle cx="50" cy="50" r="45" fill="none" stroke="#1E242B" stroke-width="5"/>
        <circle cx="50" cy="50" r="16" fill="#1E242B"/>
        <circle cx="50" cy="50" r="11" fill="${btnOuter}"/>
        <circle cx="50" cy="50" r="5.5" fill="${btnInner}" stroke="${btnInnerStroke}" stroke-width="1.5"/>
      </svg>
    `;
  }

  function trainerAvatarUrl(trainerId) {
    const map = { ash: 25, misty: 54, brock: 95, rocket: 52 };
    const id = map[trainerId] || 25;
    return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
  }

  function trainerLabel(trainerId) {
    const map = {
      ash: '지우 & 피카츄',
      misty: '이슬 & 고라파덕',
      brock: '웅 & 롱스톤',
      rocket: '로켓단 & 나옹'
    };
    return map[trainerId] || '트레이너';
  }

  global.PokeAssets = {
    BALL_INFO,
    pokeballSVG,
    trainerAvatarUrl,
    trainerLabel
  };
})(window);
