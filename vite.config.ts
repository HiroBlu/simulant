import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { content } from "./tools/plugin.ts";

// The build is one self-contained index.html that also runs when opened from disk.
// The dev server also has the editor, at /simulant_editor/. It is never part of a build.
export default defineConfig({ base: "./", plugins: [content(), viteSingleFile()], resolve: { dedupe: ["three"] }, server: { open: false, port: 5199 } });
