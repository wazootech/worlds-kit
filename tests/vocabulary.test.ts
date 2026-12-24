import assert from "node:assert/strict";
import test from "node:test";
import { MemoryStore, WazooSparqlEngine } from "@wazootech/sparql-engine";
import {
  addDatasetItem,
  subscribeToDataset,
  subscribeToValue,
  updateItem,
} from "@/store";
import type { WorldsKitDataSource, WorldsKitItem } from "@/types";
import { fieldIris } from "@/vocabulary";

const kit = "https://kit.wazoo.dev/";
const world = `${kit}world/demo`;
const xsd = "http://www.w3.org/2001/XMLSchema#";
const prefixes = `PREFIX kit: <${kit}> PREFIX s: <https://schema.org/> PREFIX h: <http://schema.org/> PREFIX wazoo: <https://schema.wazoo.dev/> `;

/** Three ways to store the same item; `http` is schema.org's older spelling. */
const forms = {
  old: { ns: "kit", names: ["inDataset", "parent", "title", "orderIndex"] },
  https: { ns: "s", names: ["isPartOf", "parentItem", "name", "position"] },
  http: { ns: "h", names: ["isPartOf", "parentItem", "name", "position"] },
};
type Form = keyof typeof forms;

function facts(form: Form, id: string, title = id, order = 0, value = "v") {
  const { ns, names } = forms[form];
  const [list, parent, name, position] = names.map((term) => `${ns}:${term}`);
  const completed = form === "old" ? "kit:completed" : "wazoo:completed";
  return `<${world}/item/${id}> ${list} <${world}/dataset/tasks> ; ${parent} <${world}/item/root> ; ${name} "${title}" ; ${completed} true ; ${position} ${order} ; ${ns}:value "${value}" .`;
}

/** openWorld is an in-memory world that runs the kit's real SPARQL. */
async function openWorld(data = "") {
  const engine = new WazooSparqlEngine({ store: new MemoryStore() });
  const run = async (query: string) => {
    const result = await engine.execute({ query });
    return "data" in result ? result.data : undefined;
  };
  if (data) await run(`${prefixes} INSERT DATA { ${data} }`);
  const dataSource: WorldsKitDataSource = { query: run, mutate: run };
  return {
    dataSource,
    ask: async (pattern: string) =>
      ((await run(`${prefixes} ASK { ${pattern} }`)) as { boolean: boolean })
        .boolean,
    items: () =>
      new Promise<WorldsKitItem[]>((resolve, reject) => {
        subscribeToDataset(
          dataSource,
          "demo",
          "root",
          "tasks",
          resolve,
          reject,
        );
      }),
    value: (id: string) =>
      new Promise((resolve, reject) => {
        subscribeToValue(dataSource, "demo", id, resolve, reject);
      }),
  };
}

const item = (id: string, title = id, orderIndex = 0, value = "v") => ({
  id,
  title,
  completed: true,
  orderIndex,
  value,
});
const task = `<${world}/item/a>`;

for (const form of Object.keys(forms) as Form[]) {
  test(`reads a list and a value stored in the ${form} terms`, async () => {
    const { items, value } = await openWorld(
      facts(form, "b", "Second", 2) + facts(form, "a", "First", 1),
    );
    assert.deepEqual(await items(), [
      item("a", "First", 1),
      item("b", "Second", 2),
    ]);
    assert.equal(await value("a"), "v");
  });
}

test("reads any value under the kit's own terms, as before", async () => {
  const { items } = await openWorld(
    facts("old", "a").replace("orderIndex 0", 'orderIndex "7"'),
  );
  assert.deepEqual(await items(), [item("a", "a", 7)]);
});

test("orders items of every form together", async () => {
  const { items } = await openWorld(
    facts("http", "c", "c", 3) +
      facts("old", "b", "b", 2) +
      facts("https", "a", "a", 1),
  );
  assert.deepEqual(
    (await items()).map(({ id }) => id),
    ["a", "b", "c"],
  );
});

test("reads an item with some facts in each form", async () => {
  const { items } = await openWorld(
    `${task} kit:inDataset <${world}/dataset/tasks> ; s:parentItem <${world}/item/root> ; kit:title "a" ; wazoo:completed true ; h:position 4 ; s:value "v" .`,
  );
  assert.deepEqual(await items(), [item("a", "a", 4)]);
});

test("returns an item in every form once, and the kit's own terms win", async () => {
  const { items, value } = await openWorld(
    facts("http", "a", "http", 9, "http") +
      facts("https", "a", "https", 8, "https") +
      facts("old", "a", "old", 7, "old"),
  );
  assert.deepEqual(await items(), [item("a", "old", 7, "old")]);
  assert.equal(await value("a"), "old");
});

