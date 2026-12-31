# Simulant Studio — Web-Based Game Asset Editor

## 1. Project Overview
**Simulant Studio** is a lightweight, browser-based 3D visual editor designed specifically for **Simulant alpha** (a Three.js single-file web FPS). Its goal is to eliminate the slow trial-and-error loop of tweaking 3D coordinates, weapon silhouettes, enemy hitboxes, level layouts, and procedural sound effects purely through text prompts.

The editor supports two primary workflows:
1. **Edit Existing Assets:** Load, inspect, and visually modify any existing weapon, enemy, sound effect, or map from the game.
2. **Create New Assets:** Build brand-new weapons, enemy types, and maps from scratch and export clean, structured data that integrates directly into the game and can be handed to **Claude Code** for wiring up custom behaviors.

---

## 2. Core Architecture: Data-Driven Design
To ensure the editor and the game stay 100% in sync without duplicating rendering logic, all game assets are decoupled from engine code into plain JSON blueprints.

### Directory Structure
```text
src/
├── data/
│   ├── weapons.json        # All weapon meshes, stats, muzzle offsets, and SFX presets
│   ├── enemies.json        # All enemy meshes, hitboxes, stats, and AI archetypes
│   └── maps.json           # Spire platforms, shields, checkpoints, and spawn points
├── engine/
│   ├── buildModel.js       # Shared procedural mesh builder (parts[] -> THREE.Group)
│   └── playSynth.js        # Shared Web Audio API procedural SFX synthesizer
├── game/                   # Core FPS gameplay loop (consumes src/data/*.json)
└── editor/                 # Dev-only visual editor (excluded from production bundle)
    └── editor.html
```

### Shared Rendering Principle
* Both the game and **Simulant Studio** import the exact same `buildModel(parts)` and `playSynth(sfxConfig)` functions.
* What you see and hear in the editor is guaranteed to match what appears in-game.
* The production Vite build continues to bundle the game into a single standalone `.html` file, completely excluding `editor.html`.

---

## 3. Asset Data Schemas

### Weapons (`weapons.json`)
Each weapon entry contains:
* `id`, `name`, `slot` (`1`, `2`, or `3`)
* `stats`: `damage`, `fireRate`, `magazineSize`, `reloadTime`, `recoil`, `spread`, `projectileType`
* `muzzleOffset`: `[x, y, z]` local coordinates for muzzle flash and bullet origin
* `sfx`: Web Audio synth parameters (`wave`, `freqStart`, `freqEnd`, `duration`, `noiseMix`, `filterCutoff`)
* `parts`: Array of 3D primitives (`type`, `pos`, `rot`, `scale`, `color`, `emissive`, `metalness`, `roughness`)

### Enemies (`enemies.json`)
Each enemy entry contains:
* `id`, `name`, `archetype` (`drone`, `turret`, `rusher`, `midBoss`, `arenaBoss`)
* `stats`: `hp`, `moveSpeed`, `attackRate`, `damage`, `scoreValue`
* `hitbox`: Bounding box/cylinder dimensions + optional `critZone` (weakpoint sphere offset & radius)
* `parts`: Array of 3D primitives defining the robot's visual silhouette and articulated pivots

### Maps (`maps.json`)
Each map entry contains:
* `id`, `name`, `theme`
* `spawn`: Player start position and rotation
* `platforms`: Array of platform objects (`type`: static, floating, moving, glass; `pos`, `rot`, `scale`)
* `gates`: Energy shields linked to encounter/boss triggers
* `checkpoints`: Trigger volumes and respawn coordinates
* `encounters`: Enemy spawn points linked to `enemies.json` IDs

---

## 4. Editor Modules & Features

### Global Viewport & Controls
* **3D Engine:** Three.js with `OrbitControls` (camera) and `TransformControls` (object manipulation).
* **Gizmo Hotkeys:** `W` (Move), `E` (Rotate), `R` (Scale), `Ctrl` / Toggle for grid & angle snapping.
* **Hierarchy Panel:** Tree view of all primitives/objects in the active asset with Add, Duplicate, Delete, and Visibility toggles.
* **Inspector Panel:** Numeric inputs for precise transforms, color/emissive pickers, and game-stat sliders.
* **Undo / Redo:** Command history stack (`Ctrl+Z` / `Ctrl+Y`).

### Tab 1: Weapon Forge
* **First-Person Camera Toggle:** Switch between free-orbit editing and an FPS viewmodel preview to check how the gun sits on screen.
* **Muzzle Marker:** Draggable glowing sphere to visually position `muzzleOffset`.
* **Live SFX Synth Pad:** Sliders for pitch sweep, waveform, noise burst, and decay with a **Test Fire** button that plays the sound and triggers a recoil/flash preview.

### Tab 2: Enemy Forge
* **Kitbashing Workspace:** Assemble robot bodies, limbs, and glowing cores from primitives.
* **Hitbox & Weakpoint Overlay:** Toggleable wireframe/translucent volumes to align collision hitboxes and critical-hit zones accurately with the visual mesh.
* **Behavior & Stat Tuning:** Dropdown for AI archetype and sliders for HP, speed, and damage.

### Tab 3: Map / Spire Editor
* **Fly-Cam Navigation:** Right-click + WASD to fly around the spire freely.
* **Object Placement:** Click-to-spawn platforms, floating jump pads, energy shields, checkpoints, and enemy spawners.
* **Quick-Playtest Handoff:** Launch the game directly at the current camera/checkpoint position to test jump distances and sightlines.

---

## 5. Claude Code & Vite Integration

To make iterating between visual editing and AI-assisted coding seamless, the editor provides two export paths:

1. **Direct-to-Disk Save (Local Dev):**
   * A lightweight Vite dev-server middleware endpoint (`POST /__editor/save`) writes edited JSON directly back to `src/data/weapons.json`, `enemies.json`, or `maps.json`.
   * Vite Hot Module Replacement (HMR) updates the running game immediately, and **Claude Code** can read the updated files directly from disk.
2. **"Copy for Claude Code" Button:**
   * Copies the selected asset's JSON wrapped in a concise instruction prompt (e.g., specifying the target file and asset ID), ready to paste into Claude Code when asking it to add custom weapon mechanics, boss phases, or special behaviors.

---

## 6. Recommended Implementation Phases

1. **Phase 1 — Data-Driven Refactor:** Extract existing guns, enemies, and spire map data into `src/data/*.json` and route rendering through `buildModel.js` and `playSynth.js` without changing existing gameplay.
2. **Phase 2 — Core Editor Shell & Weapon Forge:** Build `editor.html` with the Three.js viewport, `TransformControls`, hierarchy/inspector panels, Weapon Forge, and live SFX synth tester.
3. **Phase 3 — Enemy Forge & Map Editor:** Add the Enemy Forge (with hitbox overlays) and the Map Editor (with platform/spawner placement).
4. **Phase 4 — Vite Save Middleware:** Wire up `POST /__editor/save` and the "Copy for Claude Code" button to close the loop.