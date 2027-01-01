import type { Versions } from "../tools/versions.ts";

// The dev menu: one page that leads to every version of the game and to the editor, and says how current each is. It is never part of a build.

const $ = (id: string) => document.getElementById(id)!;
const say = (id: string, text: string, behind = false) => { const e = $(id).querySelector(".state")!; if (e.textContent !== text) e.textContent = text; e.classList.toggle("behind", behind); };
const when = (at: number) => {
  const d = new Date(at), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5), time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `${days === 0 ? "today" : days === 1 ? "yesterday" : d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" })} at ${time}`;
};

/** The last release on GitHub. It is made right after its version went online. Asked once for each visit. */
let release: Promise<{ tag_name: string; published_at: string } | null> | undefined;
const latest = (repo: string) => (release ??= fetch(`https://api.github.com/repos/${repo}/releases/latest`, { signal: AbortSignal.timeout(6000) }).then((r) => (r.ok ? r.json() : null), () => null));

async function refresh() {
  let v: Versions;
  try { v = await (await fetch("/__dev/versions")).json(); } catch { for (const id of ["public", "base", "test"]) say(id, "The local server does not answer", true); return; }
  if (!v.base) say("base", "Not built yet, so this runs the newest source", true);
  else {
    const n = v.base.changed.length;
    $("base").title = v.base.changed.slice(0, 30).join("\n");
    say("base", `Updated ${when(v.base.at)}. ${n ? `Behind the test version: ${n} ${n === 1 ? "file" : "files"} changed since` : "Has everything from the test version"}`, n > 0);
  }
  say("test", `Last change ${when(v.source)}`);
  $("maps").replaceChildren(...v.testMaps.map(({ id, name }) => Object.assign(document.createElement("a"), { href: `/test/?map=${id}`, textContent: name })));
  const r = v.repo ? await latest(v.repo) : null;
  if (r) { const at = Date.parse(r.published_at), old = !!v.base && v.base.at > at; say("public", `${r.tag_name}, published ${when(at)}${old ? ". Older than the base game" : ""}`, old); }
  else say("public", v.tag ? `Probably ${v.tag}. GitHub could not be asked just now` : "Not published yet", true);
}

void refresh();
document.addEventListener("visibilitychange", () => { if (!document.hidden) void refresh(); });
window.addEventListener("pageshow", (e) => { if (e.persisted) void refresh(); });
