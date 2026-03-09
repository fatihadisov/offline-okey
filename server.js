const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

// ============ CONSTANTS ============
const COLORS = ['red', 'black', 'blue', 'yellow'];
const MAX_PLAYERS = 4;
const OPENING_THRESHOLD = 101;
const JOKER_PENALTY = 25;
const PORT = 3000;

// ============ TILE UTILITIES ============
function createTiles() {
  const tiles = [];
  let id = 0;
  for (let copy = 0; copy < 2; copy++) {
    for (const color of COLORS) {
      for (let num = 1; num <= 13; num++) {
        tiles.push({ id: id++, number: num, color, isFalseJoker: false });
      }
    }
  }
  tiles.push({ id: id++, number: 0, color: 'joker', isFalseJoker: true });
  tiles.push({ id: id++, number: 0, color: 'joker', isFalseJoker: true });
  return tiles;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function isJoker(tile, jokerColor, jokerNumber) {
  if (tile.isFalseJoker) return true;
  return tile.color === jokerColor && tile.number === jokerNumber;
}

function tileValue(tile) {
  if (tile.isFalseJoker) return JOKER_PENALTY;
  return tile.number;
}

// ============ GAME STATE ============
const game = {
  players: [],
  drawPile: [],
  discardPile: [],
  tableMelds: [],
  indicatorTile: null,
  jokerColor: '',
  jokerNumber: 0,
  currentPlayerIndex: 0,
  phase: 'waiting', // waiting | playing | roundEnd
  turnPhase: 'draw', // draw | play
  dealerIndex: 0,
  scores: [],
  round: 0,
  hasDrawn: false,
  mustMeldTileId: null, // when taking from discard, must meld this tile
  firstTurn: false, // first player (22 tiles) skips draw
};

function resetRound() {
  const tiles = shuffle(createTiles());

  // Pick indicator tile (remove from pile)
  const indicatorIndex = Math.floor(Math.random() * tiles.length);
  game.indicatorTile = tiles.splice(indicatorIndex, 1)[0];

  // Determine joker
  if (game.indicatorTile.isFalseJoker) {
    // If false joker is indicator, joker is... pick random color+13 as convention
    game.jokerColor = COLORS[Math.floor(Math.random() * 4)];
    game.jokerNumber = 13;
  } else {
    game.jokerColor = game.indicatorTile.color;
    game.jokerNumber = game.indicatorTile.number === 13 ? 1 : game.indicatorTile.number + 1;
  }

  // Deal tiles
  // First player (right of dealer) gets 22, others get 21
  const starterIndex = (game.dealerIndex + 1) % 4;
  game.currentPlayerIndex = starterIndex;

  for (let i = 0; i < 4; i++) {
    const pIdx = (starterIndex + i) % 4;
    const count = i === 0 ? 22 : 21;
    game.players[pIdx].hand = tiles.splice(0, count);
    game.players[pIdx].hasOpened = false;
  }

  game.drawPile = tiles;
  game.discardPile = [];
  game.tableMelds = [];
  game.phase = 'playing';
  game.turnPhase = 'play'; // first player has 22, starts with play phase (no draw)
  game.hasDrawn = true; // first player doesn't draw
  game.firstTurn = true;
  game.mustMeldTileId = null;
  game.round++;
}

// ============ MELD VALIDATION ============
function validateSet(tiles, jkColor, jkNum) {
  if (tiles.length < 3 || tiles.length > 4) return false;

  const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));
  const jokerCount = tiles.length - nonJokers.length;

  if (nonJokers.length === 0) return tiles.length >= 3 && tiles.length <= 4;

  // All non-jokers must have same number
  const numbers = new Set(nonJokers.map(t => t.number));
  if (numbers.size > 1) return false;

  // All non-jokers must have different colors
  const colors = nonJokers.map(t => t.color);
  if (new Set(colors).size !== colors.length) return false;

  return true;
}

function validateRun(tiles, jkColor, jkNum) {
  if (tiles.length < 3 || tiles.length > 13) return false;

  const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));
  const jokerCount = tiles.length - nonJokers.length;

  if (nonJokers.length === 0) return true; // all jokers

  // All non-jokers must be same color
  const colors = new Set(nonJokers.map(t => t.color));
  if (colors.size > 1) return false;

  // Sort by number
  const sorted = [...nonJokers].sort((a, b) => a.number - b.number);

  // Check for duplicate numbers
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].number === sorted[i - 1].number) return false;
  }

  // Try all valid starting positions
  const len = tiles.length;
  for (let start = 1; start <= 14 - len; start++) {
    const positions = new Set();
    for (let i = 0; i < len; i++) positions.add(start + i);

    let valid = true;
    for (const t of nonJokers) {
      if (!positions.has(t.number)) { valid = false; break; }
    }
    if (valid) return true;
  }

  return false;
}

