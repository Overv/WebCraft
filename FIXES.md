# WebCraft bug fixes

This branch fixes the bugs, security problems and outdated code found in a full review of WebCraft. Each item below says what was wrong, why it mattered, and how it was fixed.

## How to run it now

```bash
npm install
npm start            # server on http://localhost:3000
npm test             # runs the server tests in test/server.test.js
```

Settings use environment variables:

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port the server listens on |
| `ADMIN_IP` | empty (no admin) | The IP address allowed to use `/kick` |
| `ONE_USER_PER_IP` | `true` | Set to `false` behind a reverse proxy, where every player shares the proxy's address |

---

## 1. Critical

### 1.1 One message could crash the server
**File:** `js/network.js`
**Problem:** Every server handler read `data.nickname`, `data.x` and so on without checking that `data` existed. Sending `emit('nickname')` with no data threw a `TypeError` inside a socket.io handler, and Node exited. Anyone could take the server down with one line, and the same thing worked on `setblock`, `chat` and `player`.
**Fix:**
- Every handler now checks its payload with `isObject`, `isInt` and `isFiniteNum` before using it.
- Every handler is also wrapped in `guard()`, which logs an unexpected exception instead of letting it kill the process.

### 1.2 The server published its own files
**File:** `js/network.js`
**Problem:** `express.static('.')` served the whole folder, so `/server.js`, `/package.json` and the world save file `/world` could all be downloaded.
**Fix:** Only `js/`, `media/`, `style/`, `multiplayer.html` and `singleplayer.html` are served now. `/` redirects to `multiplayer.html`.

### 1.3 A damaged save was replaced with a blank world
**Files:** `js/world.js`, `server.js`
**Problem:**
- `loadFromFile` caught every error and returned `false`, so `server.js` took that to mean "no save", created a fresh flat world and saved it over the old file.
- `saveToFile` wrote straight to `world`, so a crash in the middle of a save left a half-written file, and the next start wiped it.

**Fix:**
- Saves are written to `world.tmp` and then renamed over `world`. The rename is atomic, so the old save survives a crash.
- `loadFromFile` returns `false` only when there's no save file. A damaged file throws an error instead.
- `server.js` stops with a clear message instead of overwriting a save it couldn't read.
- `createFromString` rejects data of the wrong length or with unknown block ids. These used to fill the world with `null` blocks that crashed later.

### 1.4 No `package.json`
**Problem:** Dependencies weren't recorded, so `npm install` fetched whatever was newest. The code mixed socket.io 0.9 and 1.x+ APIs, so some parts never worked on any single version (see 2.1 and 2.2).
**Fix:** Added a `package.json` that pins express 5.3 and socket.io 4.8, plus `npm start` and `npm test` scripts. Added a `.gitignore` for `node_modules/`, `world` and `world.tmp`.

---

## 2. Mismatched or outdated APIs

### 2.1 `/kick` never worked
**File:** `server.js`
**Problem:** The admin check read `client.handshake.address.address`, which only exists in socket.io 0.9. On current versions it's `undefined`, so the check always failed.
**Fix:** It now uses `server.getIp()`, which returns `socket.handshake.address`. The admin IP comes from the `ADMIN_IP` environment variable. Non-admins get "You're not allowed to do that!" instead of "Unknown command!".

### 2.2 The client auto-reconnected and stacked game loops
**Files:** `js/network.js`, `multiplayer.html`
**Problem:** The client passed `{ reconnect: false }`, which is the 0.9 option name. Newer socket.io expects `reconnection`, so after a dropped connection the client reconnected, got the world again, and created a second renderer and a second game loop. Each reconnect added another.
**Fix:**
- Both option names are passed.
- The page also ignores a second `world` or `spawn` message (`gameStarted` flag).
- Pressing Enter twice on the nickname box no longer connects twice.

### 2.3 The render loop kept a CPU core at 100%
**Files:** `multiplayer.html`, `singleplayer.html`
**Problem:** `setInterval(fn, 1)` plus `while (now - time < 0.016);` busy-waited between frames. That kept one core at full load and blocked network and input handling.
**Fix:** Both pages use `requestAnimationFrame` now.

### 2.4 `util.log` is deprecated
**File:** `server.js`
**Problem:** `require("util").log` is deprecated (Node DEP0059).
**Fix:** Replaced with a small `log()` function that uses `console.log` with an ISO timestamp.

### 2.5 WebGL errors were never reported
**File:** `js/render.js`
**Problem:** `getContext()` returns `null` when WebGL isn't available; it doesn't throw. The `try/catch` never caught anything, and the game crashed later with a bare `TypeError`. It also only tried the old `"experimental-webgl"` name.
**Fix:** It tries `"webgl"`, then `"experimental-webgl"`, and shows a real message if neither works.

### 2.6 Page encoding
**Problem:** Both pages declared `ISO-8859-1`.
**Fix:** Changed to `utf-8`.

---

## 3. Server logic

