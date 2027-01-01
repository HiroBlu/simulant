// What a new player sees between the title and the first map: a hint of the story, one sentence after the other, and then how to move and what they carry.

/** Word for word from Blu. */
export const STORY = ["The machines were built to advance us.", "Then something began to think for all of them.", "The way to it starts at the Spire."];

/** The part of a page that knows nothing of the game yet. The styles show its parts one by one, also while the map behind it still loads. */
export interface Intro {
  /** Where the pictures of the keys and the guns go. */
  side: HTMLElement;
  /** Once it covers all that is behind it. */
  covered: Promise<unknown>;
  /** Once the player goes on. It resolves right in a click or key press, as the browser only then lets the game have the mouse. */
  done: Promise<void>;
  /** Fades it out. */
  close(): void;
}

export function showIntro(start = "Press any key to start"): Intro {
  const box = document.createElement("div"), story = document.createElement("div"), side = document.createElement("div"), go = document.createElement("button");
  box.id = "intro";
  story.className = "story";
  story.append(...STORY.map((words) => Object.assign(document.createElement("p"), { textContent: words })));
  side.className = "overview";
  go.textContent = "Skip";
  box.append(story, side, go);
  document.body.append(box);
  let all = false;
  const showAll = () => {
    if (all) return;
    all = true;
    box.classList.add("all");
    go.textContent = start;
  };
  side.addEventListener("animationend", (e) => { if (e.target === side) showAll(); });
  const done = new Promise<void>((resolve) => {
    const next = () => {
      if (!all) return showAll();
      removeEventListener("keydown", key, true);
      box.removeEventListener("click", next);
      resolve();
    };
    const key = (e: KeyboardEvent) => {
      // Keys of the browser stay its own, and Esc would not let the game have the mouse.
      if (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|AltGraph|Meta|CapsLock|Tab|Escape)$/.test(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) next();
    };
    addEventListener("keydown", key, true);
    box.addEventListener("click", next);
  });
  return {
    side, done,
    // A page in the background may not run its animations.
    covered: Promise.race([Promise.all(box.getAnimations().map((a) => a.finished)).catch(() => {}), // cut short, it covers at once or is gone
      new Promise((go) => setTimeout(go, 1500))]),
    close() {
      box.classList.add("gone");
      setTimeout(() => box.remove(), 700);
    },
  };
}
