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
import enemies_locus from "./enemies/locus.json" with { type: "json" };
import enemies_vector from "./enemies/vector.json" with { type: "json" };
import enemies_rusher from "./enemies/rusher.json" with { type: "json" };
import enemies_secant from "./enemies/secant.json" with { type: "json" };
import enemies_tangent from "./enemies/tangent.json" with { type: "json" };
import enemies_axiom from "./enemies/axiom.json" with { type: "json" };
import enemies_torusBoss from "./enemies/torusBoss.json" with { type: "json" };
import maps_spire from "./maps/spire.json" with { type: "json" };
import colors from "./enemies/colors.json" with { type: "json" };
import player from "./player.json" with { type: "json" };
import abilities from "./abilities.json" with { type: "json" };

export const WEAPON_FILES = { joyeuse: weapons_joyeuse, tizona: weapons_tizona, colada: weapons_colada, curtana: weapons_curtana, tilida: weapons_tilida, durendal: weapons_durendal, hauteclere: weapons_hauteclere, almace: weapons_almace, balmung: weapons_balmung, hrunting: weapons_hrunting };
export const ENEMY_FILES = { locus: enemies_locus, vector: enemies_vector, rusher: enemies_rusher, secant: enemies_secant, tangent: enemies_tangent, axiom: enemies_axiom, torusBoss: enemies_torusBoss };
export const MAP_FILES = { spire: maps_spire };
export { colors as ENEMY_COLORS, player as PLAYER_FILE, abilities as ABILITY_FILE };
