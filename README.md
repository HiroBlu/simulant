# Simulant: first alpha

A single-player first-person shooter. Land on an alien planet, go down into its under areas, climb the Spire, win three fights, beat the mid boss to drop the energy shields, and destroy the Sentry in the glass crown. No imported 3D assets or audio files.

There is a second map, the Falls: follow a river into a canyon, cross it on slabs that move, plant a bomb at the reactor in the cave at its end, and hold out until it explodes. You choose the map in the menu.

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
| V | Hold to plant the bomb, on the Falls |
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
npm run sound -- tilida joyeuse   # what a sound is like, in words and as a picture, against another
npm run content  # checks the asset files and names what is wrong
npm run build    # writes dist/index.html, the whole game in one file
```

### Assets

Everything you can see, hear or tune is one file in `content/`: `weapons/joyeuse.json`, `enemies/rusher.json`, `factions/robots.json`, `objects/tree.json`, `maps/spire.json`, `sounds/weapons.json`, `player.json`, `abilities.json`. The game and the editor read the same files, and there are no other copies. Older versions are in git, so files don't need version numbers in their names.

- **Checks:** a missing sound, an unknown bone or a number in the wrong unit stops the save, the tests and the build, and the message names the file and the part.
- **Units:** seconds, metres and the game's own numbers, such as `interval` for the seconds between shots. Weapons and the arm use radians with forward at -z, and the editor shows them in degrees. Enemies use degrees and face +z.
- **Test maps:** a map with `"test": true` is never published. Open one with `?map=arena` on the dev server. `?map=yard` is built only from objects. Add `&weapon=tilida` to hold a weapon, `&enemy=brute` to meet an enemy or `&object=slidingDoor` to stand in front of an object. The panel calls enemies, freezes them, slows time and shows your damage. `?tools` has it on any other map.
- **Objects:** maps are built from the files in `objects/`: tiles, walls, doors, plants, machines, cover and decoration. An object has parts, solid boxes, joints that spin or sway, beds of grass, and keyframes. A map only says where each one stands: `{ "object": "tree", "x": 4, "y": 0, "z": -9, "rot": [0, 30, 0], "scale": [1, 1, 1], "speed": 1 }`, with `rot` in degrees, and `scale` and `speed` only where they differ from 1. A change to an object shows everywhere it stands. A door also needs an `id`, which fights use to shut and open it, and only stands at quarter turns. A solid box with a `group` moves with that joint and carries the player, such as in `ferrySlab.json`, `liftSlab.json` and `wheelSlab.json`. `ahead` sets how many seconds ahead of the others such an object is.
- **Variants:** an object with `basedOn` holds only what differs from its original, and follows it in everything else.
- **Drafts:** sounds in `sounds/drafts.json` can be played and changed like all others, but nothing in the game uses them yet.

### The editor

`npm run editor` opens it. It is never part of the published game. It has no model, sound or animation code of its own: an edited file goes into the game's own modules, and those draw and play it. **Save** (Ctrl+S) writes the files, and an open game reloads with them. **Play** saves and opens the game with that weapon, enemy or map. Files that change on disk meanwhile appear in the editor by themselves.

| Key | Action |
| :--- | :--- |
| Click, Shift+click | Select in the picture or in the list, or several |
| W, E, R | Move, turn, size |
| Ctrl+C, V, D, Delete | Copy, paste (also into another file), duplicate, remove |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| F, Esc | Fill the picture with the selection, select nothing |
| Space | Play or pause the animation or the sound |

On a map, pick an object from the pictures under it and click to put it down. **Q** turns it (Shift+Q by less) and **Esc** stops. **Edit** opens the object that is selected, **Make a variant** gives that place an object of its own, and **Make an object** turns the selected blocks into one.

Drag a name sideways to change its number. In the timeline, choose a moment such as Reload, then **Animate…** to give a part keyframes. They are added to how the game already moves it. **Copy as text** in the sound lab puts everything it measures into words, to paste into a chat with Claude.

### Adding things

| New | How |
| :--- | :--- |
| Gun, enemy, faction, sound | **New** in the editor, which starts from a copy. No code |
| Object, map | **New** in the editor, empty or as a copy, or **Variant** for an object. No code |
| Class of guns | A `FireMode` in `src/fire/`, named in `FIRE_MODES` |
| Something an enemy can do | A `Behaviour` in `src/behaviours/`, named in `BEHAVIOURS` |
| Player ability | An `Ability` in `src/abilities/`, and its numbers, key, icon and sounds in `content/abilities.json` |
| Way to move | A `MoveState` in `src/moves/` |

New names also go into the lists at the top of `tools/check.ts`, and their numbers into `tools/fields.ts` for a name and a unit in the editor.

## Publish a version

```
git tag v0.1.0
git push origin v0.1.0
```

`.github/workflows/publish.yml` then runs the tests, puts the build on GitHub Pages and keeps the file as a release. The game is then at https://hiroblu.github.io/simulant/.

## Files

| File | What it holds |
| :--- | :--- |
| `content/` | Every asset, and the player's movement, arm and display |
| `src/config.ts` | Health, pauses in a fight and other rules |
| `tools/` | Reads, checks and writes `content/`, and connects it to the dev server and the build |
| `editor/` | The editor. `live.ts` puts edited files into the game's modules, `form.ts` shows any value of any file, and `tabs/` has a page for each kind |
| `src/moves/`, `src/fire/`, `src/abilities/`, `src/behaviours/` | One class for each way to move, way to fire, ability, and thing an enemy can do |
| `src/clips.ts` | Keyframes from the files, on top of the game's own movement |
| `src/bomb.ts`, `src/bombView.ts` | The bomb to plant, and how it and its explosion look |
| `src/water.ts` | Rivers, waterfalls and mist |
| `src/carriers.ts` | Slabs and lifts that move with the player on them |
| `src/map.ts` | What a map contains, and which gates each fight shuts and opens |
| `src/objects.ts`, `src/variants.ts` | What an object is, how it moves and what is solid about it, and how variants follow their original |
| `src/objectView.ts`, `src/mapLook.ts` | Drawing objects, and the surfaces of maps |
| `src/shapes.ts`, `src/tones.ts` | The shapes and colours of guns, arms and objects, for the game and the editor |
| `src/dev.ts` | Choosing a map and a weapon, and calling enemies, on the dev server only |
| `src/models.ts` | Turns the enemy file into the enemies, and scales the mid boss |
| `src/slab.ts`, `src/slabhit.mjs` | Builds the block shape most enemy parts use, and tests shots against it |
| `src/armor.ts` | The armor plates of the robots, in shapes taken from their head and from your gun. A part with `"shape": "plate"` names one |
| `src/lens.ts` | The dark blue sapphire over cameras and sensors |
| `src/edges.ts` | The black lines along the edges of armor and guns, and whether the player wants them |
| `src/shotView.ts` | Draws what enemies fire |
| `src/tentacles.mjs` | The tentacles, copied from `/mnt/project-files/enemies/` |
| `src/weapons.ts`, `src/arsenal.ts` | What a weapon is, and firing, reloading, aiming, grenades and rockets |
| `src/fire/bullets.ts`, `src/fire/spin.ts`, `src/bulletView.ts`, `src/casings.ts` | Bullets that take time to arrive and fall, barrels that spin up, tracers and empty cases |
| `src/loadout.ts`, `src/gunModels.ts` | The setup screen and the gun models |
| `src/sky.ts`, `src/foliage.ts` | The sky with its moons and mountains, and grass |
| `src/sound/` | The synthesizer, and what plays its sounds |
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
- **Two sets of guns:** energy guns are named after legendary swords, ballistic ones (`"set": "ballistic"`) after spears and bows. A loadout can mix them. TIZONA, the twin hand cannons, is gone (decided): a saved loadout with it gets the scout rifle TILIDA.
- **Guesses to tune:** health that returns after 5 s without damage, and all enemy and weapon numbers.

## The enemies

- **Soldier** (`trooper`): walks in and fires three-shot bursts.
- **Drone** (`drone`): circles overhead, stops to fire, and darts aside when a shot passes close. Its eyes are the weak spot.
- **Knight** (`brute`, four arms): slow exploding bolts from its lower arms, mortars from its upper arms every 6 s, and an arm swing up close.
- **Stalker** (`sniper`): after each shot it turns nearly invisible and walks to a new spot on the same level. Damage reveals it for 3 s. It hums within 10 m.
- **Giant Knight** (`giant`, mid boss): the Knight at one and a half times the size. Calls drones at 66% health and Soldiers at 33%.
- **Sentry** (`torus`, final boss): floats in the middle of the crown behind turning shield panels. Shoot through the gap or break the shield, which stuns it. At 66% it gains a second ring and beams that sweep the floor: jump over them or hide. At 33% its head can be shot off, which ends the shield.

Shooting off a head makes Soldier, Knight and Stalker rush you.

## Rules on the way up

A fight shuts its doors until it is won. When you die, an energy orb is left where you stood and the view pulls out to third person. The orb flies to the start of the area with the view behind it, and you come back there with full health and ammo. Falling 10 m puts you back on the last platform for 20% health and never kills. `tests/spire.test.ts` plays the whole route.

## Planting a bomb

An area with a `bomb` in its map file has no fight until you plant it. The fight starts with the fuse, its waves come by the clock, and the explosion ends it: the gates the area opens fall apart, all robots with them. If you die, the bomb is gone and you plant it again. The explosion costs health when you are too close, but never kills. On the Falls (all GUESS): 2.5 seconds to plant, a fuse of 90 seconds, 6 waves 14 seconds apart, and half your health within 15 m. With `from`, all enemies of an area appear in those places, and the doors in `lets` open when its fight starts. In `climbDrones`, `walls` puts one lurker on each of those walls. `tests/falls.test.ts` plays the whole route.

## Not in the alpha yet

Alt-fires, noise and stealth.
