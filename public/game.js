const socket = io();

// ============ STATE ============
let state = null;
let selectedTiles = new Set();
let myName = '';
let myIndex = -1;
let joined = false;
let toastTimer = null;

// ============ DOM REFS ============
const $ = id => document.getElementById(id);
const lobbyScreen = $('lobby-screen');
const gameScreen = $('game-screen');
const joinForm = $('join-form');
const playerNameInput = $('player-name');
const joinBtn = $('join-btn');
const startBtn = $('start-btn');
const playerSlots = $('player-slots');
const roundNum = $('round-num');
const indicatorTileEl = $('indicator-tile');
const jokerInfoEl = $('joker-info');
const opponentsArea = $('opponents-area');
const statusMessage = $('status-message');
const tableMelds = $('table-melds');
const drawPile = $('draw-pile');
const discardPile = $('discard-pile');
const discardTop = $('discard-top');
const drawCount = $('draw-count');
const playerHand = $('player-hand');
const sortColorBtn = $('sort-color-btn');
const sortNumberBtn = $('sort-number-btn');
const meldBtn = $('meld-btn');
const discardBtn = $('discard-btn');
const scoresBtn = $('scores-btn');
const scoreModal = $('score-modal');
const modalTitle = $('modal-title');
const scoreTableContainer = $('score-table-container');
const roundPenalties = $('round-penalties');
const modalCloseBtn = $('modal-close-btn');
const nextRoundBtn = $('next-round-btn');
const toastEl = $('toast');
const addMeldModal = $('add-meld-modal');
const meldChoices = $('meld-choices');

// ============ LOBBY ============
joinBtn.addEventListener('click', () => {
  const name = playerNameInput.value.trim();
  if (!name) return;
  myName = name;
  socket.emit('join', name);
});

playerNameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') joinBtn.click();
});

startBtn.addEventListener('click', () => {
  socket.emit('start-game');
});

socket.on('joined', (data) => {
  myIndex = data.index;
  joined = true;
  joinForm.style.display = 'none';
  startBtn.style.display = 'inline-block';
});

socket.on('lobby-update', (data) => {
  const slots = playerSlots.children;
  for (let i = 0; i < 4; i++) {
    if (data.players[i]) {
      slots[i].textContent = data.players[i].name;
      slots[i].className = 'player-slot ' + (data.players[i].isConnected ? 'filled' : 'disconnected');
    } else {
      slots[i].textContent = 'Waiting...';
      slots[i].className = 'player-slot empty';
    }
  }
});

// ============ GAME STATE UPDATES ============
socket.on('game-state', (newState) => {
  state = newState;
  myIndex = state.myIndex;

  // Switch to game screen
  lobbyScreen.style.display = 'none';
  gameScreen.style.display = 'flex';

  // Clean up selection - remove tiles no longer in hand
  const handIds = new Set(state.hand.map(t => t.id));
  for (const id of selectedTiles) {
    if (!handIds.has(id)) selectedTiles.delete(id);
  }

  renderGame();
});

// ============ ROUND END ============
socket.on('round-end', (data) => {
  showRoundEndModal(data);
});

// ============ ERROR ============
socket.on('error-msg', (msg) => {
  showToast(msg);
});

// ============ RENDER ============
function renderGame() {
  if (!state) return;

  // Header
  roundNum.textContent = state.round;
  renderIndicatorTile();
  renderJokerInfo();

  // Opponents
  renderOpponents();

  // Status
  renderStatus();

  // Table melds
  renderTableMelds();

  // Draw / Discard
  renderPiles();

  // Hand
  renderHand();

  // Action buttons
  updateActionButtons();
}

function renderIndicatorTile() {
  if (!state.indicatorTile) return;
  indicatorTileEl.innerHTML = '';
  indicatorTileEl.className = 'tile mini';
  applyTileStyle(indicatorTileEl, state.indicatorTile);
}

function renderJokerInfo() {
  const colorNames = { red: 'Red', black: 'Black', blue: 'Blue', yellow: 'Yellow' };
  jokerInfoEl.textContent = `${colorNames[state.jokerColor] || ''} ${state.jokerNumber}`;
}

