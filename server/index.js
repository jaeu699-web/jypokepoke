'use strict';

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');
const { BALL_META, TRAINERS, POKEDEX_CATALOG, ALL_CARDS } = require('./cards');
const { createGame, applyAction, sanitizeGameForViewer, totalTokens } = require('./gameEngine');
const { decideAIAction } = require('./aiBot');

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, 'data');
const STATS_FILE = path.join(DATA_DIR, 'stats.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      return JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to load stats:', err.message);
  }
  return { players: {} };
}

function saveStats(stats) {
  try {
    fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save stats:', err.message);
  }
}

const statsStore = loadStats();

function getOrCreatePlayerStats(name, isAI = false) {
  const key = name.trim();
  if (!statsStore.players[key]) {
    statsStore.players[key] = {
      name: key,
      isAI,
      rating: 1500,
      games: 0,
      wins: 0,
      evolutions: 0,
      bestScore: 0,
      pokedex: []
    };
  }
  return statsStore.players[key];
}

function updateStatsAfterGame(game) {
  if (!game || game.phase !== 'finished' || !game.rankings.length) return;
  const winnerIds = new Set(game.winners);
  const avgRating =
    game.players.reduce((sum, p) => sum + getOrCreatePlayerStats(p.name, p.isAI).rating, 0) /
    game.players.length;

  for (const r of game.rankings) {
    const st = getOrCreatePlayerStats(r.name, r.isAI);
    const pObj = game.players.find((p) => p.id === r.id);
    st.games += 1;
    const isWin = winnerIds.has(r.id);
    if (isWin) st.wins += 1;
    st.evolutions += r.evolutions || 0;
    if (r.score > st.bestScore) st.bestScore = r.score;
    if (pObj) {
      for (const dexId of pObj.pokedex) {
        if (!st.pokedex.includes(dexId)) st.pokedex.push(dexId);
      }
    }
    // Simple Elo adjustment
    const expected = 1 / (1 + Math.pow(10, (avgRating - st.rating) / 400));
    const rankIdx = game.rankings.findIndex((x) => x.id === r.id);
    const actual = isWin ? 1 : Math.max(0, 1 - rankIdx / Math.max(1, game.rankings.length - 1)) * 0.6;
    st.rating = Math.max(1000, Math.round(st.rating + 28 * (actual - expected)));
  }

  saveStats(statsStore);
}

const AI_BOT_PROFILES = [
  { name: '[AI] 레드', trainerId: 'ash' },
  { name: '[AI] 이슬이봇', trainerId: 'misty' },
  { name: '[AI] 웅이봇', trainerId: 'brock' },
  { name: '[AI] 로켓단봇', trainerId: 'rocket' },
  { name: '[AI] 난천', trainerId: 'misty' },
  { name: '[AI] 목호', trainerId: 'ash' }
];

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/meta', (req, res) => {
  res.json({
    ballMeta: BALL_META,
    trainers: TRAINERS,
    pokedex: POKEDEX_CATALOG,
    cardCount: ALL_CARDS.length
  });
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, rooms: rooms.size, online: clients.size });
});

