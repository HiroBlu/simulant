import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { content } from "./tools/plugin.ts";

// The build is one self-contained index.html that also runs when opened from disk.
// The dev server also has the dev menu, at /dev/, the editor, at /editor/, and the test version, at /test/. They are never part of a build.
export default defineConfig({ base: "./", plugins: [content(), viteSingleFile()], resolve: { dedupe: ["three"] }, build: { modulePreload: { polyfill: false } }, server: { open: false, port: 5199, watch: { ignored: ["**/game/**"] } } });
