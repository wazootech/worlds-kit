import assert from "node:assert/strict";
import test from "node:test";
import {
  addDatasetItem,
  subscribeToDataset,
  updateDatasetOrder,
  updateItem,
} from "@/store";
import type { WorldsKitDataSource, WorldsKitItem } from "@/types";
import { fieldIris } from "@/vocabulary";
import { facts, forms, kit, openWorld, world, type Form } from "./world";

const schema = "https://schema.org/";
const xsd = "http://www.w3.org/2001/XMLSchema#";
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

const updates = { title: "New", completed: false, orderIndex: 5, value: "new" };
const stored = {
  "old terms": facts("old", "a"),
  "new terms": facts("https", "a"),
  "every form": facts("old", "a") + facts("https", "a") + facts("http", "a"),
};
for (const [name, data] of Object.entries(stored))
  test(`an update of an item in ${name} leaves one value, in the new term`, async () => {
    const { dataSource, items, value, count } = await openWorld(data);
    let expected = (await items())[0]!;
    for (const [field, update] of Object.entries(updates)) {
      await updateItem(dataSource, "demo", "a", { [field]: update });
      expected = { ...expected, [field]: update };
      assert.deepEqual(await items(), [expected]);
      const [old, term, ...others] = fieldIris(field);
      assert.equal(await count(`${task} <${term}> ?any`), 1);
      for (const iri of [old, ...others])
        assert.equal(await count(`${task} <${iri}> ?any`), 0, iri);
    }
    assert.equal(await value("a"), "new");
    await updateItem(dataSource, "demo", "a", updates);
    assert.deepEqual(await items(), [expected]);
  });

test("reorders, adds and deletes items stored in the old terms", async () => {
  const { dataSource, items } = await openWorld(
    ["a", "b", "c"].map((id, n) => facts("old", id, id, n)).join(" "),
  );
  const order = async () => (await items()).map(({ id }) => id);
  await updateDatasetOrder(dataSource, "demo", "root", "tasks", [
    "c",
    "a",
    "b",
  ]);
  assert.deepEqual(await order(), ["c", "a", "b"]);
  assert.equal((await items())[0]!.title, "c");
  const { id } = await addDatasetItem(dataSource, "demo", "root", "tasks", 3);
  assert.deepEqual(await order(), ["c", "a", "b", id]);
  await dataSource.mutate(`DELETE WHERE { ${task} ?p ?o }`);
  await dataSource.mutate(`DELETE WHERE { <${world}/item/${id}> ?p ?o }`);
  assert.deepEqual(await order(), ["c", "b"]);
});

test("adds an item to a list whose parent is stored in the old terms", async () => {
  const { dataSource, ask } = await openWorld(facts("old", "a"));
  const { id } = await addDatasetItem(dataSource, "demo", "a", "todos", 0);
  const todos = await new Promise<WorldsKitItem[]>((resolve) =>
    subscribeToDataset(dataSource, "demo", "a", "todos", resolve, assert.fail),
  );
  assert.deepEqual(todos, [
    { id, title: "", completed: false, orderIndex: 0, value: undefined },
  ]);
  assert.ok(await ask(`<${world}/item/${id}> s:parentItem ${task}`));
});

test("stores an order that is not a finite number as one that it can read", async () => {
  const { dataSource, items, count } = await openWorld(facts("https", "a"));
  for (const [orderIndex, stored] of [
    ["3", 3],
    [null, 0],
    ["third", 0],
    [1.5, 1.5],
  ]) {
    await updateItem(dataSource, "demo", "a", { orderIndex });
    assert.equal((await items())[0]!.orderIndex, stored);
    assert.equal(await count(`${task} s:position ?any`), 1);
  }
});

test("an update removes the other forms of createdAt, parent and inDataset", async () => {
  const { dataSource, ask } = await openWorld(
    `${facts("old", "a")} ${facts("http", "a")} ${task} kit:createdAt "2025" ; h:dateCreated "2026-01-01T00:00:00Z"^^<${xsd}dateTime> .`,
  );
  await updateItem(dataSource, "demo", "a", {
    createdAt: new Date(0),
    parent: `${world}/item/b`,
    inDataset: `${world}/dataset/done`,
  });
  assert.equal(
    await ask(
      `${task} kit:createdAt|kit:parent|kit:inDataset|h:dateCreated|h:parentItem|h:isPartOf ?any`,
    ),
    false,
  );
  assert.ok(
    await ask(
      `${task} s:parentItem <${world}/item/b> ; s:isPartOf <${world}/dataset/done> ; s:dateCreated "1970-01-01T00:00:00.000Z"^^<${xsd}dateTime>`,
    ),
  );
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

test("writes the new terms, and an app's fields in the kit's namespace", async () => {
  const mutations: string[] = [];
  const dataSource: WorldsKitDataSource = {
    query: async () => [],
    mutate: async (update) => mutations.push(update),
  };
  const { id } = await addDatasetItem(dataSource, "demo", "root", "tasks", 3);
  await updateItem(dataSource, "demo", "a", { title: "New", dueDate: "May" });
  assert.equal(
    mutations[0]!.replace(/"[^"]+"(?=\^\^<[^>]+dateTime>)/, '"now"'),
    `INSERT DATA { <${world}/item/${id}> <${schema}isPartOf> <${world}/dataset/tasks> . <${world}/item/${id}> <${schema}parentItem> <${world}/item/root> . <${world}/item/${id}> <${schema}name> "" . <${world}/item/${id}> <https://schema.wazoo.dev/completed> "false"^^<${xsd}boolean> . <${world}/item/${id}> <${schema}position> "3"^^<${xsd}integer> . <${world}/item/${id}> <${schema}dateCreated> "now"^^<${xsd}dateTime> . }`,
  );
  assert.equal(
    /INSERT \{(.*?)\}/.exec(mutations[1]!)![1]!.trim(),
    `${task} <${schema}name> "New" . ${task} <${kit}dueDate> "May" .`,
  );
});
