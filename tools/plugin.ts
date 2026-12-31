import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, relative } from "node:path";
import type { Plugin } from "vite";
import { CONTENT, indexFor, parseAll, problemsIn, readTexts, save, type Changes } from "./content.ts";

// Connects content/ to Vite. A wrong asset file stops the build, and shows up on the page of the dev server with what is wrong.
// The dev server also gives the editor its files and writes them back. None of that is in a build.

/** Sounds and animations of the editor that the game can't play yet. */
const DRAFTS = join(CONTENT, "..", "simulant_editor", "src", "data");
const DRAFT_FILES = ["audio.json", "animations.json"];

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
};

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

export function content(): Plugin {
  const ours = (file: string) => { const p = relative(CONTENT, file).replaceAll("\\", "/"); return !p.startsWith("..") && p.endsWith(".json"); };
  return {
    name: "simulant-content",
    enforce: "pre",
    buildStart() {
      const texts = readTexts(), problems = problemsIn(texts);
      // The dev server reports them on the page instead, so that you can fix them while it runs.
      if (this.meta.watchMode) return;
      if (problems.length) this.error(problems.join("\n"));
      if (readFileSync(join(CONTENT, "index.ts"), "utf8").replaceAll("\r\n", "\n") !== indexFor(parseAll(texts).content)) this.error("content/index.ts is out of date. Run `npm run content`.");
    },
    transform(_, id) {
      if (!ours(id.split("?")[0])) return;
      const problems = problemsIn(readTexts());
      if (problems.length) this.error(problems.join("\n"));
    },
    transformIndexHtml: {
      order: "pre",
      handler(_, { server, path }) {
        if (!server || path !== "/index.html") return;
        // Reloads the game, but not the editor, when an asset changes.
        return [{ tag: "script", attrs: { type: "module" }, injectTo: "head-prepend", children: 'import { createHotContext } from "/@vite/client"; createHotContext("/content").on("simulant:content", () => location.reload());' }];
      },
    },
    hotUpdate({ file, server }) {
      if (!ours(file) && file.replaceAll("\\", "/") !== join(CONTENT, "index.ts").replaceAll("\\", "/")) return;
      if (this.environment.name === "client") server.ws.send({ type: "custom", event: "simulant:content" });
      return [];
    },
    configureServer(server) {
      server.middlewares.use("/__editor/content", (_, res) => {
        const drafts = Object.fromEntries(DRAFT_FILES.map((f) => [f, readFileSync(join(DRAFTS, f), "utf8")]));
        const texts = readTexts();
        send(res, 200, { files: Object.fromEntries(texts), drafts, problems: problemsIn(texts) });
      });
      server.middlewares.use("/__editor/save", async (req, res) => {
        // Asking for JSON keeps other websites from writing here: a browser would have to ask this server first.
        if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return send(res, 405, { problems: ["Only the editor can save here"] });
        try {
          const { drafts = {}, ...changes } = JSON.parse(await body(req)) as Changes & { drafts?: Record<string, object> };
          const problems = Object.keys(drafts).filter((f) => !DRAFT_FILES.includes(f)).map((f) => `${f} is not a draft`);
          if (!problems.length) problems.push(...save(changes));
          if (!problems.length) for (const [f, draft] of Object.entries(drafts)) if (existsSync(join(DRAFTS, f))) writeFileSync(join(DRAFTS, f), `${JSON.stringify(draft, null, 2)}\n`);
          send(res, problems.length ? 422 : 200, { problems, files: Object.fromEntries(readTexts()) });
        } catch (error) {
          send(res, 400, { problems: [(error as Error).message] });
        }
      });
    },
  };
}