function renderOpponents() {
  opponentsArea.innerHTML = '';

  for (let i = 0; i < state.players.length; i++) {
    if (i === myIndex) continue;
    const p = state.players[i];
    const card = document.createElement('div');
    card.className = 'opponent-card' +
      (state.currentPlayerIndex === i ? ' active' : '') +
      (!p.isConnected ? ' disconnected' : '');

    let badges = '';
    if (p.hasOpened) badges += '<span class="opponent-badge">Opened</span>';

    card.innerHTML = `
      <div class="opponent-name">${escapeHtml(p.name)}</div>
      <div class="opponent-tiles">${p.tileCount} tiles</div>
      ${badges}
    `;
    opponentsArea.appendChild(card);
  }
}

function renderStatus() {
  if (state.phase === 'roundEnd') {
    statusMessage.textContent = 'Round over!';
    return;
  }

  if (!state.isMyTurn) {
    const current = state.players[state.currentPlayerIndex];
    statusMessage.textContent = `${current ? current.name : '?'}'s turn`;
    return;
  }

  if (!state.hasDrawn && state.turnPhase === 'draw') {
    statusMessage.textContent = 'Your turn - Draw a tile';
  } else if (state.mustMeldTileId !== null) {
    statusMessage.textContent = 'You took from discard - must meld that tile';
  } else {
    statusMessage.textContent = 'Your turn - Meld or Discard';
  }
}

function renderTableMelds() {
  tableMelds.innerHTML = '';

  if (state.tableMelds.length === 0) {
    tableMelds.innerHTML = '<div style="color: rgba(255,255,255,0.15); font-size: 0.75rem; padding: 12px;">No melds yet</div>';
    return;
  }

  state.tableMelds.forEach((meld, meldIdx) => {
    const meldEl = document.createElement('div');
    meldEl.className = 'table-meld';

    const ownerLabel = document.createElement('span');
    ownerLabel.className = 'meld-owner';
    ownerLabel.textContent = state.players[meld.playerIndex]?.name?.charAt(0) || '?';
    meldEl.appendChild(ownerLabel);

    meld.tiles.forEach(tile => {
      const tileEl = createTileElement(tile, true);
      meldEl.appendChild(tileEl);
    });

    // Click to add tiles to this meld
    meldEl.addEventListener('click', () => {
      if (!state.isMyTurn || selectedTiles.size === 0) return;
      if (!state.hasDrawn && state.turnPhase === 'draw') return;
      socket.emit('add-to-meld', {
        tileIds: Array.from(selectedTiles),
        meldIndex: meldIdx,
      });
      selectedTiles.clear();
    });

    tableMelds.appendChild(meldEl);
  });
}

function renderPiles() {
  drawCount.textContent = state.drawPileCount;

  // Draw pile - highlight if it's our turn to draw
  drawPile.className = 'pile-stack' +
    (state.isMyTurn && !state.hasDrawn ? ' active-pile' : '');

  // Discard pile
  if (state.discardTop) {
    discardTop.innerHTML = '';
    discardTop.className = 'tile';
    applyTileStyle(discardTop, state.discardTop);

    discardPile.className = 'pile-stack' +
      (state.isMyTurn && !state.hasDrawn ? ' active-pile' : '');
  } else {
    discardTop.innerHTML = '';
    discardTop.className = 'tile empty-pile';
    discardPile.className = 'pile-stack';
  }
}

function renderHand() {
  playerHand.innerHTML = '';

  state.hand.forEach((tile, i) => {
    const el = createTileElement(tile, false);
    if (selectedTiles.has(tile.id)) {
      el.classList.add('selected');
    }
    el.addEventListener('click', () => toggleTileSelection(tile.id));
    // Deal animation
    el.classList.add('deal-anim');
    el.style.animationDelay = `${i * 0.02}s`;
    playerHand.appendChild(el);
  });
}

function createTileElement(tile, mini) {
  const el = document.createElement('div');
  el.className = 'tile' + (mini ? ' mini' : '');
  applyTileStyle(el, tile);
  return el;
}

function applyTileStyle(el, tile) {
  if (tile.isFalseJoker) {
    el.classList.add('false-joker-tile', 'color-joker');
    el.innerHTML = '<span class="tile-number">J</span>';
    return;
  }

  const isJk = state && tile.color === state.jokerColor && tile.number === state.jokerNumber;

  el.classList.add(`color-${tile.color}`);
  if (isJk) el.classList.add('joker-tile');

  el.innerHTML = `
    <span class="tile-number">${tile.number}</span>
    <span class="tile-dot color-${tile.color}"></span>
    ${isJk ? '<span class="joker-star">&#9733;</span>' : ''}
  `;
}