function validatePair(tiles, jkColor, jkNum) {
  if (tiles.length !== 2) return false;

  const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));

  if (nonJokers.length === 0) return true; // two jokers = pair
  if (nonJokers.length === 1) return true; // one joker + one tile = pair
  // Both non-jokers: must be same number and same color (different copies)
  return nonJokers[0].number === nonJokers[1].number &&
         nonJokers[0].color === nonJokers[1].color &&
         nonJokers[0].id !== nonJokers[1].id;
}

function classifyMeld(tiles, jkColor, jkNum) {
  if (validatePair(tiles, jkColor, jkNum)) return 'pair';
  if (validateSet(tiles, jkColor, jkNum)) return 'set';
  if (validateRun(tiles, jkColor, jkNum)) return 'run';
  return null;
}

function calculateMeldValue(tiles, jkColor, jkNum) {
  const type = classifyMeld(tiles, jkColor, jkNum);
  if (!type) return 0;

  if (type === 'pair') {
    // Pair value = sum of face values of the two tiles
    const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));
    if (nonJokers.length >= 1) {
      return nonJokers[0].number * 2;
    }
    return 0; // edge case: two jokers
  }

  if (type === 'set') {
    const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));
    if (nonJokers.length > 0) {
      return nonJokers[0].number * tiles.length;
    }
    return 0;
  }

  if (type === 'run') {
    // Figure out the actual number range
    const nonJokers = tiles.filter(t => !isJoker(t, jkColor, jkNum));
    if (nonJokers.length === 0) return 0;

    const sorted = [...nonJokers].sort((a, b) => a.number - b.number);
    const len = tiles.length;

    for (let start = 1; start <= 14 - len; start++) {
      const positions = [];
      for (let i = 0; i < len; i++) positions.push(start + i);

      let valid = true;
      for (const t of sorted) {
        if (!positions.includes(t.number)) { valid = false; break; }
      }
      if (valid) {
        return positions.reduce((sum, n) => sum + n, 0);
      }
    }
    return 0;
  }
  return 0;
}

// ============ SCORING ============
function calculateRoundScores(winnerIndex, winnerDiscardedJoker) {
  const penalties = [];
  for (let i = 0; i < 4; i++) {
    if (i === winnerIndex) {
      penalties.push(0);
    } else {
      let penalty = 0;
      for (const tile of game.players[i].hand) {
        if (isJoker(tile, game.jokerColor, game.jokerNumber)) {
          penalty += JOKER_PENALTY;
        } else {
          penalty += tile.number;
        }
      }
      // Double penalty if not opened
      if (!game.players[i].hasOpened) {
        penalty *= 2;
      }
      // Double penalty if winner discarded joker
      if (winnerDiscardedJoker) {
        penalty *= 2;
      }
      penalties.push(penalty);
    }
  }
  return penalties;
}

// ============ STATE BROADCASTING ============
function getStateForPlayer(playerIndex) {
  const p = game.players[playerIndex];
  if (!p) return null;

  return {
    hand: p.hand,
    myIndex: playerIndex,
    players: game.players.map((pl, i) => ({
      name: pl.name,
      tileCount: pl.hand.length,
      hasOpened: pl.hasOpened,
      isConnected: pl.isConnected,
      isMe: i === playerIndex,
    })),
    tableMelds: game.tableMelds,
    drawPileCount: game.drawPile.length,
    discardTop: game.discardPile.length > 0
      ? game.discardPile[game.discardPile.length - 1]
      : null,
    currentPlayerIndex: game.currentPlayerIndex,
    isMyTurn: game.currentPlayerIndex === playerIndex,
    turnPhase: game.turnPhase,
    hasDrawn: game.currentPlayerIndex === playerIndex ? game.hasDrawn : false,
    indicatorTile: game.indicatorTile,
    jokerColor: game.jokerColor,
    jokerNumber: game.jokerNumber,
    scores: game.scores,
    round: game.round,
    phase: game.phase,
    mustMeldTileId: game.currentPlayerIndex === playerIndex ? game.mustMeldTileId : null,
  };
}

function broadcastState() {
  for (let i = 0; i < game.players.length; i++) {
    const p = game.players[i];
    if (p.socketId) {
      io.to(p.socketId).emit('game-state', getStateForPlayer(i));
    }
  }
}

function broadcastLobby() {
  const lobbyData = {
    players: game.players.map(p => ({ name: p.name, isConnected: p.isConnected })),
    phase: game.phase,
  };
  io.emit('lobby-update', lobbyData);
}

