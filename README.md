# Okey 101

A local network multiplayer implementation of **Okey 101**, the popular Turkish tile rummy game, playable on 4 devices without internet.

## How to Run

### Prerequisites
- [Node.js](https://nodejs.org/) (v16+)
- 4 devices (phones, tablets, or laptops) on the same local network

### Setup

```bash
git clone https://github.com/fatihadisov/offline-okey.git
cd offline-okey
npm install
npm start
```

The server prints two URLs:
- `http://localhost:3000` — for the machine running the server
- `http://<your-ip>:3000` — for other devices on the network

### Playing Without Internet (e.g. on a plane)

1. One phone creates a **Wi-Fi hotspot** (no cellular data needed — it just creates a local network)
2. Connect the laptop and all other phones to that hotspot
3. Run `npm start` on the laptop
4. Everyone opens the Network URL in their browser

No app installs required — just a browser.

## How to Play

1. Each player opens the URL and enters their name
2. Once 4 players have joined, tap **Start Game**
3. On your turn:
   - **Tap the draw pile** or **discard pile** to pick up a tile
   - **Tap tiles** in your hand to select them (they lift up with a gold outline)
   - Tap **Meld** to place selected tiles on the table as a set, run, or pair
   - Tap a **meld on the table** with tiles selected to add to an existing meld
   - Tap **Discard** to discard one selected tile and end your turn
4. Use **Sort Color** / **Sort Number** to organize your hand
5. Tap **Scores** to see cumulative scores at any time

## Game Rules

Rules based on [Okey 101 on pagat.com](https://www.pagat.com/rummy/okey101.html).

### Tiles
- 106 total: numbers 1–13 in 4 colors (red, black, blue, yellow), 2 copies each (104) + 2 false jokers

### Joker
- A random **indicator tile** is revealed each round
- The **joker** is the tile with the same color and one number higher (13 wraps to 1)
- Both false jokers and matching tiles act as wild cards in melds

### Melds
- **Set**: 3–4 tiles of the same number in different colors
- **Run**: 3+ consecutive tiles of the same color (1 is always low)
- **Pair**: 2 identical tiles (same number and color, from different copies)
- Jokers can substitute any tile in any meld type

### Opening
- Your first meld(s) must total **101+ points** (tile face values), OR consist of **5+ pairs**
- After opening, you can meld freely and add to any meld on the table

### Turn Flow
- **Draw** from the draw pile or take the top discard (if taking discard, you must use it in a meld)
- **Meld** (optional) — place new melds or add to existing ones
- **Discard** one tile to end your turn

### Winning & Scoring
- A round ends when a player melds all tiles and discards their last one, or the draw pile is empty
- **Winner**: 0 penalty points
- **Losers**: sum of face values of tiles remaining in hand
  - Joker/false joker in hand: 25 points each
  - Not opened: penalty is doubled
  - Winner discards a joker: all losers' penalties are doubled
- Scores accumulate across rounds; lowest total wins

## Tech Stack

| Layer | Technology | Purpose |
|-------|-----------|---------|
| Server | Node.js + Express | HTTP server, static file serving |
| Real-time | Socket.IO (WebSockets) | Bidirectional game state sync |
| Frontend | Vanilla HTML/CSS/JS | Zero build step, works in any browser |
| Network | Wi-Fi hotspot | Local connectivity, no internet needed |

### Architecture

```
Phone Hotspot (local Wi-Fi, no internet)
    |
    +-- Laptop (server) -- Node.js + Socket.IO
    |     \-- browser --> Player 1
    +-- Phone 2 -------- browser --> Player 2
    +-- Phone 3 -------- browser --> Player 3
    +-- Phone 4 -------- browser --> Player 4
```

- The server (`server.js`) holds all game state and validates every action
- Clients are pure rendering — they receive filtered state (you only see your own tiles) and emit action events
- State is broadcast to all players after every action, filtered per-player to hide opponents' hands

### Key Server Events

| Client -> Server | Description |
|-----------------|-------------|
| `join` | Join the game with a player name |
| `start-game` | Start a new round (needs 4 players) |
| `draw-tile` | Draw from the draw pile |
| `take-discard` | Take the top discard (must meld it) |
| `meld-tiles` | Place selected tiles as a new meld |
| `add-to-meld` | Add tiles to an existing meld on the table |
| `discard-tile` | Discard a tile to end turn |
| `sort-hand` | Sort hand by color or number |
| `next-round` | Start next round after round end |

| Server -> Client | Description |
|-----------------|-------------|
| `game-state` | Full filtered game state for this player |
| `lobby-update` | Player list updates in lobby |
| `round-end` | Round results with penalties and scores |
| `error-msg` | Validation error shown as toast |

### Source & Rules Reference

- Game rules: [pagat.com/rummy/okey101.html](https://www.pagat.com/rummy/okey101.html)
