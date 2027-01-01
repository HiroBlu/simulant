/** A picture of each map for the menu, by the name of its file. */
export const PREVIEWS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>("./previews/*.jpg", { eager: true, query: "?inline", import: "default" })).map(([path, url]) => [path.slice("./previews/".length, -".jpg".length), url]),
);