function advanceTurn() {
  game.currentPlayerIndex = (game.currentPlayerIndex + 1) % 4;
  game.turnPhase = 'draw';
  game.hasDrawn = false;
  game.mustMeldTileId = null;
  game.firstTurn = false;
}

function checkDrawPileEmpty() {
  if (game.drawPile.length === 0) {
    endRound(-1, false); // no winner, draw
    return true;
  }
  return false;
}

function endRound(winnerIndex, winnerDiscardedJoker) {
  game.phase = 'roundEnd';

  let penalties;
  if (winnerIndex === -1) {
    // Draw - everyone gets penalties
    penalties = [];
    for (let i = 0; i < 4; i++) {
      let penalty = 0;
      for (const tile of game.players[i].hand) {
        if (isJoker(tile, game.jokerColor, game.jokerNumber)) {
          penalty += JOKER_PENALTY;
        } else {
          penalty += tile.number;
        }
      }
      if (!game.players[i].hasOpened) penalty *= 2;
      penalties.push(penalty);
    }
  } else {
    penalties = calculateRoundScores(winnerIndex, winnerDiscardedJoker);
  }

  for (let i = 0; i < 4; i++) {
    game.scores[i] = (game.scores[i] || 0) + penalties[i];
  }

  const roundData = {
    winnerIndex,
    winnerName: winnerIndex >= 0 ? game.players[winnerIndex].name : null,
    penalties,
    totalScores: [...game.scores],
    round: game.round,
  };

  io.emit('round-end', roundData);
  broadcastState();
}