// SPA fallback for /lobby/rooms or /room/:id URLs
app.get(['/lobby', '/lobby/*', '/room/*'], (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Active state
const clients = new Map(); // ws -> { playerId, name, trainerId, roomId, connectedAt }
const rooms = new Map(); // roomId -> Room
const lobbyChat = [];
let nextRoomNumber = 101;
let aiSeq = 1;

function send(ws, payload) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function getOnlineList() {
  const byPlayer = new Map();
  for (const [, c] of clients.entries()) {
    if (!c.playerId) continue;
    const room = c.roomId ? rooms.get(c.roomId) : null;
    const st = statsStore.players[c.name];
    byPlayer.set(c.playerId, {
      playerId: c.playerId,
      name: c.name,
      trainerId: c.trainerId,
      rating: st ? st.rating : 1500,
      status: room ? (room.status === 'playing' ? 'playing' : 'waiting') : 'lobby',
      roomId: c.roomId || null,
      roomNumber: room ? room.roomNumber : null
    });
  }
  return Array.from(byPlayer.values()).sort((a, b) => b.rating - a.rating);
}

function getLeaderboard() {
  return Object.values(statsStore.players)
    .filter((p) => p.games > 0)
    .sort((a, b) => b.rating - a.rating || b.wins - a.wins)
    .slice(0, 50)
    .map((p, idx) => ({
      rank: idx + 1,
      name: p.name,
      isAI: p.isAI,
      rating: p.rating,
      games: p.games,
      wins: p.wins,
      winRate: p.games > 0 ? Math.round((p.wins / p.games) * 100) : 0,
      evolutions: p.evolutions,
      bestScore: p.bestScore,
      pokedexCount: (p.pokedex || []).length
    }));
}

function serializeRoomSummary(room) {
  return {
    id: room.id,
    roomNumber: room.roomNumber,
    name: room.name,
    hostId: room.hostId,
    status: room.status, // 'waiting' | 'playing' | 'finished'
    maxPlayers: room.maxPlayers,
    targetScore: room.targetScore,
    turnTimeLimit: room.turnTimeLimit,
    isPrivate: room.isPrivate,
    hasPassword: Boolean(room.password),
    seats: room.seats.map((s) => ({
      id: s.id,
      name: s.name,
      isAI: s.isAI,
      aiDifficulty: s.aiDifficulty,
      trainerId: s.trainerId,
      rating: statsStore.players[s.name]?.rating || 1500,
      online: s.isAI || isPlayerConnected(s.id)
    })),
    spectatorCount: room.spectators.size,
    turnNumber: room.game ? room.game.turnNumber : 0,
    createdAt: room.createdAt
  };
}

function isPlayerConnected(playerId) {
  for (const [, c] of clients.entries()) {
    if (c.playerId === playerId) return true;
  }
  return false;
}

function broadcastLobby() {
  const payload = {
    type: 'lobby_state',
    rooms: Array.from(rooms.values())
      .sort((a, b) => {
        const order = { waiting: 0, playing: 1, finished: 2 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return b.createdAt - a.createdAt;
      })
      .map(serializeRoomSummary),
    online: getOnlineList(),
    leaderboard: getLeaderboard(),
    lobbyChat: lobbyChat.slice(-40)
  };
  for (const [ws] of clients.entries()) {
    send(ws, payload);
  }
}

function broadcastRoom(room) {
  const summary = serializeRoomSummary(room);
  for (const [ws, c] of clients.entries()) {
    if (c.roomId !== room.id) continue;
    const isSeated = room.seats.some((s) => s.id === c.playerId);
    send(ws, {
      type: 'room_state',
      room: summary,
      role: isSeated ? 'player' : 'spectator',
      chat: room.chat.slice(-60),
      game: room.game ? sanitizeGameForViewer(room.game, isSeated ? c.playerId : null) : null
    });
  }
}

function pickUnusedTrainer(room, preferred) {
  const used = new Set(room.seats.map((s) => s.trainerId));
  if (preferred && !used.has(preferred)) return preferred;
  const free = TRAINERS.find((t) => !used.has(t.id));
  return free ? free.id : TRAINERS[room.seats.length % TRAINERS.length].id;
}

function addAISeat(room, difficulty = 'normal') {
  if (room.seats.length >= room.maxPlayers) return false;
  const usedNames = new Set(room.seats.map((s) => s.name));
  const profile = AI_BOT_PROFILES.find((p) => !usedNames.has(p.name)) || {
    name: `[AI] 트레이너${aiSeq}`,
    trainerId: 'ash'
  };
  const bot = {
    id: `ai-${Date.now()}-${aiSeq++}`,
    name: profile.name,
    isAI: true,
    aiDifficulty: ['easy', 'normal', 'hard'].includes(difficulty) ? difficulty : 'normal',
    trainerId: pickUnusedTrainer(room, profile.trainerId)
  };
  room.seats.push(bot);
  return bot;
}

function scheduleAITurnIfNeeded(room) {
  if (room.aiTimer) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
  }
  if (!room.game || room.game.phase === 'finished') return;

  const current = room.game.players[room.game.currentTurnIndex];
  if (!current || !current.isAI) return;

  const delay = room.game.phase === 'action' ? 950 : 650;
  room.aiTimer = setTimeout(() => {
    room.aiTimer = null;
    if (!rooms.has(room.id) || !room.game || room.game.phase === 'finished') return;
    const cur = room.game.players[room.game.currentTurnIndex];
    if (!cur || !cur.isAI) return;

    const aiAction = decideAIAction(room.game, cur.id);
    if (!aiAction) return;

    const result = applyAction(room.game, cur.id, aiAction);
    if (!result.ok) {
      // Safe fallback if AI ever picked an invalid action
      if (room.game.phase === 'evolve') {
        applyAction(room.game, cur.id, { type: 'skip_evolution' });
      } else if (room.game.phase === 'action') {
        applyAction(room.game, cur.id, { type: 'pass', forceTimeout: true });
      }
    }

    if (room.game.phase === 'finished') {
      room.status = 'finished';
      updateStatsAfterGame(room.game);
      broadcastLobby();
    }
    broadcastRoom(room);
    scheduleAITurnIfNeeded(room);
  }, delay);
}

function cleanupEmptyWaitingRoom(room) {
  const humanSeats = room.seats.filter((s) => !s.isAI);
  if (room.status === 'waiting' && humanSeats.length === 0) {
    if (room.aiTimer) clearTimeout(room.aiTimer);
    rooms.delete(room.id);
    return true;
  }
  if (room.status !== 'waiting' && humanSeats.every((s) => !isPlayerConnected(s.id)) && room.spectators.size === 0) {
    // Keep finished/abandoned rooms for 30 minutes max; clean up empty finished rooms right away
    if (room.status === 'finished') {
      if (room.aiTimer) clearTimeout(room.aiTimer);
      rooms.delete(room.id);
      return true;
    }
  }
  return false;
}

function leaveCurrentRoom(ws, client, explicit = false) {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  if (!room) return;

  room.spectators.delete(client.playerId);

  if (room.status === 'waiting') {
    const idx = room.seats.findIndex((s) => s.id === client.playerId);
    if (idx !== -1) {
      room.seats.splice(idx, 1);
      if (room.hostId === client.playerId) {
        const nextHuman = room.seats.find((s) => !s.isAI);
        room.hostId = nextHuman ? nextHuman.id : null;
      }
    }
  } else if (explicit && room.status === 'finished') {
    // Allow leaving finished rooms cleanly
    const idx = room.seats.findIndex((s) => s.id === client.playerId);
    if (idx !== -1) room.seats.splice(idx, 1);
  }

  if (!cleanupEmptyWaitingRoom(room)) {
    broadcastRoom(room);
  }
  broadcastLobby();
}

// Turn timeout checker (every 1s)
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status !== 'playing' || !room.game || room.game.phase === 'finished') continue;
    if (!room.turnTimeLimit || room.turnTimeLimit <= 0) continue;

    const cur = room.game.players[room.game.currentTurnIndex];
    if (!cur || cur.isAI) continue;

    const elapsedSec = (now - room.game.turnStartedAt) / 1000;
    if (elapsedSec >= room.turnTimeLimit) {
      if (room.game.phase === 'evolve') {
        applyAction(room.game, cur.id, { type: 'skip_evolution' });
      } else if (room.game.phase === 'discard') {
        // Auto-discard excess tokens safely
        const excess = totalTokens(cur.tokens) - 10;
        const toReturn = { red: 0, blue: 0, black: 0, pink: 0, yellow: 0, purple: 0 };
        let left = excess;
        for (const c of ['red', 'blue', 'black', 'pink', 'yellow', 'purple']) {
          const take = Math.min(cur.tokens[c] || 0, left);
          toReturn[c] = take;
          left -= take;
          if (left <= 0) break;
        }
        applyAction(room.game, cur.id, { type: 'discard_tokens', tokens: toReturn });
      } else {
        applyAction(room.game, cur.id, { type: 'pass', forceTimeout: true });
      }

      if (room.game.phase === 'finished') {
        room.status = 'finished';
        updateStatsAfterGame(room.game);
        broadcastLobby();
      }
      broadcastRoom(room);
      scheduleAITurnIfNeeded(room);
    }
  }
}, 1000);

