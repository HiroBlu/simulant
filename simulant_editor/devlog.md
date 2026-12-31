# Simulant Studio — Development Log (Sync & Editor Issues)

**Timestamp:** `2026-12-31 04:39:20 +01:00`  
**Workspace:** `c:\Users\WhiteHorse\CODE\simulant_editor`  
**Base Game Ground Truth:** `Simulant alpha.html` (Vite single-file Three.js r188 FPS)

---

## 1. Environment & Tooling Issues

| # | Problem | Root Cause | Resolution |
| :--- | :--- | :--- | :--- |
| 1 | **`npm` commands failed in PowerShell** | Windows PowerShell `ExecutionPolicy` blocked `npm.ps1`. | Used `npm.cmd` and `npx.cmd` for all installs, builds, and Vite dev server commands. |
| 2 | **Editor tab completely frozen on first launch** | Blocking synchronous loop / heavy initial render froze the browser tab. | Replaced with lightweight Vite dev setup, cached shared unit geometries in `buildModel.js`, and non-blocking event-driven re-renders. |
| 3 | **Dark mode UI looked poor** | Initial studio CSS used a dark IDE palette. | Rebuilt `src/editor/style.css` and `src/editor/viewport.js` in a bright white & cool-gray CAD/studio theme. |

---

## 2. Asset Fidelity & 3D Editor Issues

| # | Problem | Root Cause | Resolution |
| :--- | :--- | :--- | :--- |
| 4 | **Editor weapons & enemies looked overly simplistic and didn't resemble the real game** | Initial JSON files used placeholder primitive blocks instead of the game's actual procedural parts. | Extracted all 9 real weapons (`45–71` parts each: `dart`, `plate`, `block`, `bar`, `tube`) and all 7 real enemies (`35–193` parts each: `drone`, `vector`, `rusher`, `axiom`, `secant`, `tangent`, `torusBoss`) directly from `Simulant alpha.html`. |
| 5 | **No way to add, resize, delete, or round-bevel shapes on guns** | Missing shape creation bar, Delete keybinding, and rounded-box primitive. | Added floating `+ Shape` bar (`Box`, `Rounded`, `Plate`, `Dart`, `Bar`, `Tube`, `Sphere`, `Cylinder`, `Cone`, `Torus`, `Capsule`), `RoundedBoxGeometry` with corner radius slider, `Delete`/`Backspace` + Inspector `✕ Delete`, and `W`/`E`/`R`/`G` 3D gizmos. |
| 6 | **Could not copy/paste parts across guns or objects in Map editor** | No cross-asset clipboard for 3D parts or map objects. | Added `Copy` / `Cut` / `Paste` (`Ctrl+C`/`X`/`V`) for single & multi-selected parts across weapons/enemies/player and for map platforms/trees/formations/gates/checkpoints/encounters. |
| 7 | **Map trees, rocks, and formations had to be placed piece by piece** | No grouped prefab support in `maps.json`. | Grouped `trees` and `formations` (`rock`, `pillar`, `cover`) as single selectable/draggable/scalable prefabs in both Editor and `/__editor/play`. |
| 8 | **Could not select multiple items or set identical sizes across HUD/3D elements** | Single-selection only; HUD element size/bounds constraints lacked batch operations. | Added `Shift+Click` multi-selection and batch transforms for 3D parts and the 2D Wrist HUD Studio (with grid, snap-to-grid, drag-resize handles, 1:1 Expand modal, Match Size, and Align tools). |
| 9 | **Missing HUD controls (Ultimate bar, Ammo Counter black BG toggle, Scout Rifle rectangular translucent ADS scope)** | Original Wrist HUD editor omitted the `ultimate` bar; weapon `ammoCounter` had no `background` flag; ADS scope only supported the circular railgun overlay. | Added `ultimate` bar to `hud.layout`, added `Black Background` toggle on `ammoCounter` (synced in `pw()`), and added configurable rectangular/circular translucent ADS Scope overlay (`shape`, `width`, `height`, `bgOpacity`, `zoom`) synced in `oe()`. |

---

## 3. Editor ↔ Game Synchronization Issues (`/__editor/play`)