### 3.1 Some nicknames were locked forever
**Problem:** The server stored the raw name in `activeNicknames` but deleted the cleaned-up name when the player left. Names containing `<`, `>`, `"` or `\` were never freed.
**Fix:** The cleaned-up name is stored and deleted.

### 3.2 Nicknames were checked in the wrong order
**Problem:** The length check ran on the raw text before trimming, so an all-space nickname became an empty name. Escaping could also push a name past 15 characters.
**Fix:** The trimmed name must be 1 to 15 characters, and invalid names are rejected with a message. The `join` event now fires after the name is registered.

### 3.3 The input cleaner was wrong
**Problem:** `sanitiseInput` replaced backslashes with `&quot` (no semicolon) and didn't escape `&`, `"` or `'`. Nametags showed a literal `&quot`.
**Fix:** It now escapes `& < > " '` properly. The nametag code reverses all of them, with `&amp;` last.

### 3.4 Block spam put the server and clients out of sync
**Problem:** The rate limiter ran after `setBlock`. The block that triggered the kick was changed on the server but never sent to anyone.
**Fix:** The rate check runs first. Nothing is changed if the player gets kicked.

### 3.5 Players could edit any block in the world
**Problem:** There was no reach check, so a modified client could change any block anywhere.
**Fix:** Edits must be within 8 blocks of the player's eye position. The client's picking range is ±4 blocks, so normal play is unaffected.

### 3.6 Fractional and NaN coordinates got through
**Problem:** `typeof x == "number"` allowed `z = 1.5`, which wrote a stray `"1.5"` property into the block array and was broadcast to everyone. `NaN` also passed.
**Fix:** Coordinates must be whole numbers inside the world (`isInt` and the new `World.inBounds`).

### 3.7 No movement checks
**Problem:** Position updates accepted `NaN`, `Infinity` and instant teleports.
**Fix:**
- Updates must be finite numbers.
- A move of more than 10 blocks in one update is rejected, and the player is sent back to their last valid position.
- Real teleports (`/tp`, `/spawn`) go through `setPos`, which records them so they aren't rejected.

### 3.8 Updates went to players who hadn't joined
**Problem:** Block updates, chat and join/leave messages were sent to every connected socket, including ones that hadn't sent a nickname yet. Those clients had no world, and crashed reading `this.world.blocks`.
**Fix:** Joined players are put in a socket.io room called `players`, and all game messages go to that room.

### 3.9 Players near one viewing angle froze
**Problem:** The check for whether another player can see you used `abs(a - b)` on angles, which ignores wrap-around. 0.1 rad and 6.2 rad counted as far apart, so players at that angle stopped receiving your updates.
**Fix:** Added `angleDiff()`, which takes the shortest way around the circle. Also fixed the "frustrum" spelling.

### 3.10 Chat commands were parsed loosely and leaked
**File:** `server.js`
**Problem:**
- `"/tpxyz"` counted as `/tp`.
- `/tp` with no name matched the first player, because `indexOf("") == 0`.
- Failed and unknown commands returned `false`, so the typed command (`/kick bob`, `/whatever secret`) was broadcast to everyone as chat.

**Fix:**
- Commands are split into a name and an argument.
- An empty name matches nobody, and an exact name match wins over a partial one.
- Commands are never broadcast as chat.
- `/list` shows "(none)" when nobody is on.

### 3.11 Slot count could go wrong
**Problem:** The full-server check used `==`.
**Fix:** It uses `>=`.

### 3.12 Port and IP rule were hard-coded
**Problem:** The port was fixed at 3000, and one-user-per-IP was always on. Behind a reverse proxy, every player has the proxy's IP, so only one could join.
**Fix:** Added the `PORT` and `ONE_USER_PER_IP` environment variables (see the table at the top).

### 3.13 Reloading moved the spawn point
**Problem:** `parseInt` dropped the `.5` when loading, so the spawn moved to a block corner after a restart.
**Fix:** Uses `parseFloat` and checks the values are valid numbers.

---

## 4. Client and gameplay

### 4.1 Placing a block at the world edge crashed single-player
**File:** `js/world.js`
**Problem:** `setBlock` had no bounds check, unlike `getBlock`. Placing at x = −1 threw, and placing above the top wrote past the end of the array.
**Fix:** `setBlock` ignores positions outside the world, and the player code checks `inBounds` before placing.

### 4.2 Moving the player moved the spawn point
**File:** `js/player.js`
**Problem:** `this.pos = world.spawnPoint` shared one object, and the collision code edits `pos` directly, so the spawn point moved with the player.
**Fix:** The player gets a copy of the spawn point.

### 4.3 Physics depended on frame rate
**Problem:**
- Gravity was `-0.5` per frame and friction was `/1.5` per frame, so the game played differently on faster or slower machines.
- After a background tab (timers throttled to about one second), the huge time step let the player fall through the floor.

**Fix:**
- Gravity is now −30 blocks/s², which matches the old feel at 60 fps.
- Friction is scaled by the time step.
- The time step is capped at 50 ms.

### 4.4 Falling off the world
**Problem:** Everything outside the world counts as air, so you could walk off the edge and fall forever.
**Fix:** Falling below z = −10 respawns you at the spawn point.