wss.on('connection', (ws) => {
  const client = {
    playerId: null,
    name: '트레이너',
    trainerId: 'ash',
    roomId: null,
    connectedAt: Date.now()
  };
  clients.set(ws, client);

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'identify') {
      const pid = String(msg.playerId || `p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).slice(0, 48);
      const name = String(msg.name || '트레이너').trim().slice(0, 18) || '트레이너';
      const trainerId = TRAINERS.some((t) => t.id === msg.trainerId) ? msg.trainerId : 'ash';

      client.playerId = pid;
      client.name = name;
      client.trainerId = trainerId;

      // Update seated name/trainer if in a waiting room or reconnect to an active game
      let activeRoom = null;
      for (const room of rooms.values()) {
        const seat = room.seats.find((s) => s.id === pid);
        if (seat) {
          activeRoom = room;
          if (room.status === 'waiting') {
            seat.name = name;
            seat.trainerId = trainerId;
          }
          break;
        }
      }

      send(ws, {
        type: 'identified',
        playerId: pid,
        name,
        trainerId,
        pokedex: statsStore.players[name]?.pokedex || [],
        rating: statsStore.players[name]?.rating || 1500
      });

      if (activeRoom) {
        client.roomId = activeRoom.id;
        broadcastRoom(activeRoom);
      }
      broadcastLobby();
      return;
    }

    if (!client.playerId) {
      send(ws, { type: 'error', message: '먼저 트레이너 닉네임을 설정해 주세요.' });
      return;
    }

    if (msg.type === 'create_room') {
      leaveCurrentRoom(ws, client, true);

      const maxPlayers = Math.min(4, Math.max(2, Number(msg.maxPlayers) || 4));
      const aiCount = Math.min(maxPlayers - 1, Math.max(0, Number(msg.aiCount) || 0));
      const aiDifficulty = ['easy', 'normal', 'hard'].includes(msg.aiDifficulty) ? msg.aiDifficulty : 'normal';
      const targetScore = [15, 18, 21].includes(Number(msg.targetScore)) ? Number(msg.targetScore) : 18;
      const turnTimeLimit = [0, 60, 120, 300].includes(Number(msg.turnTimeLimit)) ? Number(msg.turnTimeLimit) : 0;
      const roomNumber = nextRoomNumber++;
      const roomId = String(roomNumber);
      const roomName = String(msg.name || `${client.name}의 포켓몬 방`).trim().slice(0, 32) || `방 #${roomNumber}`;
      const password = msg.isPrivate && msg.password ? String(msg.password).trim().slice(0, 20) : '';

      const room = {
        id: roomId,
        roomNumber,
        name: roomName,
        hostId: client.playerId,
        status: 'waiting',
        maxPlayers,
        targetScore,
        turnTimeLimit,
        isPrivate: Boolean(msg.isPrivate),
        password,
        seats: [
          {
            id: client.playerId,
            name: client.name,
            isAI: false,
            trainerId: client.trainerId
          }
        ],
        spectators: new Set(),
        chat: [
          {
            id: 1,
            sender: '시스템',
            system: true,
            text: `방 #${roomNumber}이(가) 생성되었습니다. 초대 링크를 공유해 친구를 불러보세요!`,
            ts: Date.now()
          }
        ],
        game: null,
        aiTimer: null,
        createdAt: Date.now()
      };

      for (let i = 0; i < aiCount; i++) {
        addAISeat(room, aiDifficulty);
      }

      rooms.set(roomId, room);
      client.roomId = roomId;

      broadcastRoom(room);
      broadcastLobby();
      return;
    }

    if (msg.type === 'join_room') {
      const roomId = String(msg.roomId || '');
      const room = rooms.get(roomId);
      if (!room) {
        send(ws, { type: 'error', message: '존재하지 않거나 이미 종료된 방입니다.' });
        return;
      }

      const alreadySeated = room.seats.some((s) => s.id === client.playerId);
      if (!alreadySeated && room.password && !msg.spectate) {
        if (String(msg.password || '') !== room.password) {
          send(ws, { type: 'password_required', roomId: room.id, roomNumber: room.roomNumber });
          return;
        }
      }

      if (client.roomId && client.roomId !== room.id) {
        leaveCurrentRoom(ws, client, true);
      }

      client.roomId = room.id;

      if (!alreadySeated) {
        if (!msg.spectate && room.status === 'waiting' && room.seats.length < room.maxPlayers) {
          room.seats.push({
            id: client.playerId,
            name: client.name,
            isAI: false,
            trainerId: pickUnusedTrainer(room, client.trainerId)
          });
          room.chat.push({
            id: room.chat.length + 1,
            sender: '시스템',
            system: true,
            text: `${client.name}님이 입장했습니다!`,
            ts: Date.now()
          });
        } else {
          room.spectators.add(client.playerId);
        }
      }

      broadcastRoom(room);
      broadcastLobby();
      return;
    }

    if (msg.type === 'leave_room') {
      leaveCurrentRoom(ws, client, true);
      send(ws, { type: 'left_room' });
      return;
    }

    if (msg.type === 'add_ai') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting') return;
      if (room.hostId !== client.playerId) {
        send(ws, { type: 'error', message: '방장만 AI를 추가할 수 있습니다.' });
        return;
      }
      if (room.seats.length >= room.maxPlayers) {
        send(ws, { type: 'error', message: '방 인원이 가득 찼습니다.' });
        return;
      }
      addAISeat(room, msg.difficulty || 'normal');
      broadcastRoom(room);
      broadcastLobby();
      return;
    }

    if (msg.type === 'remove_ai') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting') return;
      if (room.hostId !== client.playerId) return;
      const idx = room.seats.findIndex((s) => s.id === msg.aiId && s.isAI);
      if (idx !== -1) {
        room.seats.splice(idx, 1);
        broadcastRoom(room);
        broadcastLobby();
      }
      return;
    }

    if (msg.type === 'set_ai_difficulty') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting' || room.hostId !== client.playerId) return;
      const seat = room.seats.find((s) => s.id === msg.aiId && s.isAI);
      if (seat && ['easy', 'normal', 'hard'].includes(msg.difficulty)) {
        seat.aiDifficulty = msg.difficulty;
        broadcastRoom(room);
      }
      return;
    }

    if (msg.type === 'change_trainer') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting') return;
      if (!TRAINERS.some((t) => t.id === msg.trainerId)) return;
      const seat = room.seats.find((s) => s.id === client.playerId);
      if (seat) {
        seat.trainerId = msg.trainerId;
        client.trainerId = msg.trainerId;
        broadcastRoom(room);
        broadcastLobby();
      }
      return;
    }

    if (msg.type === 'update_room_settings') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting' || room.hostId !== client.playerId) return;
      if (msg.maxPlayers) {
        const mp = Math.min(4, Math.max(room.seats.length, Math.max(2, Number(msg.maxPlayers))));
        room.maxPlayers = mp;
      }
      if ([15, 18, 21].includes(Number(msg.targetScore))) {
        room.targetScore = Number(msg.targetScore);
      }
      if ([0, 60, 120, 300].includes(Number(msg.turnTimeLimit))) {
        room.turnTimeLimit = Number(msg.turnTimeLimit);
      }
      broadcastRoom(room);
      broadcastLobby();
      return;
    }

    if (msg.type === 'start_game') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'waiting') return;
      if (room.hostId !== client.playerId) {
        send(ws, { type: 'error', message: '방장만 게임을 시작할 수 있습니다.' });
        return;
      }
      if (room.seats.length < 2) {
        send(ws, { type: 'error', message: '최소 2명(또는 AI 1명 추가)이 있어야 시작할 수 있습니다.' });
        return;
      }
      room.game = createGame(room.seats, {
        targetScore: room.targetScore,
        turnTimeLimit: room.turnTimeLimit
      });
      room.status = 'playing';
      broadcastRoom(room);
      broadcastLobby();
      scheduleAITurnIfNeeded(room);
      return;
    }

    if (msg.type === 'rematch') {
      const room = rooms.get(client.roomId);
      if (!room || room.status !== 'finished') return;
      if (!room.seats.some((s) => s.id === client.playerId)) return;
      if (room.seats.length < 2) {
        send(ws, { type: 'error', message: '재대결하려면 최소 2명의 참가자가 필요합니다.' });
        return;
      }
      room.game = createGame(room.seats, {
        targetScore: room.targetScore,
        turnTimeLimit: room.turnTimeLimit
      });
      room.status = 'playing';
      room.chat.push({
        id: room.chat.length + 1,
        sender: '시스템',
        system: true,
        text: `${client.name}님이 재대결을 시작했습니다!`,
        ts: Date.now()
      });
      broadcastRoom(room);
      broadcastLobby();
      scheduleAITurnIfNeeded(room);
      return;
    }

    if (msg.type === 'game_action') {
      const room = rooms.get(client.roomId);
      if (!room || !room.game || room.status !== 'playing') return;
      const result = applyAction(room.game, client.playerId, msg.action || {});
      if (!result.ok) {
        send(ws, { type: 'error', message: result.error });
        return;
      }
      if (room.game.phase === 'finished') {
        room.status = 'finished';
        updateStatsAfterGame(room.game);
        broadcastLobby();
      }
      broadcastRoom(room);
      scheduleAITurnIfNeeded(room);
      return;
    }

    if (msg.type === 'chat_message') {
      const text = String(msg.text || '').trim().slice(0, 200);
      if (!text) return;

      if (msg.scope === 'room' && client.roomId) {
        const room = rooms.get(client.roomId);
        if (!room) return;
        room.chat.push({
          id: room.chat.length + 1,
          sender: client.name,
          senderId: client.playerId,
          text,
          ts: Date.now()
        });
        if (room.chat.length > 80) room.chat = room.chat.slice(-80);
        broadcastRoom(room);
      } else {
        lobbyChat.push({
          id: lobbyChat.length + 1,
          sender: client.name,
          senderId: client.playerId,
          text,
          ts: Date.now()
        });
        if (lobbyChat.length > 60) lobbyChat.splice(0, lobbyChat.length - 60);
        broadcastLobby();
      }
    }
  });

  ws.on('close', () => {
    const roomId = client.roomId;
    clients.delete(ws);
    if (roomId) {
      const room = rooms.get(roomId);
      if (room) {
        room.spectators.delete(client.playerId);
        if (room.status === 'waiting') {
          // Wait 8 seconds before removing a human from a waiting room in case of page refresh
          const pid = client.playerId;
          setTimeout(() => {
            if (!rooms.has(roomId) || isPlayerConnected(pid)) return;
            const r = rooms.get(roomId);
            if (!r || r.status !== 'waiting') return;
            const idx = r.seats.findIndex((s) => s.id === pid);
            if (idx !== -1) {
              r.seats.splice(idx, 1);
              if (r.hostId === pid) {
                const nextHuman = r.seats.find((s) => !s.isAI);
                r.hostId = nextHuman ? nextHuman.id : null;
              }
            }
            if (!cleanupEmptyWaitingRoom(r)) broadcastRoom(r);
            broadcastLobby();
          }, 8000);
        } else {
          broadcastRoom(room);
        }
      }
    }
    broadcastLobby();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`PokéSplendor Online server running on http://localhost:${PORT}`);
});