| # | Problem | Root Cause | Resolution |
| :--- | :--- | :--- | :--- |
| 10 | **Custom weapon (`TILIDA` Scout Rifle) didn't appear in the game Loadout menu** | `uy = Object.keys(ly)` was evaluated before our weapon patch registered new IDs into `ly`. | Patched `ly` via an IIFE *before* `uy = Object.keys(ly)` and patched default loadout `py` so newly created weapons appear in the Loadout menu and can be pre-equipped. |
| 11 | **`Uncaught ReferenceError: my is not defined` in `/__editor/play`** | Inserting a semicolon inside a comma-separated strict-module `var` declaration list broke variable scoping. | Converted all injected patches inside `var` lists to comma-separated IIFE expressions (`__studioReg = (function(){...})()`). |
| 12 | **Player hand edits (deleting green trim lines) did not sync to the game** | `iw()` in `Simulant alpha.html` was not patched from `player.json`. | Patched `iw()` to rebuild left/right hand & arm parts from `player.json`. |
| 13 | **Giant pale-mint cube occluded first-person view after patching `iw()`** | `Simulant alpha.html` resets `scale(1,1,1)` and `position(0,0,0)` on every direct child of `this.left` (except `arm`) every frame. | Wrapped all custom hand meshes inside a single `handGroup` (`hg = new mi()`) and placed forearm/wrist tubes inside `o` (`arm`). |
| 14 | **Map & map assets out of sync with the game** | `maps.json` was initially a small placeholder instead of `E2` ("The Spire"), and `vite.config.js` did not inject `maps.json`. | Extracted the real `E2` Spire (`489` blocks, `16` gates, `10` checkpoints, `25` trees) into `maps.json` and patched `E2` live in `/__editor/play`. |
| 15 | **Audio mismatch between `Test Fire` and the Multi-Track Mixer; saving jumped out of the Audio tab; edited audio didn't play in-game** | 1) `Test Fire` played legacy `weapon.sfx` instead of the linked multi-layer `audio.json` sound. 2) Writing `src/data/*.json` triggered Vite HMR full-page reload, resetting active tab to `weapons`. 3) `n9.play()` in `Simulant alpha.html` was not hooked to `audio.json`. | 1) Made `audio.json` the single source of truth for `Test Fire` and Mixer. 2) Added `server.watch.ignored: ['**/src/data/*.json']` in `vite.config.js` + `sessionStorage` tab/asset persistence. 3) Hooked `n9.play()` in `/__editor/play` to synthesize multi-layer `audio.json` sounds live in-game. |
| 16 | **Reload animations broken for all guns in-game** | `pw()` mesh patch added every weapon part into `a.body`, leaving `a.mag`, `a.slide`, `a.lid`, and spare magazine clone `s` empty. | Routed each part into `a[pt.group || 'body']` offset by `-grp.position`, and cloned `a.mag.children` into `s`. |
| 17 | **Animation cards showed `Not created yet` even for existing clips** | `animations.json` used `"ownerTab": "weapons"` while `inspector.js` matched `"ownerType": "weapon"`. | Standardized `animations.json` to `"ownerType": "weapon" | "enemy" | "player"` and added inline `▶` 3D preview buttons on object views. |
| 18 | **Editor enemy animations (spawn teleport, death fall-apart, spider dash) didn't match the real game** | Initial animation presets and VFX were generic placeholders (green cylinder, over-the-top wireframe explosion + shrinking parts, neon dash boxes) instead of `Simulant alpha.html`'s actual code. | Extracted and implemented `Simulant alpha.html`'s real `Eb` 56-strip GLSL teleportation curtain shader, real `d3`/`w4` chunked debris physics (`gravity: 19`, `bounce: 0.28`, grounded rest), and grounded spider leap. |
| 19 | **Edited enemy 3D models didn't update in-game** | `vite.config.js` injected weapons, player, map, and audio, but never injected `enemies.json`. | Added `window.__STUDIO_ENEMIES__` injection and enemy sync in `vite.config.js`. |
| 20 | **First enemy sync attempt broke enemy models & hitboxes in-game** | Replacing `fx[e.kind]` in `px.constructor` with unboned parts attached to `this.root` detached visuals from animated bones (`r.rig.matrix(bone)`), freezing visual meshes while bone-attached hitboxes kept moving. | Removed the destructive `px.constructor` mesh replacement and switched to patching `S4[kind]` directly while preserving every part's native `bone`, `swing`, `spin`, `molt`, `zone`, `aim`, and `warn`. |
| 21 | **Spider & Lurker legs disappeared in-game** | `enemies.json` names mirrored limbs `hipF (R)` / `hipF (L)`, `femurF (R)` / `femurF (L)`, etc., while the `S4` filter only checked `p.id + '_L'` and `p.id`, accidentally filtering out all `(R)`/`(L)` legs and limbs. | Updated the `S4` matcher to check `p.id + (p.side > 0 ? ' (R)' : p.side < 0 ? ' (L)' : '')`. |
| 22 | **Enemy death debris reverted to the old 3D model** | `t3`/`d3`/`o8` death debris read from `S4[kind]`, whereas our earlier patch only filtered `S4` at `fx` and added custom shapes inside `px` (alive only) without updating `pos`/`rot`/`scale`/`toLocal`/`bounds` in `S4`. | Unified all enemy edits (deletions, `pos`/`rot`/`scale` transforms, `toLocal`/`bounds` recomputation, and newly added custom shapes) into a single `__studioS4` pass immediately after `S4=` (before `fx`, `t3`/`d3`, `o8`, and hitboxes). |

---

## 4. Enemy Test Arena Issues

| # | Problem | Root Cause | Resolution |
| :--- | :--- | :--- | :--- |
| 23 | **`TypeError: Cannot read properties of undefined (reading 'boss')` on Test Arena load** | Clearing `E2.areas = []` broke `t4 = E2.areas.find(e => e.id === 'shieldHall').boss` and `n4 = E2.areas.find(e => e.id === 'crown').boss`. | Kept `E2` intact and built the Test Arena as a clean sky-arena at `(500, 40, 500)` appended to `E2.blocks`. |
| 24 | **`TypeError: Cannot read properties of undefined (reading 'index')` & `(reading 'x')` on Test Arena load** | Emptying `E2.trees = []` and `E2.gates = []` caused Three.js `mergeGeometries([])` and Spire startup references to fail. | Preserved all original Spire arrays (`areas`, `trees`, `gates`, `shapes`, `machines`, `exits`) untouched while offsetting the Test Arena to `(500, 40, 500)`. |
| 25 | **Player respawned out of the sky-arena back to The Spire grass after ~1.5s** | `this.stranded` in `hb` checks whether the player is standing on a platform registered in `E2.platforms`; after `1.5s` it calls `this.backToDeck()`. | Prepended `{ id: 'test_arena', x0: 463, x1: 537, z0: 463, z1: 537, top: 40 }` to `E2.platforms` so `this.deck` is the Test Arena itself. |
| 26 | **Test Arena HUD overlapped Loadout / Deploy buttons** | The floating spawner HUD stayed visible on the Menu and Loadout screens. | Auto-hid `#studio-arena-hud` whenever the in-game `#hud` element is hidden (Menu/Loadout active). |
