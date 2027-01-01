import { existsSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, relative } from "node:path";
import type { Plugin } from "vite";
import { licenses } from "./licenses.ts";
import { versionLabel, versions } from "./versions.ts";
import { CONTENT, indexFor, parseAll, problemsIn, readTexts, save, type Changes } from "./content.ts";

// Connects content/ to Vite. A wrong asset file stops the build, and shows up on the page of the dev server with what is wrong.
// The dev server also gives the editor its files and writes them back. None of that is in a build.

/** The page of the test version. It is index.html under another name. */
const TEST = "/test/index.html";
/** The base game, as `npm run update-game` last built it. */
export const GAME = join(CONTENT, "..", "game", "index.html");
/** Links with one of these are for the test version. */
const FOR_TESTS = ["map", "weapon", "enemy", "object", "tools"];

const page = (res: ServerResponse, html: string) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(html);
};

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
      handler(html, { server, path }) {
        if (!["/index.html", TEST].includes(path)) return;
        html = html.replace('<p class="version"></p>', () => `<p class="version">${versionLabel(path === TEST)}</p>`);
        if (!server) return html.replace(/<\/html>\s*$/, () => `${licenses()}\n</html>\n`);
        // Reloads the game, but not the editor, when an asset changes.
        return { html, tags: [{ tag: "script", attrs: { type: "module" }, injectTo: "head-prepend", children: 'import { createHotContext } from "/@vite/client"; createHotContext("/content").on("simulant:content", () => location.reload());' }] };
      },
    },
    hotUpdate({ file, server }) {
      if (!ours(file) && file.replaceAll("\\", "/") !== join(CONTENT, "index.ts").replaceAll("\\", "/")) return;
      // A file that is replaced instead of edited comes as a new one, and Vite would keep serving the old text.
      for (const m of this.environment.moduleGraph.getModulesByFile(file.replaceAll("\\", "/")) ?? []) this.environment.moduleGraph.invalidateModule(m);
      if (this.environment.name === "client") server.ws.send({ type: "custom", event: "simulant:content" });
      return [];
    },
    configureServer(server) {
      // Two versions of one game: / is the base game as it was last built, and /test/ runs from the source with everything for testing.
      server.middlewares.use(async (req, res, next) => {
        const { pathname, search, searchParams } = new URL(req.url ?? "/", "http://localhost");
        const go = (to: string) => { res.statusCode = 302; res.setHeader("Location", to); res.end(); };
        if (pathname === "/dev" || pathname === "/editor") return go(`${pathname}/`);
        if (pathname === "/test") return go(`/test/${search}`);
        if (pathname === "/test/") {
          try { return page(res, await server.transformIndexHtml(TEST, readFileSync(join(CONTENT, "..", "index.html"), "utf8"))); } catch (error) { return next(error); }
        }
        if (pathname !== "/" && pathname !== "/index.html") return next();
        if (FOR_TESTS.some((k) => searchParams.has(k))) return go(`/test/${search}`);
        if (existsSync(GAME)) return page(res, readFileSync(GAME, "utf8"));
        next(); // not built yet, so the source runs as the base game
      });
      server.middlewares.use("/__dev/versions", (_, res, next) => { try { send(res, 200, versions(GAME)); } catch (error) { next(error); } });
      server.middlewares.use("/__editor/content", (_, res) => {
        const texts = readTexts();
        send(res, 200, { files: Object.fromEntries(texts), problems: problemsIn(texts) });
      });
      server.middlewares.use("/__editor/save", async (req, res) => {
        // Asking for JSON keeps other websites from writing here: a browser would have to ask this server first.
        if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return send(res, 405, { problems: ["Only the editor can save here"] });
        try {
          const problems = save(JSON.parse(await body(req)) as Changes);
          send(res, problems.length ? 422 : 200, { problems, files: Object.fromEntries(readTexts()) });
        } catch (error) {
          send(res, 400, { problems: [(error as Error).message] });
        }
      });
    },
  };
}
