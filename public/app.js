(function () {
  'use strict';

  const BALL_COLORS = ['red', 'blue', 'black', 'pink', 'yellow'];
  const ALL_COLORS = ['red', 'blue', 'black', 'pink', 'yellow', 'purple'];
  const { BALL_INFO, pokeballSVG, trainerAvatarUrl, trainerLabel } = window.PokeAssets;

  const TRAINER_LIST = [
    { id: 'ash', name: '지우 & 피카츄' },
    { id: 'misty', name: '이슬 & 고라파덕' },
    { id: 'brock', name: '웅 & 롱스톤' },
    { id: 'rocket', name: '로사·로이 & 나옹' }
  ];

  // ---------------- CLIENT STATE ----------------
  const state = {
    ws: null,
    connected: false,
    playerId: localStorage.getItem('pokesplendor_pid') || `p-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: localStorage.getItem('pokesplendor_name') || '',
    trainerId: localStorage.getItem('pokesplendor_trainer') || 'ash',
    rating: 1500,
    pokedex: [],
    meta: null,
    lobby: { rooms: [], online: [], leaderboard: [], lobbyChat: [] },
    currentRoom: null,
    role: null,
    roomChat: [],
    game: null,
    selectedTokens: [],
    discardSelection: { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 },
    pendingRoomJoin: null,
    lastTurnNotified: null,
    lastActionTs: 0,
    drawerOpen: window.innerWidth >= 1260,
    clockInterval: null
  };

  function artworkUrlClient(dexId) {
    if (!dexId) return '';
    return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${dexId}.png`;
  }

  localStorage.setItem('pokesplendor_pid', state.playerId);

  // Parse ?room=101 or /room/101
  (function parseInitialRoomParam() {
    const params = new URLSearchParams(window.location.search);
    if (params.get('room')) {
      state.pendingRoomJoin = params.get('room').trim();
    } else {
      const m = window.location.pathname.match(/^\/room\/([^/]+)/);
      if (m) state.pendingRoomJoin = decodeURIComponent(m[1]);
    }
  })();

  // ---------------- DOM HELPERS ----------------
  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, kind = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3000);
  }

  function openModal(id) {
    $(id)?.classList.remove('hidden');
  }

  function closeModal(id) {
    $(id)?.classList.add('hidden');
  }

  function formatTimerSetting(sec) {
    if (!sec || sec <= 0) return '시간 무제한';
    if (sec < 60) return `${sec}초`;
    return `${Math.round(sec / 60)}분`;
  }

  function diffLabel(d) {
    return d === 'easy' ? '쉬움' : d === 'hard' ? '어려움' : '보통';
  }

  function imgFallbackAttr() {
    return `onerror="this.onerror=null;this.src='data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 80 80%22><circle cx=%2240%22 cy=%2240%22 r=%2232%22 fill=%22%23e2e8f0%22 stroke=%22%2364748b%22 stroke-width=%224%22/><line x1=%228%22 y1=%2240%22 x2=%2272%22 y2=%2240%22 stroke=%22%2364748b%22 stroke-width=%224%22/><circle cx=%2240%22 cy=%2240%22 r=%2210%22 fill=%22white%22 stroke=%22%2364748b%22 stroke-width=%224%22/></svg>';"`;
  }

  // ---------------- RULES HTML ----------------
  function renderRulesHTML() {
    const ballLegend = ALL_COLORS.map(
      (c) => `<span class="ball-legend-chip">${pokeballSVG(c, 20)} ${BALL_INFO[c].name}${c === 'purple' ? ' (조커)' : ''}</span>`
    ).join('');

    return `
      <div class="rule-block">
        <h3>🎯 게임 목표 & 승리 조건</h3>
        <ul>
          <li>포켓몬을 포획하고 진화시켜 가장 먼저 <strong>18점 이상</strong>(방 설정에 따라 15/18/21점)에 도달하면 <strong>마지막 라운드</strong>가 진행됩니다.</li>
          <li>모든 플레이어가 같은 횟수의 차례를 마친 뒤, <strong>가장 높은 점수</strong>를 얻은 트레이너가 승리합니다.</li>
          <li><strong>동점 시 타이브레이커:</strong> ① 진화시킨 포켓몬 수(트레이너 타일 아래 카드)가 더 많은 사람 → ② 보유한 포켓몬 수가 더 많은 사람!</li>
        </ul>
      </div>

      <div class="rule-block">
        <h3>🔴 6종의 볼 토큰</h3>
        <p style="margin:0 0 8px;">토큰은 마스터볼 포함 <strong>최대 10개</strong>까지만 보유할 수 있습니다 (초과 시 반납).</p>
        <div class="balls-legend-row">${ballLegend}</div>
      </div>

      <div class="rule-block">
        <h3>⚡ 자기 차례에 선택하는 3가지 행동 중 1가지</h3>
        <ul>
          <li><strong>1. 볼 토큰 가져오기:</strong> 마스터볼을 제외한 <strong>서로 다른 색 3개</strong> 또는 (공급처에 4개 이상 남은) <strong>같은 색 2개</strong>를 가져옵니다.</li>
          <li><strong>2. 포켓몬 찜하기 (+마스터볼 1개):</strong> 1~3단계 공개 카드 또는 덱 맨 위 카드를 손에 듭니다(최대 3장). 공급처에 남은 <strong>마스터볼 1개</strong>를 함께 얻습니다. <br/><span class="muted">※ 희귀 및 전설·환상 포켓몬은 찜할 수 없습니다.</span></li>
          <li><strong>3. 포켓몬 잡기:</strong> 비용만큼 볼 토큰을 내고 포켓몬을 포획합니다. 이미 잡은 포켓몬의 <strong>보너스 볼</strong>만큼 비용이 영구 할인됩니다!</li>
        </ul>
      </div>

      <div class="rule-block">
        <h3>✨ 진화 시스템 (차례 마무리 무료 보너스!)</h3>
        <ul>
          <li>행동을 마친 뒤, 내가 보유한 1단계·2단계 포켓몬의 <strong>진화 조건(영구 카드 보너스만 인정, 볼 토큰 불가!)</strong>을 충족하고 다음 진화 포켓몬이 보드 또는 내 찜 목록에 있다면 <strong>턴당 최대 1마리 무료 진화</strong>할 수 있습니다!</li>
          <li>진화하면 이전 단계 포켓몬은 <strong>트레이너 타일 아래</strong>로 이동(점수/보너스 제외, 동점 타이브레이커 카운트 증가)하고 진화한 포켓몬을 획득합니다.</li>
        </ul>
      </div>

      <div class="rule-block">
        <h3>🌟 희귀 & 전설·환상 포켓몬</h3>
        <ul>
          <li><strong>희귀 포켓몬 (5종: 이브이·메타몽·잠만보·프테라·라프라스):</strong> 점수는 0점이지만 <strong>영구 보너스 볼 2개</strong>를 제공합니다.</li>
          <li><strong>전설·환상 포켓몬 (5종: 프리져·썬더·파이어·뮤츠·뮤):</strong> <strong>5점 + 영구 보너스 볼 2개</strong>의 강력한 카드입니다.</li>
          <li>두 종류 모두 <strong>찜하기가 불가능</strong>하며, 포획 시 <strong>반드시 마스터볼 토큰 1개</strong>를 지불해야 합니다.</li>
        </ul>
      </div>
    `;
  }

  // ---------------- PAYMENT & AFFORDABILITY CLIENT CALC ----------------
  function calcPaymentClient(player, card) {
    if (!player || !card) return { affordable: false, payment: {}, missing: 99, needsMasterMissing: false };
    const bonuses = player.bonuses || {};
    const tokens = player.tokens || {};
    const payment = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };
    const reqPurple = card.cost.purple || 0;

    if ((tokens.purple || 0) < reqPurple) {
      return { affordable: false, payment, missing: reqPurple - (tokens.purple || 0), needsMasterMissing: true };
    }

    let wildLeft = (tokens.purple || 0) - reqPurple;
    payment.purple = reqPurple;
    let totalMissing = 0;

    for (const c of BALL_COLORS) {
      const costC = card.cost[c] || 0;
      const afterDiscount = Math.max(0, costC - (bonuses[c] || 0));
      const haveC = tokens[c] || 0;
      const payC = Math.min(haveC, afterDiscount);
      payment[c] = payC;
      const shortfall = afterDiscount - payC;
      if (shortfall > 0) {
        if (wildLeft >= shortfall) {
          payment.purple += shortfall;
          wildLeft -= shortfall;
        } else {
          totalMissing += shortfall - wildLeft;
          payment.purple += wildLeft;
          wildLeft = 0;
        }
      }
    }

    return { affordable: totalMissing === 0, payment, missing: totalMissing, needsMasterMissing: false };
  }

  function isMyTurn() {
    return (
      state.game &&
      state.role === 'player' &&
      state.game.phase !== 'finished' &&
      state.game.currentPlayerId === state.playerId
    );
  }

  function getMyGamePlayer() {
    if (!state.game) return null;
    return state.game.players.find((p) => p.id === state.playerId) || null;
  }

  // ---------------- WEBSOCKET ----------------
  function wsSend(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
    }
  }

  function connectWS() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}`);
    state.ws = ws;

    ws.addEventListener('open', () => {
      state.connected = true;
      updateConnBadge();
      if (state.name) {
        sendIdentify();
      }
    });

    ws.addEventListener('close', () => {
      state.connected = false;
      updateConnBadge();
      setTimeout(connectWS, 1800);
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    });
  }

  function sendIdentify() {
    wsSend({
      type: 'identify',
      playerId: state.playerId,
      name: state.name,
      trainerId: state.trainerId
    });
  }

  function updateConnBadge() {
    const el = $('conn-badge');
    if (state.connected) {
      el.textContent = '온라인';
      el.className = 'conn-badge online';
    } else {
      el.textContent = '재연결 중...';
      el.className = 'conn-badge offline';
    }
  }

  function handleServerMessage(msg) {
    if (msg.type === 'error') {
      showToast(msg.message, 'error');
      return;
    }

    if (msg.type === 'password_required') {
      const pw = window.prompt(`Room #${msg.roomNumber}의 비밀번호를 입력해 주세요:`);
      if (pw !== null) {
        wsSend({ type: 'join_room', roomId: msg.roomId, password: pw });
      }
      return;
    }

    if (msg.type === 'identified') {
      state.name = msg.name;
      state.trainerId = msg.trainerId;
      state.rating = msg.rating || 1500;
      state.pokedex = msg.pokedex || [];
      updateTopbarProfile();
      renderPokedex();

      if (state.pendingRoomJoin) {
        const rid = state.pendingRoomJoin;
        state.pendingRoomJoin = null;
        wsSend({ type: 'join_room', roomId: rid });
      }
      return;
    }

    if (msg.type === 'lobby_state') {
      state.lobby = msg;
      renderLobby();
      return;
    }

    if (msg.type === 'left_room') {
      state.currentRoom = null;
      state.game = null;
      state.role = null;
      state.selectedTokens = [];
      closeModal('modal-card-action');
      closeModal('modal-discard');
      closeModal('modal-evolve');
      closeModal('modal-victory');
      clearUrlRoomParam();
      switchView('lobby');
      return;
    }

    if (msg.type === 'room_state') {
      const prevGame = state.game;
      state.currentRoom = msg.room;
      state.role = msg.role;
      state.roomChat = msg.chat || [];
      state.game = msg.game;

      // Update URL cleanly for sharing
      if (msg.room && msg.room.id) {
        const nextUrl = `${window.location.origin}/?room=${encodeURIComponent(msg.room.id)}`;
        if (window.location.href !== nextUrl) {
          window.history.replaceState({}, '', nextUrl);
        }
      }

      if (msg.room.status === 'waiting') {
        state.selectedTokens = [];
        closeModal('modal-victory');
        switchView('waiting');
        renderWaitingRoom();
      } else {
        switchView('game');
        handleGameAudio(prevGame, msg.game);
        renderGameTable();
      }
      return;
    }
  }

  function clearUrlRoomParam() {
    const cleanUrl = `${window.location.origin}/`;
    if (window.location.href !== cleanUrl) {
      window.history.replaceState({}, '', cleanUrl);
    }
  }

  function handleGameAudio(prevGame, nextGame) {
    if (!nextGame) return;
    const act = nextGame.lastAction;
    if (act && act.ts && act.ts !== state.lastActionTs) {
      state.lastActionTs = act.ts;
      if (act.type === 'evolve_pokemon') window.SoundFX.evolve();
      else if (act.type === 'catch_card') window.SoundFX.catch();
      else if (act.type === 'reserve_card') window.SoundFX.reserve();
      else if (act.type === 'take_tokens') window.SoundFX.tokens();
    }

    if (nextGame.phase === 'finished' && (!prevGame || prevGame.phase !== 'finished')) {
      window.SoundFX.victory();
      return;
    }

    const turnKey = `${nextGame.id}:${nextGame.turnNumber}:${nextGame.phase}`;
    if (
      state.role === 'player' &&
      nextGame.currentPlayerId === state.playerId &&
      nextGame.phase === 'action' &&
      state.lastTurnNotified !== turnKey
    ) {
      state.lastTurnNotified = turnKey;
      window.SoundFX.yourTurn();
    }
  }

  // ---------------- VIEW SWITCHER & RESPONSIVE TABLETOP SCALING ----------------
  let fitRafId = null;
  let lastAppliedScale = null;

  function resetTabletopScale() {
    const layout = $('tabletop-layout');
    if (layout) layout.style.transform = '';
    lastAppliedScale = null;
  }

  function fitTabletopToViewport() {
    if (!document.body.classList.contains('in-game-mode') || !document.body.classList.contains('game-landscape')) {
      resetTabletopScale();
      return;
    }
    const stage = $('tabletop-stage');
    const layout = $('tabletop-layout');
    if (!stage || !layout) return;

    const availW = stage.clientWidth;
    const availH = stage.clientHeight;
    if (availW <= 0 || availH <= 0) return;

    const natW = Math.max(layout.offsetWidth, layout.scrollWidth);
    const natH = Math.max(layout.offsetHeight, layout.scrollHeight);
    if (natW <= 0 || natH <= 0) return;

    const padW = availW < 920 ? 8 : 14;
    const padH = availH < 460 ? 6 : 12;
    const scale = Math.min((availW - padW) / natW, (availH - padH) / natH, 1.04);
    const safeScale = Math.max(0.24, Math.floor(scale * 1000) / 1000);
    if (safeScale !== lastAppliedScale) {
      lastAppliedScale = safeScale;
      layout.style.transform = `translate(-50%, -50%) scale(${safeScale})`;
    }
  }

  function scheduleFitTabletop() {
    if (fitRafId) cancelAnimationFrame(fitRafId);
    fitRafId = requestAnimationFrame(() => {
      fitRafId = null;
      fitTabletopToViewport();
    });
  }

  function updateDrawerUI() {
    const workspace = $('game-workspace');
    if (workspace) {
      workspace.classList.toggle('drawer-hidden', !state.drawerOpen);
    }
    scheduleFitTabletop();
  }

  function updateGameLayoutMode() {
    const inGame = !$('view-game').classList.contains('hidden');
    document.body.classList.toggle('in-game-mode', inGame);

    if (!inGame) {
      document.body.classList.remove('game-landscape', 'game-portrait');
      resetTabletopScale();
      return;
    }

    const isLandscape = window.innerWidth > window.innerHeight || window.innerWidth >= 900;
    document.body.classList.toggle('game-landscape', isLandscape);
    document.body.classList.toggle('game-portrait', !isLandscape);

    if (window.innerWidth < 1260 && state._lastWidth >= 1260) {
      state.drawerOpen = false;
    }
    state._lastWidth = window.innerWidth;
    updateDrawerUI();

    if (isLandscape) {
      fitTabletopToViewport();
      scheduleFitTabletop();
    } else {
      resetTabletopScale();
    }
  }

  function switchView(name) {
    $('view-lobby').classList.toggle('hidden', name !== 'lobby');
    $('view-waiting').classList.toggle('hidden', name !== 'waiting');
    $('view-game').classList.toggle('hidden', name !== 'game');
    if (name === 'game' && window.innerWidth < 1260) {
      state.drawerOpen = false;
    }
    updateGameLayoutMode();
    window.scrollTo(0, 0);
  }

  function updateTopbarProfile() {
    $('nav-trainer-name').textContent = state.name || '트레이너';
    $('nav-trainer-rating').textContent = String(state.rating || 1500);
    const img = $('nav-trainer-img');
    img.src = trainerAvatarUrl(state.trainerId);
  }

  // ---------------- RENDER: LOBBY ----------------
  function renderLobby() {
    const rooms = state.lobby.rooms || [];
    $('rooms-count-badge').textContent = String(rooms.length);

    // Rooms Grid
    const grid = $('rooms-grid');
    if (rooms.length === 0) {
      grid.innerHTML = `
        <div class="empty-rooms-box">
          <div>${pokeballSVG('red', 46)} ${pokeballSVG('purple', 46)}</div>
          <h3>현재 열린 게임 방이 없습니다</h3>
          <p class="muted">새 방을 만들고 초대 링크를 공유하거나, AI 봇을 추가해 바로 플레이해 보세요!</p>
          <div class="empty-rooms-actions">
            <button type="button" class="btn btn-primary" data-empty-action="create">+ 새 방 만들기</button>
            <button type="button" class="btn btn-accent" data-empty-action="couple-ai">⚡ 2인 + AI 2명 (4인방 바로 만들기)</button>
          </div>
        </div>
      `;
    } else {
      grid.innerHTML = rooms
        .map((r) => {
          const statusClass =
            r.status === 'waiting'
              ? 'badge-status-waiting'
              : r.status === 'playing'
                ? 'badge-status-playing'
                : 'badge-status-finished';
          const statusText = r.status === 'waiting' ? '대기 중' : r.status === 'playing' ? `진행 중 (턴 ${r.turnNumber})` : '종료됨';
          const isMember = r.seats.some((s) => s.id === state.playerId);

          const slotsHtml = [];
          for (let i = 0; i < r.maxPlayers; i++) {
            const seat = r.seats[i];
            if (seat) {
              slotsHtml.push(`
                <div class="room-slot">
                  <img class="room-slot-avatar" src="${trainerAvatarUrl(seat.trainerId)}" alt="" ${imgFallbackAttr()} />
                  <div class="room-slot-info">
                    <span class="room-slot-name">${escapeHtml(seat.name)}</span>
                    <span class="room-slot-sub">${seat.isAI ? `AI · ${diffLabel(seat.aiDifficulty)}` : `★ ${seat.rating}`}</span>
                  </div>
                </div>
              `);
            } else {
              slotsHtml.push(`
                <div class="room-slot open">
                  <div class="room-slot-info">
                    <span class="room-slot-name">빈 자리</span>
                    <span class="room-slot-sub">참가 가능</span>
                  </div>
                </div>
              `);
            }
          }

          let actionBtn = '';
          if (isMember) {
            actionBtn = `<button type="button" class="btn btn-primary btn-sm" data-join-room="${escapeHtml(r.id)}">복귀</button>`;
          } else if (r.status === 'waiting' && r.seats.length < r.maxPlayers) {
            actionBtn = `<button type="button" class="btn btn-primary btn-sm" data-join-room="${escapeHtml(r.id)}">${r.hasPassword ? '🔒 참가' : '참가'}</button>`;
          } else {
            actionBtn = `<button type="button" class="btn btn-outline btn-sm" data-spectate-room="${escapeHtml(r.id)}">관전</button>`;
          }

          return `
            <article class="room-card">
              <div class="room-card-top">
                <div class="room-card-top-left">
                  <span class="room-number-pill">Room #${r.roomNumber}</span>
                  <span class="room-card-title">${escapeHtml(r.name)}</span>
                </div>
                <div class="room-card-badges">
                  <span class="badge-pill badge-target">${r.targetScore}점</span>
                  <span class="badge-pill badge-timer">${formatTimerSetting(r.turnTimeLimit)}</span>
                  <span class="badge-pill ${statusClass}">${statusText}</span>
                </div>
              </div>
              <div class="room-card-body">
                <div class="room-slots">${slotsHtml.join('')}</div>
                <div class="room-card-actions">${actionBtn}</div>
              </div>
            </article>
          `;
        })
        .join('');
    }

    // Online list
    const online = state.lobby.online || [];
    $('online-count').textContent = String(online.length);
    $('online-list').innerHTML = online
      .map((u) => {
        const stLabel =
          u.status === 'playing'
            ? `게임 중 (#${u.roomNumber})`
            : u.status === 'waiting'
              ? `대기실 (#${u.roomNumber})`
              : '로비';
        return `
          <li class="online-item">
            <span class="online-left">
              <span class="status-dot ${u.status}"></span>
              <span class="online-name">${escapeHtml(u.name)}</span>
            </span>
            <span class="online-meta">${u.rating} · ${stLabel}</span>
          </li>
        `;
      })
      .join('');

    // Leaderboard
    const lb = state.lobby.leaderboard || [];
    const tbody = $('ranking-tbody');
    if (lb.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" class="muted" style="text-align:center;padding:24px;">아직 완료된 게임 기록이 없습니다. 첫 승리를 기록해 보세요!</td></tr>`;
    } else {
      tbody.innerHTML = lb
        .map((row) => {
          const tierCls = row.rating >= 1700 ? 'tier-gm' : row.rating >= 1580 ? 'tier-ex' : 'tier-tr';
          return `
            <tr>
              <td><strong>#${row.rank}</strong></td>
              <td><strong>${escapeHtml(row.name)}</strong> ${row.isAI ? '<span class="tag-ai">AI</span>' : ''}</td>
              <td><span class="tier-pill ${tierCls}">${row.rating}</span></td>
              <td>${row.winRate}% (${row.wins}승 / ${row.games}전)</td>
              <td>${row.bestScore}점</td>
              <td>✨ ${row.evolutions}회</td>
              <td>${row.pokedexCount} / 55</td>
            </tr>
          `;
        })
        .join('');
    }

    // Lobby chat
    renderChatList($('lobby-chat-messages'), state.lobby.lobbyChat || []);
  }

  function renderPokedex() {
    if (!state.meta || !state.meta.pokedex) return;
    const caughtSet = new Set(state.pokedex || []);
    const catalog = state.meta.pokedex;
    const pct = Math.round((caughtSet.size / catalog.length) * 100);
    $('pokedex-count-label').textContent = `${caughtSet.size} / ${catalog.length} (${pct}%)`;
    $('pokedex-progress-fill').style.width = `${pct}%`;

    $('pokedex-grid').innerHTML = catalog
      .map((p) => {
        const isCaught = caughtSet.has(p.dexId);
        const tagLabel =
          p.tierKey === 'legendary'
            ? '전설·환상'
            : p.tierKey === 'rare'
              ? '희귀'
              : p.tierKey === 'level3'
                ? '3단계'
                : p.tierKey === 'level2'
                  ? '2단계'
                  : '1단계';
        return `
          <div class="dex-card ${isCaught ? 'caught' : ''}">
            <div class="dex-num">No.${String(p.dexId).padStart(3, '0')}</div>
            <img src="${p.artwork}" alt="${escapeHtml(p.name)}" loading="lazy" ${imgFallbackAttr()} />
            <div class="dex-name">${escapeHtml(p.name)}</div>
            <span class="dex-tag ${p.tierKey}">${tagLabel}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderChatList(container, messages) {
    if (!container) return;
    const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 48;
    container.innerHTML = messages
      .map((m) => {
        if (m.system) {
          return `<div class="chat-msg system">${escapeHtml(m.text)}</div>`;
        }
        return `<div class="chat-msg"><span class="chat-sender">${escapeHtml(m.sender)}:</span>${escapeHtml(m.text)}</div>`;
      })
      .join('');
    if (atBottom) container.scrollTop = container.scrollHeight;
  }

  // ---------------- RENDER: WAITING ROOM ----------------
  function renderWaitingRoom() {
    const room = state.currentRoom;
    if (!room) return;
    const isHost = room.hostId === state.playerId;

    $('wait-room-number').textContent = `Room #${room.roomNumber}`;
    $('wait-room-name').textContent = room.name;
    $('wait-target-badge').textContent = `목표 ${room.targetScore}점`;
    $('wait-timer-badge').textContent = formatTimerSetting(room.turnTimeLimit);
    $('wait-seat-count').textContent = `${room.seats.length} / ${room.maxPlayers}`;
    $('wait-invite-url').value = `${window.location.origin}/?room=${encodeURIComponent(room.id)}`;

    $('host-ai-actions').classList.toggle('hidden', !isHost || room.seats.length >= room.maxPlayers);
    $('wait-host-settings').classList.toggle('hidden', !isHost);
    $('btn-start-game').classList.toggle('hidden', !isHost);
    $('wait-guest-hint').classList.toggle('hidden', isHost);

    if (isHost) {
      $('wait-opt-maxplayers').value = String(room.maxPlayers);
      $('wait-opt-target').value = String(room.targetScore);
      $('wait-opt-timer').value = String(room.turnTimeLimit);
      $('btn-start-game').disabled = room.seats.length < 2;
    }

    // Seats
    const seatsHtml = [];
    for (let i = 0; i < room.maxPlayers; i++) {
      const seat = room.seats[i];
      if (seat) {
        const isMe = seat.id === state.playerId;
        const seatIsHost = seat.id === room.hostId;
        let aiControls = '';
        if (isHost && seat.isAI) {
          aiControls = `
            <div class="seat-controls">
              <select class="select-compact" data-ai-diff="${escapeHtml(seat.id)}">
                <option value="easy" ${seat.aiDifficulty === 'easy' ? 'selected' : ''}>쉬움</option>
                <option value="normal" ${seat.aiDifficulty === 'normal' ? 'selected' : ''}>보통</option>
                <option value="hard" ${seat.aiDifficulty === 'hard' ? 'selected' : ''}>어려움</option>
              </select>
              <button type="button" class="btn btn-danger-outline btn-sm" data-remove-ai="${escapeHtml(seat.id)}">제거</button>
            </div>
          `;
        }
        seatsHtml.push(`
          <div class="seat-card ${isMe ? 'me' : ''}">
            <div class="seat-left">
              <img class="seat-avatar" src="${trainerAvatarUrl(seat.trainerId)}" alt="" ${imgFallbackAttr()} />
              <div class="seat-meta">
                <span class="seat-name">
                  ${escapeHtml(seat.name)}
                  ${seatIsHost ? '<span class="tag-host">방장</span>' : ''}
                  ${seat.isAI ? '<span class="tag-ai">AI</span>' : ''}
                </span>
                <span class="muted" style="font-size:0.78rem;">${trainerLabel(seat.trainerId)} · ${seat.isAI ? `난이도 ${diffLabel(seat.aiDifficulty)}` : `★ ${seat.rating}`}</span>
              </div>
            </div>
            ${aiControls}
          </div>
        `);
      } else {
        seatsHtml.push(`
          <div class="seat-card empty">
            <span>빈 자리 — 초대 링크로 친구를 부르거나 AI를 추가하세요</span>
          </div>
        `);
      }
    }
    $('wait-seats-grid').innerHTML = seatsHtml.join('');

    // Trainer Picker
    const mySeat = room.seats.find((s) => s.id === state.playerId);
    const curTrainer = mySeat ? mySeat.trainerId : state.trainerId;
    $('wait-trainer-picker').innerHTML = TRAINER_LIST.map(
      (t) => `
        <button type="button" class="trainer-opt ${t.id === curTrainer ? 'selected' : ''}" data-pick-trainer="${t.id}">
          <img src="${trainerAvatarUrl(t.id)}" alt="${escapeHtml(t.name)}" ${imgFallbackAttr()} />
          <span>${escapeHtml(t.name)}</span>
        </button>
      `
    ).join('');

    renderChatList($('wait-chat-messages'), state.roomChat);
  }

  // ---------------- RENDER: GAME TABLE ----------------
  function renderGameTable() {
    const game = state.game;
    const room = state.currentRoom;
    if (!game || !room) return;

    const myPlayer = getMyGamePlayer();
    const activePlayer = game.players[game.currentTurnIndex];
    const myTurn = isMyTurn();

    $('game-room-pill').textContent = `Room #${room.roomNumber}`;
    $('game-round').textContent = String(game.roundNumber);
    $('game-turn').textContent = String(game.turnNumber);
    $('game-target').textContent = String(game.targetScore);
    $('final-round-pill').classList.toggle('hidden', !game.finalRound || game.phase === 'finished');

    // Turn Banner
    const banner = $('game-turn-banner');
    if (game.phase === 'finished') {
      banner.className = 'gsb-center';
      const winners = game.rankings.filter((r) => game.winners.includes(r.id)).map((r) => r.name).join(', ');
      banner.textContent = `🏆 게임 종료! 우승: ${winners}`;
    } else if (myTurn) {
      if (game.phase === 'discard') {
        banner.className = 'gsb-center evolve-turn';
        banner.textContent = '볼 토큰이 10개를 초과했습니다 — 반납할 토큰을 선택하세요';
      } else if (game.phase === 'evolve') {
        banner.className = 'gsb-center evolve-turn';
        banner.textContent = '✨ 진화 가능! 진화할 포켓몬을 선택하세요';
      } else {
        banner.className = 'gsb-center my-turn';
        banner.textContent = '🎯 내 차례입니다! (볼 가져오기 / 찜하기 / 포켓몬 잡기)';
      }
    } else {
      banner.className = 'gsb-center';
      banner.textContent = `${activePlayer.isAI ? '🤖 ' : ''}${activePlayer.name}님의 차례${activePlayer.isAI ? ' (생각 중...)' : ''}`;
    }

    // Drawer visibility
    updateDrawerUI();

    // Clear token selection if not my action turn
    if (!myTurn || game.phase !== 'action') {
      state.selectedTokens = [];
    }

    renderPlayersColumn(game, myPlayer, myTurn);
    renderBankColumn(game, myTurn);
    renderMarketColumn(game, myPlayer, myTurn);
    renderGameLogs(game);
    renderChatList($('game-chat-messages'), state.roomChat);
    updateTurnClock();
    updateGameLayoutMode();

    // Special Phase Modals
    if (myTurn && game.phase === 'discard' && myPlayer) {
      openDiscardModal(myPlayer);
    } else {
      closeModal('modal-discard');
    }

    if (myTurn && game.phase === 'evolve' && game.availableEvolutions && game.availableEvolutions.length > 0) {
      openEvolveModal(game.availableEvolutions);
    } else {
      closeModal('modal-evolve');
    }

    if (game.phase === 'finished') {
      openVictoryModal(game);
    } else {
      closeModal('modal-victory');
    }
  }

  function renderPlayersColumn(game, myPlayer, myTurn) {
    // Identify which of my caught Pokémon can evolve once conditions are met, and their target dexIds
    const myEvoReadyIds = new Set();
    const myEvoTargetDexIds = new Set();
    if (myPlayer) {
      for (const c of myPlayer.caught) {
        if (c.evolvesToDexId) myEvoTargetDexIds.add(c.evolvesToDexId);
        if (c.evolutionReq && (myPlayer.bonuses[c.evolutionReq.color] || 0) >= c.evolutionReq.count) {
          myEvoReadyIds.add(c.id);
        }
      }
    }

    $('players-column').innerHTML = game.players
      .map((p, idx) => {
        const isActive = idx === game.currentTurnIndex && game.phase !== 'finished';
        const isMe = p.id === state.playerId;
        const isStarter = idx === game.startingPlayerIndex;

        const resCells = ALL_COLORS.map((c) => {
          const bCount = c === 'purple' ? null : p.bonuses[c] || 0;
          const tCount = p.tokens[c] || 0;
          return `
            <div class="res-cell" title="${BALL_INFO[c].name}${c !== 'purple' ? ` (보너스 ${bCount} / 토큰 ${tCount})` : ` (조커 토큰 ${tCount})`}">
              <span class="res-ball-ico">${pokeballSVG(c, 20)}</span>
              <span class="res-bonus ${c} ${bCount === 0 ? 'zero' : ''}">${c === 'purple' ? '★' : bCount}</span>
              <span class="res-token ${tCount === 0 ? 'zero' : ''}">${tCount}</span>
            </div>
          `;
        }).join('');

        // Caught Pokémon mini chips (clickable to inspect card details, with clear evolution condition & next artwork!)
        const caughtPreview = p.caught.length
          ? `<div class="ps-caught-preview ${isMe ? 'mine' : ''}">
              ${p.caught
                .map((c, cIdx) => {
                  const hasEvo = Boolean(c.evolutionReq && c.evolvesToDexId);
                  const reqColor = hasEvo ? c.evolutionReq.color : null;
                  const reqCount = hasEvo ? c.evolutionReq.count : 0;
                  const haveBonus = hasEvo ? p.bonuses[reqColor] || 0 : 0;
                  const evoReady = hasEvo && (isMe ? myEvoReadyIds.has(c.id) : haveBonus >= reqCount);
                  const evoArt = hasEvo ? c.evolvesToArtwork || artworkUrlClient(c.evolvesToDexId) : '';
                  const evoTip = hasEvo
                    ? ` (진화→${c.evolvesToName}: ${BALL_INFO[reqColor].name} 보너스 ${haveBonus}/${reqCount})`
                    : '';
                  const evoPill = hasEvo
                    ? `<span class="mini-evo-badge evo-bg-${reqColor} ${evoReady ? 'met' : ''}">
                        <span class="mini-evo-tri">▲</span>
                        ${pokeballSVG(reqColor, 13)}
                        <span class="mini-evo-cnt">${isMe ? `${haveBonus}/${reqCount}` : reqCount}</span>
                        <span class="mini-evo-arr">→</span>
                        <img class="mini-evo-target-img" src="${evoArt}" alt="${escapeHtml(c.evolvesToName)}" ${imgFallbackAttr()} />
                      </span>`
                    : '';
                  return `<button type="button" class="mini-caught-chip ${hasEvo ? 'has-evo' : ''} ${evoReady ? 'can-evo' : ''}" data-open-caught="${escapeHtml(p.id)}" data-caught-idx="${cIdx}" title="${escapeHtml(c.name)}${escapeHtml(evoTip)} — 클릭해 상세 보기">
                    <img class="mini-caught-art" src="${c.artwork}" alt="" ${imgFallbackAttr()} />
                    <span class="mini-caught-name">${escapeHtml(c.name)}</span>
                    ${evoPill}
                  </button>`;
                })
                .join('')}
            </div>`
          : '';

        // Reserved cards row (Hand cards with clear bonus ball, catch status, and evolution info!)
        const reservedHtml =
          p.reserved.length > 0
            ? `<div class="ps-reserved-row ${isMe ? 'mine' : ''}">
                ${p.reserved
                  .map((r, rIdx) => {
                    if (r.hidden) {
                      return `<div class="reserved-mini-card" title="비공개 찜한 카드 (${r.tier}단계)">
                        <span style="font-size:0.8rem;font-weight:800;">?</span>
                        <div class="reserved-mini-meta">
                          <span class="reserved-mini-name">${r.tier}단계 비공개</span>
                          <span class="reserved-mini-pts">찜한 카드</span>
                        </div>
                      </div>`;
                    }
                    const rc = r.card;
                    const afford = isMe && myTurn && game.phase === 'action' && calcPaymentClient(myPlayer, rc).affordable;
                    const isMyEvoTarget = isMe && myEvoTargetDexIds.has(rc.dexId);
                    let evoLineHtml = '';
                    if (rc.evolutionReq && rc.evolvesToDexId) {
                      const reqC = rc.evolutionReq.color;
                      const reqN = rc.evolutionReq.count;
                      const haveB = p.bonuses[reqC] || 0;
                      const met = haveB >= reqN;
                      const rcEvoArt = rc.evolvesToArtwork || artworkUrlClient(rc.evolvesToDexId);
                      evoLineHtml = `
                        <div class="reserved-evo-row ${met ? 'met' : ''}">
                          <span class="reserved-evo-pill evo-bg-${reqC}">
                            <span>▲</span>${pokeballSVG(reqC, 13)}<span>${isMe ? `${haveB}/${reqN}` : reqN}</span>
                          </span>
                          <span class="reserved-evo-arr">→</span>
                          <img class="reserved-evo-art" src="${rcEvoArt}" alt="${escapeHtml(rc.evolvesToName)}" ${imgFallbackAttr()} />
                          <span class="reserved-evo-name">${escapeHtml(rc.evolvesToName)}</span>
                        </div>
                      `;
                    }
                    return `<button type="button" class="reserved-mini-card ${afford ? 'affordable' : ''} ${isMyEvoTarget ? 'evo-target-hand' : ''}" data-open-reserved="${escapeHtml(p.id)}" data-res-idx="${rIdx}" title="${escapeHtml(rc.name)} 상세 보기">
                      <div class="reserved-card-top">
                        <img class="reserved-card-art" src="${rc.artwork}" alt="" ${imgFallbackAttr()} />
                        <div class="reserved-mini-meta">
                          <span class="reserved-mini-name">
                            <span>${escapeHtml(rc.name)}</span>
                            ${pokeballSVG(rc.bonusColor, 15)}
                          </span>
                          <span class="reserved-mini-pts">
                            ${rc.points > 0 ? `${rc.points}점` : '0점'}${afford ? ' · 포획!' : ''}${isMyEvoTarget ? ' · ✨진화대상' : ''}
                          </span>
                        </div>
                      </div>
                      ${evoLineHtml}
                    </button>`;
                  })
                  .join('')}
              </div>`
            : '';

        return `
          <div class="player-strip ${isActive ? 'active-turn' : ''} ${isMe ? 'is-me' : ''}">
            <div class="ps-header">
              <div class="ps-identity">
                <img class="ps-avatar" src="${trainerAvatarUrl(p.trainerId)}" alt="" ${imgFallbackAttr()} />
                <div class="ps-name-wrap">
                  <span class="ps-name">
                    ${escapeHtml(p.name)}
                    ${isStarter ? '<span title="선공 트레이너">🚩</span>' : ''}
                    ${p.isAI ? '<span class="tag-ai">AI</span>' : ''}
                  </span>
                  <span class="ps-sub">볼 ${p.totalTokens}/10 · 포켓몬 ${p.caught.length} · 찜 ${p.reserved.length}/3</span>
                </div>
              </div>
              <div class="ps-score-box">
                <span class="ps-score">${p.score}</span>
                <span class="ps-evo-badge" title="트레이너 타일 아래 진화 수 (동점 타이브레이커)">✨ 진화 ${p.evolvedCount}</span>
              </div>
            </div>
            <div class="ps-resources">${resCells}</div>
            ${caughtPreview}
            ${reservedHtml}
          </div>
        `;
      })
      .join('');
  }

  function renderBankColumn(game, myTurn) {
    const canPick = myTurn && game.phase === 'action';
    const selCounts = {};
    for (const c of state.selectedTokens) selCounts[c] = (selCounts[c] || 0) + 1;

    $('bank-list').innerHTML = ALL_COLORS.map((c) => {
      const count = game.supply[c] || 0;
      const isMaster = c === 'purple';
      const selN = selCounts[c] || 0;
      const disabled = !canPick || isMaster || count <= 0;

      return `
        <button type="button"
          class="bank-token-btn ${isMaster ? 'master-tile' : ''} ${selN > 0 ? 'selected' : ''}"
          data-pick-ball="${c}"
          ${disabled ? 'disabled' : ''}
          title="${BALL_INFO[c].name} (${count}개 남음)${isMaster ? ' — 포켓몬 찜하기로 획득' : ''}">
          ${selN > 0 ? `<span class="bank-sel-badge">+${selN}</span>` : ''}
          <span class="bank-count-pill">${count}</span>
          ${pokeballSVG(c, 36)}
          <span class="bank-ball-label">${BALL_INFO[c].short}</span>
        </button>
      `;
    }).join('');

    // Token selection tray
    const tray = $('token-selection-tray');
    if (canPick && state.selectedTokens.length > 0) {
      tray.classList.remove('hidden');
      $('selected-balls-preview').innerHTML = state.selectedTokens.map((c) => pokeballSVG(c, 26)).join('');

      const valid = validateSelectedTokens(game, state.selectedTokens);
      $('tray-hint').textContent = valid.hint;
      $('btn-confirm-tokens').disabled = !valid.ok;
    } else {
      tray.classList.add('hidden');
    }

    // Pass button only visible if player literally has no tokens left to take (server also enforces)
    const noTokensLeft = BALL_COLORS.every((c) => (game.supply[c] || 0) === 0);
    $('btn-pass-turn').classList.toggle('hidden', !(canPick && noTokensLeft));
  }

  function validateSelectedTokens(game, selected) {
    const availRegular = BALL_COLORS.filter((c) => (game.supply[c] || 0) > 0);
    const unique = [...new Set(selected)];

    if (selected.length === 2 && unique.length === 1) {
      const c = unique[0];
      if ((game.supply[c] || 0) >= 4) {
        return { ok: true, hint: `${BALL_INFO[c].short}볼 2개 가져오기 준비 완료!` };
      }
      return { ok: false, hint: '같은 색 2개는 4개 이상 남았을 때만 가능!' };
    }

    const expected = Math.min(3, availRegular.length);
    if (unique.length === selected.length && selected.length === expected) {
      return { ok: true, hint: `서로 다른 색 ${expected}개 가져오기 준비 완료!` };
    }

    if (selected.length === 1) {
      const c = selected[0];
      const canDouble = (game.supply[c] || 0) >= 4;
      return {
        ok: false,
        hint: canDouble ? `다른 색 ${expected - 1}개 더 선택하거나 같은 색 1개 더 클릭` : `다른 색 ${expected - 1}개 더 선택`
      };
    }

    return { ok: false, hint: `다른 색 ${expected - selected.length}개 더 선택` };
  }

  function onClickBankBall(color) {
    const game = state.game;
    if (!isMyTurn() || game.phase !== 'action' || color === 'purple') return;
    if ((game.supply[color] || 0) <= 0) return;

    window.SoundFX.click();
    const sel = state.selectedTokens;
    const countOfColor = sel.filter((c) => c === color).length;
    const unique = [...new Set(sel)];

    if (countOfColor === 2) {
      // Deselect double
      state.selectedTokens = [];
    } else if (countOfColor === 1) {
      if (sel.length === 1 && (game.supply[color] || 0) >= 4) {
        // Turn single into double!
        sel.push(color);
      } else {
        // Remove this color
        state.selectedTokens = sel.filter((c) => c !== color);
      }
    } else {
      // Adding a new color
      if (sel.length === 2 && unique.length === 1) {
        // Reset from double to this new color
        state.selectedTokens = [color];
      } else if (sel.length < 3) {
        sel.push(color);
      } else {
        // Replace oldest
        sel.shift();
        sel.push(color);
      }
    }

    renderBankColumn(game, true);
  }

  function renderPokemonCardHTML(card, tierKey, slotIndex, myPlayer, myTurn, evoDexTargets, special = false) {
    if (!card) return `<div class="card-empty-slot ${special ? 'special-empty' : ''}"></div>`;

    const pay = myPlayer ? calcPaymentClient(myPlayer, card) : { affordable: false };
    const showAfford = myTurn && state.game.phase === 'action' && pay.affordable;
    const isEvoTarget = evoDexTargets.has(card.dexId);

    const headerColorClass =
      card.tierKey === 'rare'
        ? 'hdr-rare'
        : card.tierKey === 'legendary'
          ? 'hdr-legendary'
          : `hdr-${card.bonusColor}`;

    const bonusSize = (card.bonusCount || 1) > 1 ? 21 : 25;
    const bonusIcons = Array.from({ length: card.bonusCount || 1 }, () => pokeballSVG(card.bonusColor, bonusSize)).join('');

    const costBallSize = special ? 17 : 19;
    const costPills = ALL_COLORS.filter((c) => (card.cost[c] || 0) > 0)
      .map((c) => {
        return `<span class="cost-ball-pill cost-${c}" title="${BALL_INFO[c].name} ${card.cost[c]}개">
          <span class="cost-ball-num">${card.cost[c]}</span>
          ${pokeballSVG(c, costBallSize)}
        </span>`;
      })
      .join('');

    let headerCenterHtml = '';
    if (card.evolutionReq && card.evolvesToDexId) {
      const evoArt = card.evolvesToArtwork || artworkUrlClient(card.evolvesToDexId);
      const evoMet = Boolean(myPlayer && (myPlayer.bonuses[card.evolutionReq.color] || 0) >= card.evolutionReq.count);
      headerCenterHtml = `
        <div class="card-evo-widget ${evoMet ? 'evo-ready' : ''}" title="진화 → ${escapeHtml(card.evolvesToName)} (${BALL_INFO[card.evolutionReq.color].name} 보너스 ${card.evolutionReq.count}개)">
          <div class="card-evo-mini-wrap">
            <img class="card-evo-mini-art" src="${evoArt}" alt="${escapeHtml(card.evolvesToName)}" ${imgFallbackAttr()} />
          </div>
          <div class="card-evo-arrow evo-bg-${card.evolutionReq.color}">
            <span class="card-evo-arrow-tip" aria-hidden="true"></span>
            <span class="card-evo-req-num">${card.evolutionReq.count}</span>
            ${pokeballSVG(card.evolutionReq.color, 14)}
          </div>
        </div>
      `;
    } else if (special) {
      const specialLabel = card.tierKey === 'legendary' ? '전설·환상' : '희귀';
      headerCenterHtml = `<span class="card-special-pill">${specialLabel}</span>`;
    }

    const vpHtml = card.points > 0 ? `<span class="card-vp-outline">${card.points}</span>` : '';

    return `
      <button type="button"
        class="poke-card real-card ${special ? 'special-card' : ''} tier-${card.tierKey} bg-${card.bonusColor} ${showAfford ? 'affordable' : ''} ${isEvoTarget ? 'evo-target-glow' : ''}"
        data-card-tier="${tierKey}" data-card-slot="${slotIndex}">
        <div class="card-header-band ${headerColorClass}">
          <div class="card-hdr-left">${vpHtml}</div>
          <div class="card-hdr-center">${headerCenterHtml}</div>
          <div class="card-hdr-right"><span class="card-bonus-group">${bonusIcons}</span></div>
        </div>
        <div class="card-body-split">
          <div class="card-cost-rail">
            <span class="cost-rail-label">잡기</span>
            <div class="cost-rail-list">${costPills}</div>
          </div>
          <div class="card-main-stage">
            <div class="card-stage-badges">
              ${showAfford ? '<span class="card-status-tag catchable">포획</span>' : ''}
              ${isEvoTarget ? '<span class="card-status-tag evo-target">진화 대상</span>' : ''}
            </div>
            <img class="card-main-art" src="${card.artwork}" alt="${escapeHtml(card.name)}" ${imgFallbackAttr()} />
            <span class="card-name-pill">${escapeHtml(card.name)}</span>
          </div>
        </div>
      </button>
    `;
  }

  function renderMarketColumn(game, myPlayer, myTurn) {
    // Check which dexIds are next evolutions of Pokémon I currently own
    const evoDexTargets = new Set();
    if (myPlayer) {
      for (const c of myPlayer.caught) {
        if (c.evolvesToDexId) evoDexTargets.add(c.evolvesToDexId);
      }
    }

    $('deck-count-rare').textContent = String(game.deckCounts.rare);
    $('deck-count-legendary').textContent = String(game.deckCounts.legendary);
    $('deck-count-level3').textContent = String(game.deckCounts.level3);
    $('deck-count-level2').textContent = String(game.deckCounts.level2);
    $('deck-count-level1').textContent = String(game.deckCounts.level1);

    const canBlindReserve = myTurn && game.phase === 'action' && myPlayer && myPlayer.reserved.length < 3;
    $('deck-level3').disabled = !canBlindReserve || game.deckCounts.level3 === 0;
    $('deck-level2').disabled = !canBlindReserve || game.deckCounts.level2 === 0;
    $('deck-level1').disabled = !canBlindReserve || game.deckCounts.level1 === 0;

    $('slot-rare').innerHTML = renderPokemonCardHTML(game.board.rare[0], 'rare', 0, myPlayer, myTurn, evoDexTargets, true);
    $('slot-legendary').innerHTML = renderPokemonCardHTML(
      game.board.legendary[0],
      'legendary',
      0,
      myPlayer,
      myTurn,
      evoDexTargets,
      true
    );

    for (const tk of ['level3', 'level2', 'level1']) {
      $(`row-${tk}`).innerHTML = game.board[tk]
        .map((c, idx) => renderPokemonCardHTML(c, tk, idx, myPlayer, myTurn, evoDexTargets, false))
        .join('');
    }
  }

  function renderGameLogs(game) {
    const el = $('game-log-list');
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    el.innerHTML = (game.logs || [])
      .map(
        (l) => `
        <div class="log-item ${l.type || ''}">
          <span class="log-turn">T${l.turn}</span>${escapeHtml(l.text)}
        </div>
      `
      )
      .join('');
    if (atBottom) el.scrollTop = el.scrollHeight;
  }

  function updateTurnClock() {
    const clockEl = $('game-turn-clock');
    const game = state.game;
    if (!game || !game.turnTimeLimit || game.turnTimeLimit <= 0 || game.phase === 'finished') {
      clockEl.classList.add('hidden');
      return;
    }
    const cur = game.players[game.currentTurnIndex];
    if (!cur || cur.isAI) {
      clockEl.classList.add('hidden');
      return;
    }
    clockEl.classList.remove('hidden');
    const remain = Math.max(0, Math.ceil(game.turnTimeLimit - (Date.now() - game.turnStartedAt) / 1000));
    const mm = String(Math.floor(remain / 60)).padStart(2, '0');
    const ss = String(remain % 60).padStart(2, '0');
    clockEl.textContent = `${mm}:${ss}`;
    clockEl.classList.toggle('urgent', remain <= 15);
  }

  // ---------------- CARD ACTION MODAL ----------------
  function openCardActionModal({ card, source, tierKey, slotIndex, ownerId }) {
    const game = state.game;
    const myPlayer = getMyGamePlayer();
    const myTurn = isMyTurn() && game.phase === 'action';
    const isMyReserved = source === 'reserved' && ownerId === state.playerId;
    const ownerPlayer = ownerId ? game.players.find((p) => p.id === ownerId) : null;

    $('card-modal-title').textContent = `${card.name} (${card.eng})`;

    const pay = myPlayer ? calcPaymentClient(myPlayer, card) : { affordable: false, payment: {} };
    const bonusIcons = Array.from({ length: card.bonusCount || 1 }, () => pokeballSVG(card.bonusColor, 26)).join('');

    const costList = ALL_COLORS.filter((c) => (card.cost[c] || 0) > 0)
      .map(
        (c) => `<span class="modal-cost-chip cost-${c}" title="${BALL_INFO[c].name} ${card.cost[c]}개">
          ${pokeballSVG(c, 22)}
          <span class="modal-cost-name">${BALL_INFO[c].short}</span>
          <strong class="modal-cost-num">×${card.cost[c]}</strong>
        </span>`
      )
      .join('');

    let evoBoxHtml = '';
    if (card.evolutionReq && card.evolvesToDexId) {
      const reqColor = card.evolutionReq.color;
      const reqCount = card.evolutionReq.count;
      const refPlayer = source === 'caught' && ownerPlayer ? ownerPlayer : myPlayer;
      const haveBonus = refPlayer ? refPlayer.bonuses[reqColor] || 0 : 0;
      const isMet = haveBonus >= reqCount;
      const evoArt = card.evolvesToArtwork || artworkUrlClient(card.evolvesToDexId);
      const bonusOwnerLabel = source === 'caught' && ownerPlayer && ownerPlayer.id !== state.playerId ? `${ownerPlayer.name} 보너스` : '내 보너스';

      evoBoxHtml = `
        <div class="modal-evo-box ${isMet ? 'evo-met' : ''}">
          <div class="modal-evo-left">
            <div class="modal-evo-title">✨ 진화 조건 (영구 보너스)</div>
            <div class="modal-evo-req-row">
              <span class="modal-evo-ball-chip">
                ${pokeballSVG(reqColor, 22)}
                <span>${BALL_INFO[reqColor].name} × ${reqCount}</span>
              </span>
              <span class="modal-evo-progress ${isMet ? 'met' : ''}">
                ${escapeHtml(bonusOwnerLabel)} <strong>${haveBonus}/${reqCount}</strong>${isMet ? ' ✓' : ''}
              </span>
            </div>
          </div>
          <div class="modal-evo-arrow-sep">→</div>
          <div class="modal-evo-target">
            <img src="${evoArt}" alt="${escapeHtml(card.evolvesToName)}" ${imgFallbackAttr()} />
            <span>${escapeHtml(card.evolvesToName)}</span>
          </div>
        </div>
      `;
    } else if (card.requiresMasterBall) {
      evoBoxHtml = `<div class="modal-special-note">🌟 <strong>특수 포켓몬:</strong> 마스터볼 필수 · 찜하기 불가 · 영구 보너스 2개</div>`;
    } else {
      evoBoxHtml = `<div class="modal-final-note">최종 진화 단계 포켓몬</div>`;
    }

    let paymentText = '';
    if (source === 'caught' && ownerPlayer) {
      paymentText = `<div class="payment-summary" style="background:#EFF6FF;color:#1E40AF;">
        🎒 <strong>${escapeHtml(ownerPlayer.name)}</strong>님이 포획하여 보유 중인 포켓몬입니다.
      </div>`;
    } else if (myPlayer && (source === 'board' || isMyReserved)) {
      if (pay.affordable) {
        const spentChips = ALL_COLORS.filter((c) => (pay.payment[c] || 0) > 0)
          .map(
            (c) => `<span class="spent-ball-inline">${pokeballSVG(c, 15)} ${BALL_INFO[c].short}×${pay.payment[c]}</span>`
          )
          .join(' ');
        paymentText = `<div class="payment-summary" style="background:#DCFCE7;color:#166534;">
          ✅ <strong>포획 가능!</strong> 지불할 토큰: ${spentChips || '무료 (보너스로 전액 할인!)'}
        </div>`;
      } else if (pay.needsMasterMissing) {
        paymentText = `<div class="payment-summary" style="background:#FEE2E2;color:#B91C1C;">
          ❌ 마스터볼이 필요합니다! (1~3단계 카드를 찜해서 마스터볼을 먼저 얻으세요.)
        </div>`;
      } else {
        paymentText = `<div class="payment-summary">
          보유 볼 토큰/보너스가 <strong>${pay.missing}개</strong> 부족합니다.
        </div>`;
      }
    }

    const actions = [];
    if (myTurn && (source === 'board' || isMyReserved)) {
      actions.push(
        `<button type="button" class="btn btn-confirm btn-block" id="btn-modal-catch" ${pay.affordable ? '' : 'disabled'}>
          포켓몬 잡기! ${card.points > 0 ? `(+${card.points}점)` : ''}
        </button>`
      );

      if (source === 'board') {
        if (!card.canReserve) {
          actions.push(`<button type="button" class="btn btn-outline btn-block" disabled>희귀/전설 포켓몬은 찜할 수 없습니다</button>`);
        } else if (myPlayer.reserved.length >= 3) {
          actions.push(`<button type="button" class="btn btn-outline btn-block" disabled>찜한 카드가 이미 3장입니다</button>`);
        } else {
          const masterBonus = game.supply.purple > 0 ? ' (+마스터볼 1개)' : ' (마스터볼 소진)';
          actions.push(
            `<button type="button" class="btn btn-primary btn-block" id="btn-modal-reserve">
              손에 들기 / 찜하기${masterBonus}
            </button>`
          );
        }
      }
    }

    $('card-modal-body').innerHTML = `
      <div class="card-detail-hero">
        <img class="card-detail-art" src="${card.artwork}" alt="${escapeHtml(card.name)}" ${imgFallbackAttr()} />
        <div class="card-detail-info">
          <h3>${escapeHtml(card.name)} ${card.points > 0 ? `<span class="badge-pill badge-target">${card.points}점</span>` : ''}</h3>
          <div class="modal-bonus-row">
            <span class="muted">보너스:</span> ${bonusIcons}
            <span class="modal-bonus-name">${BALL_INFO[card.bonusColor].name}${card.bonusCount > 1 ? ` ×${card.bonusCount}` : ''}</span>
          </div>
          <div class="modal-cost-section">
            <span class="muted">잡기 비용:</span>
            <div class="modal-cost-chips">${costList}</div>
          </div>
        </div>
      </div>
      ${evoBoxHtml}
      ${paymentText}
      <div class="modal-action-stack">${actions.join('')}</div>
    `;

    openModal('modal-card-action');

    $('btn-modal-catch')?.addEventListener('click', () => {
      closeModal('modal-card-action');
      if (source === 'board') {
        wsSend({ type: 'game_action', action: { type: 'catch_card', source: 'board', tierKey, slotIndex } });
      } else {
        wsSend({ type: 'game_action', action: { type: 'catch_card', source: 'reserved', cardId: card.id } });
      }
    });

    $('btn-modal-reserve')?.addEventListener('click', () => {
      closeModal('modal-card-action');
      wsSend({ type: 'game_action', action: { type: 'reserve_card', source: 'board', tierKey, slotIndex } });
    });
  }

  // ---------------- DISCARD MODAL ----------------
  function openDiscardModal(myPlayer) {
    const excess = myPlayer.totalTokens - 10;
    state.discardSelection = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };
    renderDiscardModalBody(myPlayer, excess);
    openModal('modal-discard');
  }

  function renderDiscardModalBody(myPlayer, excess) {
    const chosen = Object.values(state.discardSelection).reduce((a, b) => a + b, 0);
    const left = excess - chosen;
    $('discard-instruction').textContent =
      left > 0
        ? `보유 토큰이 ${myPlayer.totalTokens}개입니다. ${left}개를 더 선택해 반납하세요.`
        : `정확히 ${excess}개 선택 완료! 반납 버튼을 눌러 주세요.`;

    $('discard-grid').innerHTML = ALL_COLORS.filter((c) => (myPlayer.tokens[c] || 0) > 0)
      .map((c) => {
        const have = myPlayer.tokens[c] || 0;
        const sel = state.discardSelection[c] || 0;
        return `
          <div class="discard-tile">
            ${pokeballSVG(c, 38)}
            <span style="font-size:0.78rem;font-weight:700;">${BALL_INFO[c].short} (보유 ${have})</span>
            <div class="discard-stepper">
              <button type="button" class="step-btn" data-disc-color="${c}" data-disc-delta="-1" ${sel <= 0 ? 'disabled' : ''}>-</button>
              <strong style="font-family:var(--font-num);min-width:16px;text-align:center;">${sel}</strong>
              <button type="button" class="step-btn" data-disc-color="${c}" data-disc-delta="1" ${sel >= have || left <= 0 ? 'disabled' : ''}>+</button>
            </div>
          </div>
        `;
      })
      .join('');

    $('btn-confirm-discard').disabled = left !== 0;
  }

  // ---------------- EVOLVE MODAL ----------------
  function openEvolveModal(options) {
    $('evolve-options-list').innerHTML = options
      .map((opt, idx) => {
        const srcTag = opt.targetSource === 'reserved' ? '내 찜 목록' : '테이블 공개 카드';
        return `
          <div class="evolve-option-card">
            <div class="evolve-pair">
              <div class="evolve-mon">
                <img src="${opt.baseCard.artwork}" alt="" ${imgFallbackAttr()} />
                <span>${escapeHtml(opt.baseCard.name)} (${opt.baseCard.points}점)</span>
              </div>
              <span class="evolve-arrow">→</span>
              <div class="evolve-mon">
                <img src="${opt.targetCard.artwork}" alt="" ${imgFallbackAttr()} />
                <span>${escapeHtml(opt.targetCard.name)} (${opt.targetCard.points}점)</span>
                <span class="muted" style="font-size:0.7rem;">${srcTag}</span>
              </div>
            </div>
            <button type="button" class="btn btn-accent" data-do-evolve="${idx}">✨ 진화하기!</button>
          </div>
        `;
      })
      .join('');
    openModal('modal-evolve');
  }

  // ---------------- VICTORY MODAL ----------------
  function openVictoryModal(game) {
    const winnerSet = new Set(game.winners || []);
    const winnerNames = (game.rankings || [])
      .filter((r) => winnerSet.has(r.id))
      .map((r) => r.name)
      .join(', ');

    const rows = (game.rankings || [])
      .map(
        (r, i) => `
        <tr class="${winnerSet.has(r.id) ? 'winner-row' : ''}">
          <td>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}위`}</td>
          <td>${escapeHtml(r.name)} ${r.isAI ? '<span class="tag-ai">AI</span>' : ''}</td>
          <td><strong>${r.score}점</strong></td>
          <td>✨ ${r.evolutions}회</td>
          <td>${r.pokemonCount}마리</td>
        </tr>
      `
      )
      .join('');

    const canRematch = state.role === 'player';

    $('victory-modal-body').innerHTML = `
      <div class="victory-winner-banner">
        <div style="font-size:2.4rem;">🏆</div>
        <h3>${escapeHtml(winnerNames)} 승리!</h3>
        <p class="muted">총 ${game.roundNumber}라운드 (${game.turnNumber}턴) 진행</p>
      </div>
      <table class="victory-table">
        <thead>
          <tr><th>순위</th><th>트레이너</th><th>승점</th><th>진화 수</th><th>보유 포켓몬</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="modal-actions">
        <button type="button" class="btn btn-outline" id="btn-victory-lobby">로비로 돌아가기</button>
        ${canRematch ? '<button type="button" class="btn btn-start" id="btn-victory-rematch">같은 멤버로 다시 하기</button>' : ''}
      </div>
    `;
    openModal('modal-victory');

    $('btn-victory-lobby')?.addEventListener('click', () => {
      wsSend({ type: 'leave_room' });
    });
    $('btn-victory-rematch')?.addEventListener('click', () => {
      closeModal('modal-victory');
      wsSend({ type: 'rematch' });
    });
  }

  // ---------------- PROFILE MODAL ----------------
  function openProfileModal(canClose = true) {
    $('input-nickname').value = state.name || '';
    const closeBtn = document.querySelector('#modal-profile .modal-close');
    if (closeBtn) closeBtn.classList.toggle('hidden', !canClose);

    let chosenTrainer = state.trainerId || 'ash';
    const renderGrid = () => {
      $('profile-trainer-grid').innerHTML = TRAINER_LIST.map(
        (t) => `
          <button type="button" class="trainer-opt ${t.id === chosenTrainer ? 'selected' : ''}" data-prof-trainer="${t.id}">
            <img src="${trainerAvatarUrl(t.id)}" alt="" ${imgFallbackAttr()} />
            <span>${escapeHtml(t.name)}</span>
          </button>
        `
      ).join('');
    };
    renderGrid();

    $('profile-trainer-grid').onclick = (e) => {
      const btn = e.target.closest('[data-prof-trainer]');
      if (!btn) return;
      chosenTrainer = btn.dataset.profTrainer;
      renderGrid();
    };

    $('form-profile').onsubmit = (e) => {
      e.preventDefault();
      const nick = $('input-nickname').value.trim();
      if (!nick) return;
      state.name = nick;
      state.trainerId = chosenTrainer;
      localStorage.setItem('pokesplendor_name', nick);
      localStorage.setItem('pokesplendor_trainer', chosenTrainer);
      updateTopbarProfile();
      closeModal('modal-profile');
      sendIdentify();
    };

    openModal('modal-profile');
    setTimeout(() => $('input-nickname').focus(), 60);
  }

  // ---------------- EVENT WIRING ----------------
  function initUI() {
    $('brand-icon').innerHTML = pokeballSVG('red', 30);
    const rulesHtml = renderRulesHTML();
    $('inline-rules-content').innerHTML = rulesHtml;
    $('modal-rules-content').innerHTML = rulesHtml;

    $('sound-icon').textContent = window.SoundFX.enabled ? '🔊' : '🔇';

    // Close modals via X or backdrop
    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    ['modal-create-room', 'modal-card-action', 'modal-rules'].forEach((id) => {
      $(id).addEventListener('click', (e) => {
        if (e.target.id === id) closeModal(id);
      });
    });

    // Topbar actions
    $('btn-brand-home').addEventListener('click', () => {
      if (state.currentRoom && state.currentRoom.status === 'playing') {
        if (!window.confirm('진행 중인 게임에서 나가시겠습니까? (방 목록에서 다시 복귀할 수 있습니다.)')) return;
      }
      if (state.currentRoom) wsSend({ type: 'leave_room' });
      else switchView('lobby');
    });

    $('btn-open-rules').addEventListener('click', () => openModal('modal-rules'));
    $('btn-toggle-sound').addEventListener('click', () => {
      const on = window.SoundFX.toggle();
      $('sound-icon').textContent = on ? '🔊' : '🔇';
      showToast(on ? '효과음 켜짐' : '효과음 꺼짐');
    });
    $('btn-open-profile').addEventListener('click', () => openProfileModal(true));

    // Lobby Folder Tabs
    document.querySelectorAll('.folder-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.folder-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        $(`pane-${tab.dataset.tab}`).classList.add('active');
      });
    });

    // Create Room Modal & Quick Couple+AI Preset
    $('btn-create-room').addEventListener('click', () => openModal('modal-create-room'));
    $('btn-quick-couple-ai').addEventListener('click', () => {
      wsSend({
        type: 'create_room',
        name: `${state.name}의 4인방 (2인 + AI 2명)`,
        maxPlayers: 4,
        aiCount: 2,
        aiDifficulty: 'normal',
        targetScore: 18,
        turnTimeLimit: 0,
        isPrivate: false
      });
      showToast('4인방(AI 2명 포함)이 생성되었습니다! 초대 링크를 복사해 보내세요.', 'success');
    });

    $('create-max-players').addEventListener('change', (e) => {
      const maxP = Number(e.target.value);
      const aiSel = $('create-ai-count');
      if (Number(aiSel.value) >= maxP) aiSel.value = String(maxP - 1);
      Array.from(aiSel.options).forEach((opt) => {
        opt.disabled = Number(opt.value) >= maxP;
      });
    });

    $('form-create-room').addEventListener('submit', (e) => {
      e.preventDefault();
      const pw = $('create-room-password').value.trim();
      wsSend({
        type: 'create_room',
        name: $('create-room-name').value.trim() || `${state.name}의 포켓몬 방`,
        maxPlayers: Number($('create-max-players').value),
        aiCount: Number($('create-ai-count').value),
        aiDifficulty: $('create-ai-diff').value,
        targetScore: Number($('create-target-score').value),
        turnTimeLimit: Number($('create-turn-timer').value),
        isPrivate: Boolean(pw),
        password: pw
      });
      closeModal('modal-create-room');
    });

    // Join by room code
    $('form-join-code').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = $('input-room-code').value.trim().replace(/^#/, '');
      if (!code) return;
      wsSend({ type: 'join_room', roomId: code });
      $('input-room-code').value = '';
    });

    // Rooms Grid delegated clicks
    $('rooms-grid').addEventListener('click', (e) => {
      const joinBtn = e.target.closest('[data-join-room]');
      if (joinBtn) {
        wsSend({ type: 'join_room', roomId: joinBtn.dataset.joinRoom });
        return;
      }
      const specBtn = e.target.closest('[data-spectate-room]');
      if (specBtn) {
        wsSend({ type: 'join_room', roomId: specBtn.dataset.spectateRoom, spectate: true });
        return;
      }
      const emptyBtn = e.target.closest('[data-empty-action]');
      if (emptyBtn) {
        if (emptyBtn.dataset.emptyAction === 'create') openModal('modal-create-room');
        else $('btn-quick-couple-ai').click();
      }
    });

    // Lobby chat
    $('form-lobby-chat').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('input-lobby-chat');
      const text = input.value.trim();
      if (!text) return;
      wsSend({ type: 'chat_message', scope: 'lobby', text });
      input.value = '';
    });

    // Waiting room controls
    $('btn-leave-waiting').addEventListener('click', () => wsSend({ type: 'leave_room' }));
    $('btn-copy-invite').addEventListener('click', async () => {
      const url = $('wait-invite-url').value;
      try {
        await navigator.clipboard.writeText(url);
        showToast('초대 링크가 복사되었습니다! 친구에게 바로 보내세요.', 'success');
      } catch {
        $('wait-invite-url').select();
        document.execCommand('copy');
        showToast('초대 링크가 복사되었습니다!', 'success');
      }
    });

    $('btn-add-ai').addEventListener('click', () => {
      wsSend({ type: 'add_ai', difficulty: $('select-add-ai-diff').value });
    });

    $('wait-seats-grid').addEventListener('click', (e) => {
      const rmBtn = e.target.closest('[data-remove-ai]');
      if (rmBtn) wsSend({ type: 'remove_ai', aiId: rmBtn.dataset.removeAi });
    });

    $('wait-seats-grid').addEventListener('change', (e) => {
      const sel = e.target.closest('[data-ai-diff]');
      if (sel) wsSend({ type: 'set_ai_difficulty', aiId: sel.dataset.aiDiff, difficulty: sel.value });
    });

    $('wait-trainer-picker').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-trainer]');
      if (!btn) return;
      state.trainerId = btn.dataset.pickTrainer;
      localStorage.setItem('pokesplendor_trainer', state.trainerId);
      updateTopbarProfile();
      wsSend({ type: 'change_trainer', trainerId: state.trainerId });
    });

    ['wait-opt-maxplayers', 'wait-opt-target', 'wait-opt-timer'].forEach((id) => {
      $(id).addEventListener('change', () => {
        wsSend({
          type: 'update_room_settings',
          maxPlayers: Number($('wait-opt-maxplayers').value),
          targetScore: Number($('wait-opt-target').value),
          turnTimeLimit: Number($('wait-opt-timer').value)
        });
      });
    });

    $('btn-start-game').addEventListener('click', () => wsSend({ type: 'start_game' }));

    $('form-wait-chat').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('input-wait-chat');
      const text = input.value.trim();
      if (!text) return;
      wsSend({ type: 'chat_message', scope: 'room', text });
      input.value = '';
    });

    // Game Table interactions
    $('btn-game-rules')?.addEventListener('click', () => openModal('modal-rules'));

    $('btn-toggle-drawer').addEventListener('click', () => {
      state.drawerOpen = !state.drawerOpen;
      updateDrawerUI();
    });

    $('btn-close-drawer')?.addEventListener('click', () => {
      state.drawerOpen = false;
      updateDrawerUI();
    });

    $('btn-leave-game').addEventListener('click', () => {
      if (state.game && state.game.phase !== 'finished') {
        if (!window.confirm('게임에서 나가시겠습니까? 로비에서 언제든 다시 복귀할 수 있습니다.')) return;
      }
      wsSend({ type: 'leave_room' });
    });

    document.querySelectorAll('.drawer-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll('.drawer-tab').forEach((t) => t.classList.remove('active'));
        document.querySelectorAll('.drawer-pane').forEach((p) => p.classList.remove('active'));
        tab.classList.add('active');
        $(`dpane-${tab.dataset.drawer}`).classList.add('active');
      });
    });

    $('form-game-chat').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('input-game-chat');
      const text = input.value.trim();
      if (!text) return;
      wsSend({ type: 'chat_message', scope: 'room', text });
      input.value = '';
    });

    $('quick-emojis').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-emoji]');
      if (!btn) return;
      wsSend({ type: 'chat_message', scope: 'room', text: btn.dataset.emoji });
    });

    // Bank ball clicks
    $('bank-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick-ball]');
      if (!btn || btn.disabled) return;
      onClickBankBall(btn.dataset.pickBall);
    });

    $('btn-confirm-tokens').addEventListener('click', () => {
      if (state.selectedTokens.length === 0) return;
      wsSend({ type: 'game_action', action: { type: 'take_tokens', colors: state.selectedTokens.slice() } });
      state.selectedTokens = [];
    });

    $('btn-cancel-tokens').addEventListener('click', () => {
      state.selectedTokens = [];
      renderBankColumn(state.game, isMyTurn());
    });

    $('btn-pass-turn').addEventListener('click', () => {
      wsSend({ type: 'game_action', action: { type: 'pass' } });
    });

    // Market card clicks
    document.querySelector('.market-column').addEventListener('click', (e) => {
      const cardBtn = e.target.closest('[data-card-tier]');
      if (cardBtn && state.game) {
        const tierKey = cardBtn.dataset.cardTier;
        const slotIndex = Number(cardBtn.dataset.cardSlot);
        const card = state.game.board[tierKey]?.[slotIndex];
        if (!card) return;
        window.SoundFX.click();
        openCardActionModal({ card, source: 'board', tierKey, slotIndex });
        return;
      }
    });

    // Blind reserve from deck piles
    ['level1', 'level2', 'level3'].forEach((tk) => {
      $(`deck-${tk}`).addEventListener('click', () => {
        if (!isMyTurn() || !state.game || state.game.phase !== 'action') return;
        const label = tk === 'level1' ? '1단계' : tk === 'level2' ? '2단계' : '3단계';
        if (window.confirm(`${label} 덱 맨 위의 비공개 포켓몬을 찜하고 마스터볼을 가져오시겠습니까?`)) {
          wsSend({ type: 'game_action', action: { type: 'reserve_card', source: 'deck', tierKey: tk } });
        }
      });
    });

    // Reserved & Caught card clicks inside Players Column
    $('players-column').addEventListener('click', (e) => {
      const caughtBtn = e.target.closest('[data-open-caught]');
      if (caughtBtn && state.game) {
        const ownerId = caughtBtn.dataset.openCaught;
        const idx = Number(caughtBtn.dataset.caughtIdx);
        const owner = state.game.players.find((p) => p.id === ownerId);
        const card = owner?.caught?.[idx];
        if (!card) return;
        window.SoundFX.click();
        openCardActionModal({ card, source: 'caught', ownerId });
        return;
      }

      const btn = e.target.closest('[data-open-reserved]');
      if (!btn || !state.game) return;
      const ownerId = btn.dataset.openReserved;
      const idx = Number(btn.dataset.resIdx);
      const owner = state.game.players.find((p) => p.id === ownerId);
      const res = owner?.reserved?.[idx];
      if (!res || res.hidden) return;
      window.SoundFX.click();
      openCardActionModal({ card: res.card, source: 'reserved', ownerId });
    });

    // Discard modal stepper
    $('discard-grid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-disc-color]');
      if (!btn || btn.disabled) return;
      const myPlayer = getMyGamePlayer();
      if (!myPlayer) return;
      const c = btn.dataset.discColor;
      const delta = Number(btn.dataset.discDelta);
      state.discardSelection[c] = Math.max(0, (state.discardSelection[c] || 0) + delta);
      renderDiscardModalBody(myPlayer, myPlayer.totalTokens - 10);
    });

    $('btn-confirm-discard').addEventListener('click', () => {
      wsSend({ type: 'game_action', action: { type: 'discard_tokens', tokens: { ...state.discardSelection } } });
      closeModal('modal-discard');
    });

    // Evolve modal actions
    $('evolve-options-list').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-do-evolve]');
      if (!btn || !state.game) return;
      const opt = state.game.availableEvolutions[Number(btn.dataset.doEvolve)];
      if (!opt) return;
      closeModal('modal-evolve');
      wsSend({
        type: 'game_action',
        action: {
          type: 'evolve_pokemon',
          baseCardId: opt.baseCardId,
          targetSource: opt.targetSource,
          targetTierKey: opt.targetTierKey,
          targetSlotIndex: opt.targetSlotIndex,
          targetCardId: opt.targetCardId
        }
      });
    });

    $('btn-skip-evolve').addEventListener('click', () => {
      closeModal('modal-evolve');
      wsSend({ type: 'game_action', action: { type: 'skip_evolution' } });
    });

    // 1s clock ticker
    state.clockInterval = setInterval(updateTurnClock, 1000);

    // Responsive viewport resize, visualViewport (iPad Safari) & ResizeObserver recalculation
    state._lastWidth = window.innerWidth;
    window.addEventListener('resize', () => {
      updateGameLayoutMode();
    });
    window.addEventListener('orientationchange', () => {
      updateGameLayoutMode();
      setTimeout(updateGameLayoutMode, 140);
      setTimeout(updateGameLayoutMode, 360);
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', () => {
        updateGameLayoutMode();
      });
    }
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (document.body.classList.contains('in-game-mode') && document.body.classList.contains('game-landscape')) {
          scheduleFitTabletop();
        }
      });
      const stageEl = $('tabletop-stage');
      const layoutEl = $('tabletop-layout');
      if (stageEl) ro.observe(stageEl);
      if (layoutEl) ro.observe(layoutEl);
    }
  }

  // ---------------- BOOTSTRAP ----------------
  async function bootstrap() {
    initUI();

    try {
      const res = await fetch('/api/meta');
      state.meta = await res.json();
      renderPokedex();
    } catch (err) {
      console.error('Meta load failed:', err);
    }

    updateTopbarProfile();
    connectWS();

    if (!state.name) {
      openProfileModal(false);
    }
  }

  bootstrap();
})();
