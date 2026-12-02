// Renders components of the installed package to HTML. It fails if the HTML is
// wrong, and prints what it saw as one line of JSON. check-package.ts runs this
// same file on Node.js, Bun and Deno and compares the lines, so it uses only
// syntax and globals that all three have.
//
// Usage: <runtime> package-probe.mjs <node|bun|deno>, where the argument is the
// runtime that must be running it.
import { deepStrictEqual, strictEqual } from "node:assert/strict";
import process from "node:process";
import * as kit from "@wazootech/worlds-kit";
import { createElement as h, version } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const { bun, deno } = process.versions;
strictEqual(bun ? "bun" : deno ? "deno" : "node", process.argv[2]);

const dataSource = {
  query: () => Promise.resolve({ results: [] }),
  mutate: () => Promise.resolve(),
};
const render = (child) =>
  renderToStaticMarkup(
    h(kit.WorldsKitApp, { worldId: "w", dataSource }, child),
  );

const data = { id: "a", title: "Milk & eggs", completed: true };
const list = h(kit.DatasetSortable, {
  template: h(kit.SimpleRow),
  addButton: h("button", null, "Add"),
  emptyState: "Nothing yet",
});
const html = {
  row: render(h(kit.SimpleRow, { data })),
  todo: render(h(kit.Todo, { data })),
  source: render(h(kit.Source, null, list)),
  detail: render(h(kit.Detail, null, h(kit.Title))),
};
deepStrictEqual(html, {
  row: '<div class="simple-row"><span>Milk &amp; eggs</span></div>',
  todo: '<div class="todo-row" data-completed="true"><input type="checkbox"/><input placeholder="" value=""/></div>',
  source:
    '<div class="worlds-kit-dataset "><div class="worlds-kit-dataset-items">Nothing yet</div><button>Add</button></div>',
  detail: '<div class="worlds-kit-empty-state">Select an item...</div>',
});

const exports = Object.keys(kit).sort();
process.stdout.write(JSON.stringify({ react: version, exports, html }) + "\n");