// ============ SOCKET HANDLERS ============
io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  socket.on('join', (playerName) => {
    // Check if reconnecting
    const existing = game.players.findIndex(p => p.name === playerName && !p.isConnected);
    if (existing !== -1) {
      game.players[existing].socketId = socket.id;
      game.players[existing].isConnected = true;
      socket.playerIndex = existing;
      socket.emit('joined', { index: existing, name: playerName });
      if (game.phase === 'playing') {
        broadcastState();
      } else {
        broadcastLobby();
      }
      return;
    }

    if (game.players.length >= MAX_PLAYERS) {
      socket.emit('error-msg', 'Game is full (4 players max).');
      return;
    }

    if (game.phase !== 'waiting') {
      socket.emit('error-msg', 'Game already in progress.');
      return;
    }

    const idx = game.players.length;
    game.players.push({
      name: playerName,
      socketId: socket.id,
      hand: [],
      hasOpened: false,
      isConnected: true,
    });
    socket.playerIndex = idx;

    socket.emit('joined', { index: idx, name: playerName });
    broadcastLobby();
  });

  socket.on('start-game', () => {
    if (game.players.length !== 4) {
      socket.emit('error-msg', 'Need exactly 4 players to start.');
      return;
    }
    if (game.phase !== 'waiting' && game.phase !== 'roundEnd') {
      socket.emit('error-msg', 'Game already in progress.');
      return;
    }

    game.dealerIndex = game.phase === 'roundEnd'
      ? (game.dealerIndex + 1) % 4
      : 0;
    game.scores = game.scores.length ? game.scores : [0, 0, 0, 0];

    resetRound();
    broadcastState();
  });

  socket.on('draw-tile', () => {
    const idx = socket.playerIndex;
    if (idx === undefined || idx !== game.currentPlayerIndex) return;
    if (game.phase !== 'playing') return;
    if (game.hasDrawn) {
      socket.emit('error-msg', 'Already drew this turn.');
      return;
    }

    if (checkDrawPileEmpty()) return;

    const tile = game.drawPile.pop();
    game.players[idx].hand.push(tile);
    game.hasDrawn = true;
    game.turnPhase = 'play';
    game.mustMeldTileId = null;
    broadcastState();
  });

  socket.on('take-discard', () => {
    const idx = socket.playerIndex;
    if (idx === undefined || idx !== game.currentPlayerIndex) return;
    if (game.phase !== 'playing') return;
    if (game.hasDrawn) {
      socket.emit('error-msg', 'Already drew this turn.');
      return;
    }
    if (game.discardPile.length === 0) {
      socket.emit('error-msg', 'Discard pile is empty.');
      return;
    }

    const tile = game.discardPile.pop();
    game.players[idx].hand.push(tile);
    game.hasDrawn = true;
    game.turnPhase = 'play';
    game.mustMeldTileId = tile.id;
    broadcastState();
  });

  socket.on('meld-tiles', (tileIds) => {
    const idx = socket.playerIndex;
    if (idx === undefined || idx !== game.currentPlayerIndex) return;
    if (game.phase !== 'playing') return;
    if (!game.hasDrawn && !game.firstTurn) {
      socket.emit('error-msg', 'Draw a tile first.');
      return;
    }

    if (!Array.isArray(tileIds) || tileIds.length < 2) {
      socket.emit('error-msg', 'Select at least 2 tiles to meld.');
      return;
    }

    const hand = game.players[idx].hand;
    const meldTiles = [];
    for (const tid of tileIds) {
      const tile = hand.find(t => t.id === tid);
      if (!tile) {
        socket.emit('error-msg', 'Tile not in your hand.');
        return;
      }
      meldTiles.push(tile);
    }

    const meldType = classifyMeld(meldTiles, game.jokerColor, game.jokerNumber);
    if (!meldType) {
      socket.emit('error-msg', 'Invalid meld. Must be a valid set, run, or pair.');
      return;
    }

    // Check opening requirement
    if (!game.players[idx].hasOpened) {
      // Collect all melds being placed this turn (we handle one at a time, so check cumulative)
      // For opening, player needs total meld value >= 101 or >= 5 pairs
      // We'll check at meld time: if not opened, must open with sufficient value
      const meldValue = calculateMeldValue(meldTiles, game.jokerColor, game.jokerNumber);

      // Check if this is a pair-based opening
      if (meldType === 'pair') {
        // Count pairs already placed this round by this player (pending melds)
        // For simplicity, count pairs in tableMelds by this player
        const existingPairs = game.tableMelds.filter(
          m => m.playerIndex === idx && m.type === 'pair'
        ).length;
        // Need at least 5 pairs total to open with pairs
        if (existingPairs + 1 < 5) {
          // Not enough pairs yet, but allow placing - check at discard time
          // Actually, let's allow placing melds and check opening at discard
        }
      }

      // Allow placing melds - we'll validate opening at discard time
      // But give feedback about current value
    }

    // Remove tiles from hand
    for (const tid of tileIds) {
      const handIdx = game.players[idx].hand.findIndex(t => t.id === tid);
      if (handIdx !== -1) game.players[idx].hand.splice(handIdx, 1);
    }

    game.tableMelds.push({
      tiles: meldTiles,
      playerIndex: idx,
      type: meldType,
    });

    // If the must-meld tile was included, clear the requirement
    if (game.mustMeldTileId !== null && tileIds.includes(game.mustMeldTileId)) {
      game.mustMeldTileId = null;
    }

    broadcastState();
  });

  socket.on('add-to-meld', ({ tileIds, meldIndex }) => {
    const idx = socket.playerIndex;
    if (idx === undefined || idx !== game.currentPlayerIndex) return;
    if (game.phase !== 'playing') return;
    if (!game.hasDrawn && !game.firstTurn) {
      socket.emit('error-msg', 'Draw a tile first.');
      return;
    }

    if (!game.players[idx].hasOpened) {
      socket.emit('error-msg', 'You must open first before adding to melds.');
      return;
    }

    if (meldIndex < 0 || meldIndex >= game.tableMelds.length) {
      socket.emit('error-msg', 'Invalid meld.');
      return;
    }

    const hand = game.players[idx].hand;
    const newTiles = [];
    for (const tid of tileIds) {
      const tile = hand.find(t => t.id === tid);
      if (!tile) {
        socket.emit('error-msg', 'Tile not in your hand.');
        return;
      }
      newTiles.push(tile);
    }

    const existingMeld = game.tableMelds[meldIndex];
    const combined = [...existingMeld.tiles, ...newTiles];

    // Validate the combined meld
    const newType = classifyMeld(combined, game.jokerColor, game.jokerNumber);
    if (!newType) {
      socket.emit('error-msg', 'Adding these tiles would make an invalid meld.');
      return;
    }

    // Pairs can't grow beyond 2
    if (existingMeld.type === 'pair' && combined.length > 2) {
      socket.emit('error-msg', 'Cannot add to a pair.');
      return;
    }

    // Remove from hand
    for (const tid of tileIds) {
      const handIdx = game.players[idx].hand.findIndex(t => t.id === tid);
      if (handIdx !== -1) game.players[idx].hand.splice(handIdx, 1);
    }

    existingMeld.tiles = combined;
    existingMeld.type = newType;

    if (game.mustMeldTileId !== null && tileIds.includes(game.mustMeldTileId)) {
      game.mustMeldTileId = null;
    }

    broadcastState();
  });

  socket.on('discard-tile', (tileId) => {
    const idx = socket.playerIndex;
    if (idx === undefined || idx !== game.currentPlayerIndex) return;
    if (game.phase !== 'playing') return;
    if (!game.hasDrawn && !game.firstTurn) {
      socket.emit('error-msg', 'Draw a tile first.');
      return;
    }

    const hand = game.players[idx].hand;
    const tileIndex = hand.findIndex(t => t.id === tileId);
    if (tileIndex === -1) {
      socket.emit('error-msg', 'Tile not in your hand.');
      return;
    }

    // Check must-meld constraint (took from discard but didn't meld that tile)
    if (game.mustMeldTileId !== null) {
      socket.emit('error-msg', 'You took from discard - you must use that tile in a meld before discarding.');
      return;
    }

    // Check opening status
    // Count melds placed by this player this game
    const myMelds = game.tableMelds.filter(m => m.playerIndex === idx);
    if (myMelds.length > 0 && !game.players[idx].hasOpened) {
      // Check if opening requirements are met
      const totalValue = myMelds.reduce(
        (sum, m) => sum + calculateMeldValue(m.tiles, game.jokerColor, game.jokerNumber), 0
      );
      const pairCount = myMelds.filter(m => m.type === 'pair').length;

      if (totalValue >= OPENING_THRESHOLD || pairCount >= 5) {
        game.players[idx].hasOpened = true;
      } else {
        // Return melds to hand and reject
        for (const meld of myMelds) {
          game.players[idx].hand.push(...meld.tiles);
        }
        game.tableMelds = game.tableMelds.filter(m => m.playerIndex !== idx);
        socket.emit('error-msg', `Opening melds must total at least ${OPENING_THRESHOLD} points, or include 5+ pairs. Current total: ${totalValue}.`);
        broadcastState();
        return;
      }
    }

    // Discard the tile
    const discardedTile = hand.splice(tileIndex, 1)[0];
    game.discardPile.push(discardedTile);

    const discardedJoker = isJoker(discardedTile, game.jokerColor, game.jokerNumber);

    // Check win: hand is empty after discard
    if (hand.length === 0) {
      endRound(idx, discardedJoker);
      return;
    }

    advanceTurn();

    if (!checkDrawPileEmpty()) {
      broadcastState();
    }
  });

  socket.on('sort-hand', (mode) => {
    const idx = socket.playerIndex;
    if (idx === undefined) return;

    const hand = game.players[idx].hand;

    if (mode === 'color') {
      hand.sort((a, b) => {
        if (a.isFalseJoker && !b.isFalseJoker) return 1;
        if (!a.isFalseJoker && b.isFalseJoker) return -1;
        if (a.isFalseJoker && b.isFalseJoker) return 0;
        const ci = COLORS.indexOf(a.color) - COLORS.indexOf(b.color);
        return ci !== 0 ? ci : a.number - b.number;
      });
    } else if (mode === 'number') {
      hand.sort((a, b) => {
        if (a.isFalseJoker && !b.isFalseJoker) return 1;
        if (!a.isFalseJoker && b.isFalseJoker) return -1;
        if (a.isFalseJoker && b.isFalseJoker) return 0;
        const ni = a.number - b.number;
        return ni !== 0 ? ni : COLORS.indexOf(a.color) - COLORS.indexOf(b.color);
      });
    }

    broadcastState();
  });

  socket.on('reorder-hand', (tileIds) => {
    const idx = socket.playerIndex;
    if (idx === undefined) return;

    const hand = game.players[idx].hand;
    if (!Array.isArray(tileIds) || tileIds.length !== hand.length) return;

    const reordered = [];
    for (const tid of tileIds) {
      const tile = hand.find(t => t.id === tid);
      if (!tile) return;
      reordered.push(tile);
    }
    game.players[idx].hand = reordered;
    broadcastState();
  });

  socket.on('next-round', () => {
    if (game.phase !== 'roundEnd') return;
    game.dealerIndex = (game.dealerIndex + 1) % 4;
    resetRound();
    broadcastState();
  });

  socket.on('disconnect', () => {
    const idx = game.players.findIndex(p => p.socketId === socket.id);
    if (idx !== -1) {
      game.players[idx].isConnected = false;
      console.log(`Player ${game.players[idx].name} disconnected`);
      if (game.phase === 'playing') {
        broadcastState();
      } else {
        broadcastLobby();
      }
    }
  });
});

// ============ START SERVER ============
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  Okey 101 Server Running!`);
  console.log(`  -----------------------`);
  console.log(`  Local:   http://localhost:${PORT}`);

  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        console.log(`  Network: http://${iface.address}:${PORT}`);
      }
    }
  }
  console.log(`\n  Share the Network URL with your friends!\n`);
});
