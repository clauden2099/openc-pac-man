# AGENTS.md

Static Canvas Pac-Man game (vanilla JS/HTML/CSS). No package.json, bundler, linter, or tests — nothing to install or build.

## Run

Open `src/index.html` directly, or serve `src/` with any static server (e.g. `npx serve src`). There are no scripts to run.

## Script wiring (must keep in sync)

`src/index.html` loads scripts as plain global scripts — **no ES modules, no imports/exports**:

1. `js/maze.js` — `MAZE`, `TUNNEL_ROW`, `PACMAN_START`, `GHOST_STARTS` (includes initial `dir`)
2. `js/game.js` — logic (`createGame`, `update`, `DIRS`); reads maze globals
3. `js/render.js` — canvas drawing (`draw`); reads `DIRS` from game.js
4. `js/main.js` — loop, keyboard, overlay; calls the globals above

Order matters (dependencies are evaluated at call time via globals), and any new file must be added to the `<script>` list in order. State is passed as `game` objects; `MAZE` itself is immutable.

## Architecture / conventions

- `maze.js` stores the 28x31 maze as readable strings and parses to numbers: `0` empty, `1` wall, `2` dot, `3` ghost-pen door (only `exiting` ghosts pass; free ghosts and Pac-Man are blocked). `createGame()` deep-copies `MAZE` into `game.grid`; rendering and dot consumption read `game.grid`, never `MAZE`.
- **Fixed 60 Hz simulation:** `main.js` runs `update()` via an accumulator (`STEP_MS = 1000 / 60`, `MAX_FRAME_MS = 250`, so a long frame executes at most 15 updates). Rendering still runs every `requestAnimationFrame`, but animation uses `game.ticks` (incremented once per `update()`), not the display refresh rate. Gameplay is frame-rate independent.
- Movement is tile-grid based: positions are floats in cell units; actors only turn/decide at integer cells (`aligned()` tolerance `1e-3`). Speeds are cells per tick: `PACMAN_SPEED = 1 / 12` (5 cells/s) and `GHOST_SPEED = 1 / 15` (4 cells/s). Pac-Man aligns every 12 ticks and ghosts every 15 ticks — don't change speeds or alignment logic without accounting for this.
- **Ghost modes:** each ghost has `mode` set to `waiting`, `exiting`, or `free`. The `chaser` starts `free` at `(13, 11)` facing `left`; the others start `waiting` in the pen and are released in `RELEASE_ORDER` (`ambusher`, `flanker`, `shy`) when `release.dotsEaten` reaches `RELEASE_DOTS` (0, 30, 60) or `release.idleTicks` reaches `RELEASE_IDLE_TICKS` (240 ticks = 4 s). Waiting ghosts do not move logically (only a visual ±4 px sine bounce in `render.js`); exiting ghosts use `stepToward` toward `EXIT_TILE` with `allowPen` and become `free` on row 11 at `x = 13` or `14`. Free ghosts use personality targets and block door (`3`) and pen interior. `resetPositions()` resets positions, directions, modes, and release counters on life loss while preserving eaten dots and score.
- Tunnel wrap only applies on `TUNNEL_ROW` (14).
- Canvas geometry is fixed: `TILE = 20`, 28x31 grid → 560x620 canvas; CSS `#game-wrap` and `#overlay` match those dimensions.
- Game states: `start`, `playing`, `won`, `lost`. Overlay is re-rendered via `innerHTML` in `showOverlay()`.
- UI text and code comments are in Spanish.

## Spec-driven workflow

This repo is a spec-driven-development course project. Installed skills live in `.agents/skills/` (`spec` designs specs into `specs/`, `spec-impl` implements an Approved spec on a spec-named git branch); `skills-lock.json` pins them from `Klerith/fernando-skills`. `specs/` does not exist yet — specs created by the `spec` skill should go there.
