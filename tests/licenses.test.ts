import assert from "node:assert/strict";
import { test } from "node:test";
import { content } from "../tools/plugin.ts";

test("a build carries the licenses of the work by others in it", () => {
  const hook = content().transformIndexHtml as { handler: (html: string, context: object) => string };
  const page = '<html><body><p class="version"></p></body>\n</html>\n', html = hook.handler(page, { path: "/index.html" });
  for (const owner of ["three.js authors", "Mapbox", "The Inter Project Authors", "David Hoskins"]) assert.match(html, new RegExp(`Copyright .*${owner}`), owner);
  assert.match(html, /The above copyright notice and this permission notice shall be included/);
  assert.match(html, /SIL OPEN FONT LICENSE Version 1\.1/);
  assert.ok(html.trimEnd().endsWith("-->\n</html>"), "after everything else, in one comment");
  assert.equal(html.split("-->").length, 2);
});