function toggleTileSelection(tileId) {
  if (selectedTiles.has(tileId)) {
    selectedTiles.delete(tileId);
  } else {
    selectedTiles.add(tileId);
  }
  renderHand();
  updateActionButtons();
}

function updateActionButtons() {
  const canAct = state && state.isMyTurn && (state.hasDrawn || state.turnPhase === 'play');

  meldBtn.disabled = !canAct || selectedTiles.size < 2;
  discardBtn.disabled = !canAct || selectedTiles.size !== 1;
}

// ============ ACTIONS ============
drawPile.addEventListener('click', () => {
  if (!state || !state.isMyTurn || state.hasDrawn) return;
  socket.emit('draw-tile');
});

discardPile.addEventListener('click', () => {
  if (!state || !state.isMyTurn || state.hasDrawn) return;
  if (!state.discardTop) return;
  socket.emit('take-discard');
});

meldBtn.addEventListener('click', () => {
  if (selectedTiles.size < 2) return;
  socket.emit('meld-tiles', Array.from(selectedTiles));
  selectedTiles.clear();
});

discardBtn.addEventListener('click', () => {
  if (selectedTiles.size !== 1) return;
  const tileId = Array.from(selectedTiles)[0];
  socket.emit('discard-tile', tileId);
  selectedTiles.clear();
});

sortColorBtn.addEventListener('click', () => {
  socket.emit('sort-hand', 'color');
  selectedTiles.clear();
});

sortNumberBtn.addEventListener('click', () => {
  socket.emit('sort-hand', 'number');
  selectedTiles.clear();
});

// ============ SCORE MODAL ============
scoresBtn.addEventListener('click', () => {
  if (!state) return;
  showScoreModal();
});

function showScoreModal() {
  modalTitle.textContent = 'Scores';
  renderScoreTable(state.scores, null);
  roundPenalties.style.display = 'none';
  nextRoundBtn.style.display = 'none';
  modalCloseBtn.style.display = 'inline-block';
  scoreModal.style.display = 'flex';
}

function showRoundEndModal(data) {
  if (data.winnerName) {
    modalTitle.textContent = `${data.winnerName} wins!`;
  } else {
    modalTitle.textContent = 'Draw - Pile Empty!';
  }

  renderScoreTable(data.totalScores, data.penalties);

  // Show penalties
  roundPenalties.style.display = 'block';
  let penaltyHTML = '<div class="round-penalty-text">Round penalties:</div>';
  data.penalties.forEach((p, i) => {
    if (state && state.players[i]) {
      const isWinner = i === data.winnerIndex;
      penaltyHTML += `<div style="color: ${isWinner ? 'var(--gold)' : '#ef5350'}; margin: 2px 0;">
        ${escapeHtml(state.players[i].name)}: ${isWinner ? '0' : '+' + p}
      </div>`;
    }
  });
  roundPenalties.innerHTML = penaltyHTML;

  modalCloseBtn.style.display = 'none';
  nextRoundBtn.style.display = 'inline-block';
  scoreModal.style.display = 'flex';
}

function renderScoreTable(scores, penalties) {
  if (!state || !scores) {
    scoreTableContainer.innerHTML = '';
    return;
  }

  const minScore = Math.min(...scores);
  let html = '<table class="score-table"><thead><tr><th>Player</th><th>Total</th></tr></thead><tbody>';
  scores.forEach((s, i) => {
    const isLeader = s === minScore;
    html += `<tr class="${isLeader ? 'winner-row' : ''}">
      <td>${escapeHtml(state.players[i]?.name || '?')}</td>
      <td class="${s > 0 ? 'penalty' : ''}">${s}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  scoreTableContainer.innerHTML = html;
}

modalCloseBtn.addEventListener('click', () => {
  scoreModal.style.display = 'none';
});

nextRoundBtn.addEventListener('click', () => {
  scoreModal.style.display = 'none';
  socket.emit('next-round');
});

// ============ ADD MELD MODAL ============
function closeAddMeldModal() {
  addMeldModal.style.display = 'none';
}

// ============ TOAST ============
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.style.display = 'none';
  }, 3000);
}

// ============ UTILS ============
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
