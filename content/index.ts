// Written by tools/content.ts from the files in this folder. Run `npm run content` after adding or removing one by hand.

import weapons_joyeuse from "./weapons/joyeuse.json" with { type: "json" };
import weapons_tizona from "./weapons/tizona.json" with { type: "json" };
import weapons_colada from "./weapons/colada.json" with { type: "json" };
import weapons_curtana from "./weapons/curtana.json" with { type: "json" };
import weapons_tilida from "./weapons/tilida.json" with { type: "json" };
import weapons_durendal from "./weapons/durendal.json" with { type: "json" };
import weapons_hauteclere from "./weapons/hauteclere.json" with { type: "json" };
import weapons_almace from "./weapons/almace.json" with { type: "json" };
import weapons_balmung from "./weapons/balmung.json" with { type: "json" };
import weapons_hrunting from "./weapons/hrunting.json" with { type: "json" };
import enemies_drone from "./enemies/drone.json" with { type: "json" };
import enemies_trooper from "./enemies/trooper.json" with { type: "json" };
import enemies_rusher from "./enemies/rusher.json" with { type: "json" };
import enemies_lurker from "./enemies/lurker.json" with { type: "json" };
import enemies_brute from "./enemies/brute.json" with { type: "json" };
import enemies_sniper from "./enemies/sniper.json" with { type: "json" };
import enemies_giant from "./enemies/giant.json" with { type: "json" };
import enemies_torus from "./enemies/torus.json" with { type: "json" };
import factions_robots from "./factions/robots.json" with { type: "json" };
import maps_spire from "./maps/spire.json" with { type: "json" };
import player from "./player.json" with { type: "json" };
import abilities from "./abilities.json" with { type: "json" };

export const WEAPON_FILES = { joyeuse: weapons_joyeuse, tizona: weapons_tizona, colada: weapons_colada, curtana: weapons_curtana, tilida: weapons_tilida, durendal: weapons_durendal, hauteclere: weapons_hauteclere, almace: weapons_almace, balmung: weapons_balmung, hrunting: weapons_hrunting };
export const ENEMY_FILES = { drone: enemies_drone, trooper: enemies_trooper, rusher: enemies_rusher, lurker: enemies_lurker, brute: enemies_brute, sniper: enemies_sniper, giant: enemies_giant, torus: enemies_torus };
export const FACTION_FILES = { robots: factions_robots };
export const MAP_FILES = { spire: maps_spire };
export { player as PLAYER_FILE, abilities as ABILITY_FILE };