### 4.5 Keys got stuck
**Problem:** Key releases were ignored while the chat box had focus. Holding W and pressing T to chat left the player walking. Switching windows did the same.
**Fix:**
- Key releases are always recorded.
- All keys are released when chat opens and when the window loses focus.

### 4.6 Browser shortcuts were blocked
**Problem:** The key handler returned `false` for every key, which blocked F5 and other browser shortcuts.
**Fix:** Only the game's own keys (W, A, S, D, Space, T) have their default action blocked.

### 4.7 Mouse crash
**Problem:** Pressing the mouse outside the canvas and releasing it over the canvas read `dragStart` while it was undefined, which threw an error.
**Fix:** A release only acts if the press started on the canvas. Uses `e.button` instead of the deprecated `e.which`.

### 4.8 Players could build inside themselves
**Problem:** Placing a block where the player stands trapped them.
**Fix:** Added `Player.overlapsBlock()`, and placements that overlap the player's body are skipped.

### 4.9 Crashes when players were missing
**Problem:** `onPlayerLeave`, `onPlayerUpdate`, `onPlayerJoin`, `onBlockUpdate` and `onPlayerSetPos` assumed the player or world existed.
**Fix:** Each one checks first and returns if it's missing.

### 4.10 Choppy walk animation
**Problem:** Every position update (about 30 per second per player) started a `setTimeout` that set `moving = false`. Older timers switched the animation off while the player was still walking.
**Fix:** Updates record `lastMove`, and the renderer treats a player as moving for 100 ms after their last move. No timers are used.

### 4.11 Picking errors
**File:** `js/render.js`
**Problem:**
- Every click created and destroyed a framebuffer, a 512×512 texture and a depth buffer.
- Mouse coordinates were page-relative and fractional.
- An unexpected normal value returned a hit with no normal, which crashed `doBlockAction`.

**Fix:**
- The framebuffer is created once and reused.
- Coordinates are made canvas-relative, rounded and clamped.
- An unknown normal counts as a miss.

### 4.12 Stale shading after edits
**Problem:** When a block changed, `onBlockChanged` didn't rebuild the diagonal neighbouring chunks or the chunks below them. Side faces read the light of neighbouring columns, so shading went stale.
**Fix:** A single rule now covers the block's chunk, every neighbouring column and everything below.

### 4.13 Nametag glitches
**Problem:** The shared text canvas was never cleared between names, and long names sampled past its 256 px edge.
**Fix:** The canvas is cleared before each nametag is drawn, and the width is capped at 256.

---

## 5. Code quality

| Problem | Fix |
|---|---|
| `aniangle` leaked as an undeclared global | Declared with `var` |
| `draw()` used the page's global `world` instead of `this.world` | Uses `this.world.players` |
| `console.log('hai')` left in `multiplayer.html` | Removed |
| `style="visiblity: hidden"` typo, so the canvas showed while joining | Fixed to `visibility` |
| Chat was appended with `innerHTML +=`, which re-parsed the whole log each time and grew forever | Each line is its own element, and only the last 100 are kept |
| Chat showed `&gt` with no semicolon | Fixed to `&gt;` |
| `if ( step % 1 == 0 )` in physics was always true | Removed; the comment now says how often each part runs |
| Physics comment said "about once every second", but it steps every 100 ms | Comment corrected |
| Static player models used `DYNAMIC_DRAW` | Changed to `STATIC_DRAW` |

---

## 6. Tests

`test/server.test.js` starts the real server in a temporary folder and checks:

1. Malformed payloads don't crash the server.
2. Only client files are served (`/server.js`, `/world` and `/package.json` return 404).
3. Blank and over-long nicknames are rejected.
4. Nicknames with `<` and `>` are freed after leaving.
5. Block updates: fractional coordinates and out-of-reach edits are rejected, and valid edits reach other players.
6. Sockets that haven't joined don't receive block updates.
7. Unknown commands aren't broadcast as chat.
8. A damaged save stops the server instead of being overwritten.
9. Saves keep the spawn point's `.5`, and no temporary file is left behind.

Run against the original code, 8 of the 9 fail (the server crashes on the first). On this branch all 9 pass. Both pages were also loaded in headless Chrome: they render, the player walks, block clicks work, and no page errors occur.

---

## 7. Known issues not fixed here

These are design limits rather than bugs, or would need a bigger rewrite:

- **No accounts.** Anyone can use any free nickname, and admin rights depend only on IP address.
- **Memory.** The world is stored as nested JavaScript arrays (128×128×32 objects). A `Uint8Array` would use far less memory.
- **Join cost.** The whole world (about 524 KB) is sent as one string to each player who joins.
- **Physics runs in the browser.** Single-player only scans the whole world every 100 ms on the main thread, and lava spreads without limit.
- **HiDPI screens.** `devicePixelRatio` isn't handled, so the game looks blurry there.
- **Texture seams.** Thin lines show between blocks at a distance. That's texture-atlas bleeding, which this branch doesn't change.