test("prefers https over http schema.org", async () => {
  const { items, value } = await openWorld(
    facts("http", "a", "http", 9, "http") +
      facts("https", "a", "https", 8, "https"),
  );
  assert.deepEqual(await items(), [item("a", "https", 8, "https")]);
  assert.equal(await value("a"), "https");
});

test("returns an item once when a field has two values", async () => {
  const { items } = await openWorld(
    `${facts("old", "a")} ${task} kit:title "another" .`,
  );
  assert.equal((await items()).length, 1);
});

test("an update replaces the value in every form and writes the kit's terms", async () => {
  const { dataSource, items, value, ask } = await openWorld(
    facts("old", "a") + facts("https", "a") + facts("http", "a"),
  );
  await updateItem(dataSource, "demo", "a", {
    title: "New",
    completed: false,
    orderIndex: 5,
    value: "new",
  });
  assert.deepEqual(await items(), [
    { ...item("a", "New", 5, "new"), completed: false },
  ]);
  assert.equal(await value("a"), "new");
  for (const field of ["title", "completed", "orderIndex", "value"])
    for (const iri of fieldIris(field).slice(1))
      assert.equal(await ask(`${task} <${iri}> ?any`), false, iri);
});

test("an update removes the other forms of createdAt, parent and inDataset", async () => {
  const { dataSource, ask } = await openWorld(
    `${facts("https", "a")} ${task} s:dateCreated "2026-01-01T00:00:00Z"^^<${xsd}dateTime> .`,
  );
  await updateItem(dataSource, "demo", "a", {
    createdAt: new Date(0),
    parent: `${world}/item/b`,
    inDataset: `${world}/dataset/done`,
  });
  assert.equal(
    await ask(`${task} s:dateCreated|s:parentItem|s:isPartOf ?any`),
    false,
  );
  assert.ok(await ask(`${task} kit:parent <${world}/item/b>`));
});

test("leaves an app's own facts with the shared terms alone", async () => {
  const own = [
    's:name "Tarea"@es',
    's:position "third"',
    's:value [ s:unitText "kg" ]',
    "s:isPartOf <https://example.com/project>",
  ];
  const { dataSource, items, value, ask } = await openWorld(
    `${task} kit:inDataset <${world}/dataset/tasks> ; kit:parent <${world}/item/root> . ${task} ${own.join(" ; ")} .
     <https://example.com/photo> s:isPartOf <${world}/dataset/tasks> ; s:parentItem <${world}/item/root> ; s:name "Photo" .
     <https://example.com/person> s:name "Ada" ; s:position 1 .`,
  );
  const empty = { title: undefined, completed: undefined, value: undefined };
  assert.deepEqual(await items(), [
    { id: "a", ...empty, orderIndex: undefined },
  ]);
  assert.equal(await value("a"), "");
  await updateItem(dataSource, "demo", "a", {
    title: "Task",
    orderIndex: 1,
    value: "v",
    inDataset: `${world}/dataset/tasks`,
  });
  for (const fact of own) assert.ok(await ask(`${task} ${fact}`), fact);
});

test("fields that an app makes up stay in the kit's namespace", async () => {
  assert.deepEqual(fieldIris("name"), [`${kit}name`]);
  assert.deepEqual(fieldIris("constructor"), [`${kit}constructor`]);
  const { dataSource, ask } = await openWorld(`${task} s:name "Ada" .`);
  await updateItem(dataSource, "demo", "a", { name: "x" });
  assert.ok(await ask(`${task} s:name "Ada" ; kit:name "x"`));
});

test("writes exactly the kit's own terms, as before", async () => {
  const mutations: string[] = [];
  const dataSource: WorldsKitDataSource = {
    query: async () => [],
    mutate: async (update) => mutations.push(update),
  };
  const { id } = await addDatasetItem(dataSource, "demo", "root", "tasks", 3);
  await updateItem(dataSource, "demo", "a", { title: "New", dueDate: "May" });
  assert.equal(
    mutations[0]!.replace(/"[^"]+"(?=\^\^<[^>]+dateTime>)/, '"now"'),
    `INSERT DATA { <${world}/item/${id}> <${kit}inDataset> <${world}/dataset/tasks> ; <${kit}parent> <${world}/item/root> ; <${kit}title> "" ; <${kit}completed> "false"^^<${xsd}boolean> ; <${kit}orderIndex> "3"^^<${xsd}integer> ; <${kit}createdAt> "now"^^<${xsd}dateTime> }`,
  );
  assert.equal(
    /INSERT \{(.*?)\}/.exec(mutations[1]!)![1]!.trim(),
    `${task} <${kit}title> "New" . ${task} <${kit}dueDate> "May" .`,
  );
});
