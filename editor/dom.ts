type Child = Node | string | null | undefined | false;
type Props = { class?: string; title?: string; on?: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }>; [attr: string]: unknown };

/** Makes an element. Attributes are written as in HTML, and `on` has its listeners. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || (v === false && !k.startsWith("aria-"))) continue;
    if (k === "on") for (const [type, f] of Object.entries(v as object)) el.addEventListener(type, f);
    else el.setAttribute(k, v === true && !k.startsWith("aria-") ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c || c === ""));
  return el;
}
export const s = (tag: string, props: Record<string, unknown> = {}, ...children: Node[]) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) el.setAttribute(k, String(v));
  el.append(...children);
  return el;
};

export const button = (words: string, act: (e: MouseEvent) => void, props: Props = {}) => h("button", { type: "button", ...props, on: { click: act } }, words);
export const select = (options: readonly (string | [value: string, words: string])[], now: string, change: (v: string) => void, props: Props = {}) => {
  const el = h("select", { ...props, on: { change: () => change(el.value) } }, ...options.map((o) => { const [value, words] = typeof o === "string" ? [o, o] : o; return h("option", { value, selected: value === now }, words); }));
  return el;
};
/** Buttons of which one is on. */
export const choice = <T extends string>(options: readonly (readonly [T, string])[], now: T, change: (v: T) => void, label: string) =>
  h("div", { class: "choice", role: "group", "aria-label": label }, ...options.map(([v, words]) => button(words, () => change(v), { "aria-pressed": v === now })));

/** Follows the mouse from a press until it is let go. */
export function drag(start: PointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, end?: () => void) {
  const { clientX: x, clientY: y } = start, on = (e: PointerEvent) => move(e.clientX - x, e.clientY - y, e);
  const stop = () => { removeEventListener("pointermove", on); removeEventListener("pointerup", stop); removeEventListener("pointercancel", stop); end?.(); };
  start.preventDefault();
  addEventListener("pointermove", on);
  addEventListener("pointerup", stop);
  addEventListener("pointercancel", stop);
}

/** Asks for one line of text, or for a yes. Gives null when it is closed. */
export function ask(title: string, { words = "", value, yes = "OK", more }: { words?: string; value?: string; yes?: string; /** Another choice, under the text. */ more?: HTMLElement } = {}): Promise<string | null> {
  return new Promise((done) => {
    const input = value === undefined ? null : h("input", { value, "aria-label": title, spellcheck: "false" });
    const dialog = h("dialog", {}, h("form", { method: "dialog" }, h("h2", {}, title), words && h("p", {}, words), input, more,
      h("div", { class: "row end" }, h("button", { value: "no", type: "submit", formnovalidate: true }, "Cancel"), h("button", { value: "yes", class: "main" }, yes))));
    // Enter means yes, although Cancel comes first.
    input?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); dialog.close("yes"); } });
    dialog.addEventListener("close", () => { dialog.remove(); done(dialog.returnValue === "yes" ? input?.value.trim() ?? "" : null); });
    document.body.append(dialog);
    dialog.showModal();
    input?.select();
  });
}

let gone = 0;
/** A short message at the bottom. */
export function tell(words: string, bad = false) {
  const box = document.getElementById("toast")!;
  box.textContent = words;
  box.className = bad ? "show bad" : "show";
  clearTimeout(gone);
  gone = window.setTimeout(() => { box.className = ""; }, bad ? 8000 : 2600);
}
