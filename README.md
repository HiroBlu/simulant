# Simulant: first alpha

A single-player first-person shooter. Land on an alien planet, go down into its under areas, climb the Spire, win three fights, beat the mid boss to drop the energy shields, and destroy Torus in the glass crown. No imported 3D assets or audio files.

## Play

Run `npm run build` and open `dist/index.html` in a desktop browser. It is one self-contained file and works offline.

| Input | Action |
| :--- | :--- |
| Mouse | Look, left button fires, right button aims |
| W A S D or arrows | Move |
| Space | Jump, and once more in the air. Hold it to float |
| Caps Lock or Right Shift | Sprint |
| Mouse 5 or Left Shift | Dash, two stored |
| Mouse 4 or Left Ctrl | Slide |
| Q | Energy grenade |
| Middle mouse or E | Energy blast (melee) |
| X | Ultimate: protective dome |
| R | Reload |
| 1, 2, 3, C or wheel | Primary, secondary, heavy, last or next weapon |
| Menu, Settings | Change any key or mouse button |
| Esc | Pause |
| \` (backquote) | Show position and frame rate |

## Work on it

Needs Node 22.18 or newer.

```
npm install
npm run editor   # the editor, and the game with every change you save
npm run dev      # only the game
npm test         # plays recorded runs, and checks movement, fights and every asset file
npm run content  # checks the asset files and names what is wrong
npm run build    # writes dist/index.html, the whole game in one file
```

### Assets

Everything you can see or tune is one file in `content/`: `weapons/joyeuse.json`, `enemies/rusher.json`, `maps/spire.json`, `player.json` and so on. The game and the editor read the same files, and there are no other copies. Older versions are in git, so files don't need version numbers in their names.

- **Editor:** `npm run editor` opens Simulant Studio. **Save** writes to `content/`. **Play** saves and opens the real game with that weapon or on that map. The editor is never part of the published game.
- **Checks:** a missing sound, an unknown bone or a number in the wrong unit stops the save, the tests and the build, and the message names the file and the part.
- **Units:** as the game uses them, such as `interval` for the seconds between shots. The editor shows shots per second and saves the interval. Weapons and the arm use radians with forward at -z. Enemies use degrees and face +z.
- **Test maps:** a map with `"test": true` is never published. Open one with `?map=arena` on the dev server, and add `&weapon=tilida` for a weapon. On the arena, H lets enemies fight or stand still, J calls all seven, K clears them, and Alt+1 to 7 calls one.
- **Drafts:** sounds and animations made in the editor stay in `simulant_editor/src/data/`. The game can't play them yet.

## Publish a version

```
git tag v0.1.0
git push origin v0.1.0
```

`.github/workflows/publish.yml` then runs the tests, puts the build on GitHub Pages and keeps the file as a release. The game is then at https://hiroblu.github.io/simulant/.

## Files

| File | What it holds |
| :--- | :--- |
| `src/config.ts` | Speeds, jump, health, pauses in a fight |
| `content/` | Weapons, enemies, maps, and the player's arm and display |
| `tools/` | Reads, checks and writes `content/`, and connects it to the dev server and the build |
| `simulant_editor/` | The editor. `src/assets.ts` turns the asset files into what it shows, and back |
| `src/map.ts` | What a map contains, and which gates each fight shuts and opens |
| `src/shapes.ts`, `src/formations.ts`, `src/tones.ts` | The shapes and colours of guns, arms and rocks, for the game and the editor |
| `src/dev.ts` | Choosing a map and a weapon, and calling enemies, on the dev server only |
| `src/models.ts` | Turns the enemy file into the enemies, and scales the mid boss |
| `src/slab.ts`, `src/slabhit.mjs` | Builds the block shape most enemy parts use, and tests shots against it |
| `src/tentacles.mjs` | The tentacles, copied from `/mnt/project-files/enemies/` |
| `src/weapons.ts`, `src/arsenal.ts` | What a weapon is, and firing, reloading, aiming, grenades and rockets |
| `src/loadout.ts`, `src/gunModels.ts` | The setup screen and the gun models |
| `src/sky.ts`, `src/foliage.ts` | The sky with its moons and mountains, and trees and grass |
| `src/sound/` | The synthesizer and its sounds |
| `src/enemy.ts` | How enemies move, aim, fly, attack, cloak, teleport and rush |
| `src/drops.ts` | Ammo boxes that enemies drop: who drops which, how often, and how they are picked up |
| `src/game.ts` | The rules: damage, mortars, doors, fights, checkpoints, falling and winning |
| `src/nav.ts`, `src/ray.ts` | Pathfinding and line of sight |
| `src/body.ts`, `src/player.ts` | Movement (jumps, dash, slide) and collision |
| `src/scene.ts`, `src/combatView.ts`, `src/weaponView.ts` | Drawing the map, the fight and the gun |
| `src/palettes.ts` | Colour themes |
| `src/bindings.ts` | Default keys and the rules for changing them |
| `src/hologram.ts`, `src/armDisplay.ts`, `src/gunDisplay.ts` | The holograms: how they hover and glow, the one on the arm, and the ammo on each gun |
| `src/enemyHealth.ts`, `src/revive.ts` | The health lines above enemies, and the orb that revives you |
| `src/input.ts`, `src/audio.ts`, `src/main.ts` | Controls, sound, and the loop, menu and HUD |

## Choices

- **Colours (decided):** the 2D lab's brighter emerald, with dark outlines on green pipes and rails. Change `DEFAULT_PALETTE` or the values in `src/palettes.ts`.
- **HUD (decided):** built into the world, as in Dead Space 2. Holograms carry it: sharp light just above the surface of things, without frames, glow or tint. On the left forearm: one green health bar, a blue shield bar, and an icon each for dash, grenade and melee. On each gun: the magazine count over the hood, facing you, and the reserve exactly parallel to its side. Everything but health and shield is a light purple gradient. The screen keeps only the `[ + ]` crosshair, the boss bar, and one line for messages: the objective for the first seconds of a run, area names and what just happened.
- **Text (decided):** all text is white and in one simple font, Inter (`src/fonts`, SIL Open Font License), on the screen and in the menus. Numbers on the holograms use the same font in light purple. No colored text and no outlines. The menu only has Play, Start over and Settings; everything else is in the settings, by topic.
- **Ammo (decided):** JOYEUSE has 30 / 120 with R to reload.
- **Guesses to tune:** health that returns after 5 s without damage, and all enemy and weapon numbers.

## The five enemies

- **Vector** (trooper): walks in and fires three-shot bursts.
- **Locus** (drone): circles overhead, stops to fire, and darts aside when a shot passes close. Its eyes are the weak spot.
- **Axiom** (four-armed heavy): slow exploding bolts from its lower arms, mortars from its upper arms every 6 s, and an arm swing up close.
- **Tangent** (sniper): after each shot it turns nearly invisible and walks to a new spot on the same level. Damage reveals it for 3 s. It hums within 10 m.
- **Giant Axiom** (mid boss): Axiom at one and a half times the size. Calls drones at 66% health and Vectors at 33%.
- **Torus** (final boss): floats in the middle of the crown behind turning shield panels. Shoot through the gap or break the shield, which stuns it. At 66% it gains a second ring and beams that sweep the floor: jump over them or hide. At 33% its head can be shot off, which ends the shield.

Shooting off a head makes Vector, Axiom and Tangent rush you.

## Rules on the way up

A fight shuts its doors until it is won. When you die, an energy orb is left where you stood and the view pulls out to third person. The orb flies to the start of the area with the view behind it, and you come back there with full health and ammo. Falling 10 m puts you back on the last platform for 20% health and never kills. `tests/spire.test.ts` plays the whole route.

## Not in the alpha yet

Alt-fires, noise and stealth.
