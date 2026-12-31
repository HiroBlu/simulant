import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The build is one self-contained index.html that also runs when opened from disk.
export default defineConfig({ base: "./", plugins: [viteSingleFile()] });
