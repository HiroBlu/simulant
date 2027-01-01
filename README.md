# SIMULANT // ERGO

A single-player first-person shooter in the browser, with five missions. Play it at https://hiroblu.github.io/simulant-ergo/.

This is a personal project, made for fun and used for demonstration purposes. It is not for profit. The whole game is vibe coded: see [How it was made](#how-it-was-made).

1. **Spire** — Go down into the under areas, climb the Spire, defeat the mid boss to drop the energy shields, and kill the server guardian in the glass crown.
2. **Dunes** — Cross a vast open expanse of rolling sand dunes and fallen ancient ruins to the circular solar power plant, capture the central laser defense tower, and destroy 90% of the heliostat mirrors.
3. **Falls** — Follow a canyon river over moving slabs to the nuclear plant courtyard, breach the heavy-water reactor chamber, and disable the cooling system to melt down the core.
4. **Canopy** — Climb a long overgrown jungle trail up a mountain and blow up the summit satellite dish antenna.
5. **Arctic** — Cross a snowstorm to a triangle-shaped cave, go through the ice into a buried datacenter, destroy its servers, the glass plates with its backups and the small robots that make new ones, and beat the Overseer in the gold room. Six covers with copper coils rise from its floor in turns and power the Overseer's shield until you break the glass and coil of each. The covers themselves stay and keep moving.

Missions unlock in story order in the menu (Settings → Game can unlock all missions, reset the progress, or delete everything that is saved with a full reset, so that the game starts as new), and finishing a mission prompts you to continue to the next one.

## Play

Run `npm run build` and open `dist/index.html` in a desktop browser. It is one self-contained file and works offline.

| Input | Action |
| :--- | :--- |
| Mouse | Look, left button fires, right button aims |
| W A S D or arrows | Move |
| Space | Jump, and once more in the air. Hold it to float |
| Left Shift | Sprint |
| X or Mouse 5 | Dash, two stored |
| Z or Mouse 4 | Slide |
| Q | Energy grenade |
| Middle mouse or E | Energy blast (melee) |
| F | Ultimate: protective dome |
| R | Reload |
| V | Hold to plant the bomb, on the Dunes and the Falls |
| 1, 2, 3, C or wheel | Primary, secondary, heavy, last or next weapon |
| Menu, Settings | Change any key or mouse button |
| Esc | Pause |
| \` (backquote) | Show position and frame rate |

A new player sees a short intro after the title and goes straight into the first map. **Intro** in the menu shows it again, and `/test/?intro`, which the dev menu leads to, starts the test version with it as a new player.

## Work on it

Needs Node 22.18 or newer.

```
npm install
npm run editor   # the editor, and the game with every change you save
npm run dev      # the same, without opening a page
npm run update-game   # runs the tests, then moves everything into the base game
npm test         # plays recorded runs, and checks movement, fights and every asset file
npm run sound -- tilida joyeuse   # what a sound is like, in words and as a picture, against another
npm run content  # checks the asset files and names what is wrong
npm run build    # writes dist/index.html, the whole game in one file
```

### Two versions

**http://localhost:5199/dev/ is the page to bookmark.** This dev menu leads to the public version, the base game, the test version and the editor, and says how current each is.

One source makes both. They share settings, but each keeps its own progress and scores.

| | Base game | Test version |
| :--- | :--- | :--- |
| Where | http://localhost:5199/ | http://localhost:5199/test/, and **Play** in the editor |
| Has | The missions | The missions, all open, the test maps, and **Explore without enemies** |
| Changes | Only with `npm run update-game` | At once, with every saved change |

A new feature always goes this way:

1. Build it in the editor and the source, and try it in the test version.
2. Once it works, run `npm run update-game`. If a test fails, the base game stays as it was. It moves everything that is in the source at that time, except maps that are marked as a test map. To move a new map, switch **Test map** off first.
3. Publish a version from there.

The base game is the file `game/index.html`, which is not in git. Without it, `/` runs the missions from the source.

### Assets

Everything you can see, hear or tune is one file in `content/`: `weapons/joyeuse.json`, `enemies/rusher.json`, `factions/robots.json`, `objects/tree.json`, `maps/spire.json`, `sounds/weapons.json`, `player.json`, `abilities.json`. The game and the editor read the same files, and there are no other copies. Older versions are in git, so files don't need version numbers in their names.

- **Checks:** a missing sound, an unknown bone or a number in the wrong unit stops the save, the tests and the build, and the message names the file and the part.
- **Units:** seconds, metres and the game's own numbers, such as `interval` for the seconds between shots. Weapons and the arm use radians with forward at -z, and the editor shows them in degrees. Enemies use degrees and face +z.
- **Skip parts of a mission:** in the test version, **Alt+M** shows a hidden menu while you play. **Alt+1** to **Alt+9** jump to an area, with everything before it done, and **Alt+0** to the start. **Alt+K** kills everyone in the area, with the waves still to come, and finishes what there is to do there. The keys also work while the menu is hidden.
- **Fly:** in the test version, **Alt+G** lets you fly, also through walls and out of the map, on every map. You go where you look. Jump is up, slide is down and sprint is faster. Meanwhile nothing hurts you, robots stand still, and the mission waits. **Alt+G** again lets you down there, or on the nearest floor if there is none.
- **Test maps:** a map with `"test": true` is only in the test version. Pick one in its menu, or open it with `/test/?map=arena`. `?map=yard` has every object, with a column for each map, a row for each class and bigger ones toward the back, and a field of each surface to walk on. Put new objects there too. `"plate": true` on a placed object stands its name in front of it, and `signs` in a map are boards with words. Add `&weapon=tilida` to hold a weapon, `&enemy=brute` to meet an enemy, `&faction=overseers` to put it in the colors of a faction, or `&object=slidingDoor` to stand in front of an object. The panel calls enemies, freezes them, slows time and shows your damage. `?tools` has it on any other map. `?map=parkour` is a course to try movement on. Its `course` sets the height below which a fall puts you back at the last checkpoint.
- **Objects:** maps are built from the files in `objects/`: tiles, walls, doors, plants, machines, cover and decoration. An object has parts, solid boxes, joints that spin or sway, beds of grass, and keyframes. A map only says where each one stands: `{ "object": "tree", "x": 4, "y": 0, "z": -9, "rot": [0, 30, 0], "scale": [1, 1, 1], "speed": 1 }`, with `rot` in degrees, and `scale` and `speed` only where they differ from 1. A change to an object shows everywhere it stands. A door also needs an `id`, which fights use to shut and open it, and only stands at quarter turns. A solid box with a `group` moves with that joint and carries the player, such as in `ferrySlab.json`. `ahead` sets how many seconds ahead of the others such an object is. A solid box with `"run": true` is a wall the player can run along, such as in `runWall.json`. It stands still and only at quarter turns. The `wall…` numbers under `movement` in `content/player.json` set how a wall run feels (all GUESS).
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

The title screen shows the version, which comes from the tag. Until the tag is there, the base game says that it is newer than the last one, so run `npm run update-game` once more right after the tag.

`.github/workflows/publish.yml` then runs the tests, puts the build on GitHub Pages and keeps the file as a release. The game is then at https://hiroblu.github.io/simulant-ergo/.

## How it was made

SIMULANT // ERGO is vibe coded: Blu described, tested and decided, and AI wrote the code.

- **Claude Opus 5.6** in Claude Code desktop, with the Projects feature (in beta) and a Claude Pro subscription.
- **Google's Gemini model "Neon"** with High reasoning, in Antigravity. When the token limit was reached, it was used for most of the editor and some of the maps.
- **Everything was finalized with Opus 5.6.**

The 3D models, maps, textures, icons and music are code and data in this repository, made in this way. What comes from others is under [Credits and licenses](#credits-and-licenses).

### Timeline

Times are Central European Time.

| When | What |
| :--- | :--- |
| 30 December 2026, 16:00 | The first file: a plan for a browser FPS |
| 30 December 2026, 16:26 | The first files of the game's code |
| 30 December 2026, 17:58 | The first mission, Spire, can be played from the landing to the final boss |
| 31 December 2026, 04:39 | The first editor works, with a development log |
| 31 December 2026, 12:42 | Game, editor and assets come together in this repository |
| 31 December 2026, 12:51 | **v0.1.0**, the first public version |
| 31 December 2026, 14:33 | **v0.1.1**, with new default keys |
| 31 December 2026, 16:29 | The editor is rebuilt on the game's own code |
| 31 December 2026, 17:48 | Falls, the second mission, and eight guns with real bullets |
| 1 January 2027 | Dunes, Canopy and Arctic, the title screen, wall running and the test maps |
| 1 January 2027, 19:29 | **v0.2.0**, with five missions |
| 1 January 2027, 21:32 | **v0.3.0**, with an intro, music in the menu, new default keys and a cleaner reactor room |
| 1 January 2027, 21:48 | **v0.3.1**, with a new name: SIMULANT // ERGO. Until then it was called Simulant |
| 1 January 2027, 22:11 | **v0.3.2**, with a full reset that starts the game as new |
| 1 January 2027, 22:25 | **v0.3.3**, with small fixes in Spire |
| 2 January 2027, 00:04 | **v0.3.4**, with gates and a quieter jungle in Canopy, more respawn points in Spire, and Stalkers that fight on without their rail gun |

## Credits and licenses

| What | By | License |
| :--- | :--- | :--- |
| [three.js](https://threejs.org), the 3D engine | three.js authors | MIT |
| [earcut](https://github.com/mapbox/earcut), a part of three.js | Mapbox | ISC |
| [Inter](https://github.com/rsms/inter), the font | The Inter Project Authors | SIL Open Font License 1.1 |
| [Hash without Sine](https://www.shadertoy.com/view/4djSRW), one function in the sky | David Hoskins | MIT |
| Recordings in the reload and metal sounds, from OpenGameArt | SpringySpringo, zer0_sol, BMacZero, qubodup, bart and rubberduck | CC0 1.0 |

The full texts are at the end of every built `index.html`. Here they are in `licenses/` and `src/fonts/`, and the one of three.js comes with its package. `src/sound/samples/SOURCES.md` lists each recording with its source. The repository also holds the font Chakra Petch (SIL Open Font License 1.1), which the game no longer uses.

## Files

| File | What it holds |
| :--- | :--- |
| `content/` | Every asset, and the player's movement, arm and display |
| `src/config.ts` | Health, pauses in a fight and other rules |
| `tools/` | Reads, checks and writes `content/`, connects it to the dev server and the build, and puts the licenses into the build |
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
| `src/dev.ts`, `src/skip.ts`, `src/fly.ts` | What only the test version has: test maps, exploring without enemies, choosing a weapon, calling enemies, skipping parts and flying |
| `src/models.ts` | Turns the enemy file into the enemies, and scales the mid boss |
| `src/slab.ts`, `src/slabhit.mjs` | Builds the block shape most enemy parts use, and tests shots against it |
| `src/armor.ts` | The armor plates of the robots, in shapes taken from their head and from your gun. A part with `"shape": "plate"` names one |
| `src/lens.ts` | The dark blue sapphire over cameras and sensors |
| `src/edges.ts` | The black lines along the edges of armor and guns, and whether the player wants them |
| `src/shotView.ts` | Draws what enemies fire |
| `src/tentacles.mjs` | The tentacles of the robots |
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
- **Text (decided):** all text is white and in one simple font, Inter (`src/fonts`, SIL Open Font License), on the screen and in the menus. Numbers on the holograms use the same font in light purple. No colored text and no outlines. The menu only has the map tiles (a picture from `src/previews`, or `src/previews/test` for a test map, the name and whether it is completed), Play, Start over and Settings; everything else is in the settings, by topic. A goal is one short line.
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
- **Overseer** (`titan`, boss of the Arctic): black and gray with blue eyes, blue tentacles and a halo, and about one and a half times as tall as the Sentry. It floats without modules and teleports every 8 to 12 s, sooner late in the fight and right after a stun. The raised energy ports in its room refill its shield (`hex.feed`). Once all ports are broken, its halo goes dark and its shield never comes back.

A faction (`content/factions/`) is a set of colors. A map with a `faction` puts all its robots in those colors, as the Arctic does with the Overseers. They do the same as everywhere else. Calls Soldiers, drones and a Lurker at 66% health and Knights and Spiders at 33%.

Every robot wears pale plates over a black skeleton. A plate dampens shots until it falls off, and the bare skeleton takes more (`src/plating.ts` has the numbers). A robot that loses an arm only loses the weapon on it. With no gun left, it walks up and strikes. Only a robot without its head rushes at you. One that loses a leg crawls, and keeps shooting if it has a gun. A drone falls without a rotor and only circles without its gun. The Giant Knight loses arms and legs like the others, and the Sentry only loses plates. Spiders and Lurkers come in on a climbable wall of the area and go back to one whenever they can. The Spider stays cloaked until it is in the air, jumps at you from there, and attacks from the ground when no wall gives it a chance. Badly damaged robots smoke a little (`src/smokeView.ts`). A dead robot collapses in one piece, and a drone breaks apart where it lands (`src/wreck.ts`).

Shooting off a head makes Soldier, Knight and Stalker rush you.

## Rules on the way up

A fight shuts its doors until it is won. When you die, an energy orb is left where you stood and the view pulls out to third person. The orb flies to the start of the area with the view behind it, and you come back there with full health and ammo. Falling 10 m puts you back on the last platform for 20% health and never kills. `tests/spire.test.ts` plays the whole route.

## Planting a bomb

An area with a `bomb` in its map file has no fight until you plant it. The fight starts with the fuse, its waves come by the clock, and the explosion ends it: the gates the area opens fall apart, all robots with them. If you die, the bomb is gone and you plant it again. The explosion costs health when you are too close, but never kills. On the Falls (all GUESS): 2.5 seconds to plant, a fuse of 90 seconds, 6 waves 14 seconds apart, and half your health within 15 m. With `from`, all enemies of an area appear in those places, and the doors in `lets` open when its fight starts. In `climbDrones`, `walls` puts one lurker on each of those walls. `tests/falls.test.ts` plays the whole route.

## Not in the alpha yet

Alt-fires, noise and stealth.
