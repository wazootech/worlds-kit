import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { subscribeToDataset, updateItem } from "@/store";
import type { WorldsKitItem } from "@/types";
import { facts, kit, openWorld, world } from "./world";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
/** conversion is what the README tells people to run. */
const conversion = /```sparql\r?\n([\s\S]*?)```/.exec(readme)![1]!;
const [prefixes, ...updates] = conversion.split(/^(?=DELETE)/m);
/** steps are its updates one by one, for a large world. */
const steps = updates.map((update) => prefixes + update.replace(/;\s*$/, ""));
const xsd = "http://www.w3.org/2001/XMLSchema#";
const task = `<${world}/item/a>`;

type World = Awaited<ReturnType<typeof openWorld>>;

/** read returns everything that the kit shows of the test data. */
async function read(opened: World) {
  const list = (parent: string, dataset: string, worldId = "demo") =>
    new Promise<WorldsKitItem[]>((resolve, reject) => {
      subscribeToDataset(
        opened.dataSource,
        worldId,
        parent,
        dataset,
        resolve,
        reject,
      );
    });
  return {
    tasks: await list("root", "tasks"),
    done: await list("root", "done"),
    nested: await list("a", "tasks"),
    other: await list("root", "tasks", "other"),
    values: [await opened.value("a"), await opened.value("alone")],
  };
}
/** dump returns every fact of the world, in a fixed order. */
async function dump({ dataSource }: World) {
  const result = await dataSource.query("SELECT ?s ?p ?o { ?s ?p ?o }");
  const { results } = result as { results: { bindings: unknown[] } };
  return results.bindings.map((row) => JSON.stringify(row)).sort();
}

const stored = {
  "items in the old terms": `${facts("old", "a", "First", 2)} ${facts("old", "b", "Second", 1)}
    ${task} kit:createdAt "2026-01-01T00:00:00Z"^^<${xsd}dateTime> ; kit:dueDate "May" .`,
  "a nested list, an item in two lists and a value without a list": `${facts("old", "a")} ${facts("old", "b").replace("/item/root", "/item/a")}
    ${task} kit:inDataset <${world}/dataset/done> . <${world}/item/alone> kit:value 5 .`,
  "items in the old, the new and mixed terms": `${facts("old", "a", "a", 3)} ${facts("https", "b", "b", 2)} ${facts("http", "c", "c", 1)}
    <${world}/item/d> kit:inDataset <${world}/dataset/tasks> ; s:parentItem <${world}/item/root> ; s:name "d" ; kit:completed false ; h:position 0 .`,
  "an item with every form of each field": `${facts("http", "a", "http", 9, "http")} ${facts("https", "a", "https", 8, "https")} ${facts("old", "a", "old", 7, "old")}
    ${task} wazoo:completed false .`,
  "values that the kit did not write": `${facts("old", "a").replace('"a"', '"Tarea"@es').replace("orderIndex 0", 'orderIndex "7"')}
    ${task} s:name "Ada" ; s:position 1 .`,
  "items with another IRI": `<urn:x> kit:inDataset <${world}/dataset/tasks> ; kit:parent <${world}/item/root> ; kit:title "x" .
    [] kit:inDataset <${world}/dataset/tasks> ; kit:parent <${world}/item/root> ; kit:title "blank" ; kit:orderIndex 1 .
    ${facts("old", "a", "a", 2).replace(world, `${kit}world/other`)}`,
};

for (const [name, data] of Object.entries(stored)) {
  test(`converting keeps what the kit reads: ${name}`, async () => {
    const opened = await openWorld(data);
    const before = await read(opened);
    assert.notDeepEqual([before.tasks, before.other], [[], []]);
    await opened.dataSource.mutate(conversion);
    assert.deepEqual(await read(opened), before);
    const once = await dump(opened);
    await opened.dataSource.mutate(conversion);
    assert.deepEqual(await dump(opened), once);
  });

  test(`converting one step at a time does the same: ${name}`, async () => {
    const whole = await openWorld(data);
    await whole.dataSource.mutate(conversion);
    const split = await openWorld(data);
    const before = await read(split);
    assert.equal(steps.length, 7);
    for (const step of steps) {
      await split.dataSource.mutate(step);
      assert.deepEqual(await read(split), before);
    }
    const named = (dumped: string[]) =>
      dumped.filter((fact) => !fact.includes('"bnode"'));
    assert.deepEqual(named(await dump(split)), named(await dump(whole)));
  });
}

test("converting leaves one value in the new term, and an app's fields in place", async () => {
  const { dataSource, ask } = await openWorld(
    `${stored["items in the old terms"]} ${facts("https", "a", "stale", 9, "stale")} ${task} wazoo:completed false .`,
  );
  await dataSource.mutate(conversion);
  const old =
    "kit:inDataset|kit:parent|kit:title|kit:completed|kit:orderIndex|kit:value|kit:createdAt";
  assert.equal(await ask(`?any ${old} ?value`), false);
  assert.ok(
    await ask(
      `${task} s:isPartOf <${world}/dataset/tasks> ; s:parentItem <${world}/item/root> ; s:name "First" ; wazoo:completed true ; s:position 2 ; s:value "v" ; s:dateCreated "2026-01-01T00:00:00Z"^^<${xsd}dateTime> ; kit:dueDate "May"`,
    ),
  );
  assert.equal(await ask(`${task} s:name|s:value "stale"`), false);
  assert.equal(await ask(`${task} s:position 9`), false);
  assert.equal(await ask(`${task} wazoo:completed false`), false);
});

test("converting leaves facts alone that are not an item's", async () => {
  const others = `<urn:x> kit:title "x" ; s:name "y" . ${task} kit:inDataset <urn:list> ; kit:parent <urn:parent> ; s:name "Tarea"@es ; s:position "third" ; s:isPartOf <urn:project> .`;
  const opened = await openWorld(others);
  const before = await dump(opened);
  await opened.dataSource.mutate(conversion);
  assert.deepEqual(await dump(opened), before);
  await opened.dataSource.mutate(
    `INSERT DATA { ${task} <${kit}title> "a" ; <${kit}orderIndex> 1 }`,
  );
  await opened.dataSource.mutate(conversion);
  assert.ok(
    await opened.ask(
      `${task} s:name "a", "Tarea"@es ; s:position 1, "third" ; s:isPartOf <urn:project>`,
    ),
  );
});

test("a write by an old version after the conversion wins, and converts again", async () => {
  const opened = await openWorld(facts("old", "a"));
  await opened.dataSource.mutate(conversion);
  // What 0.1.2 sends: it knows only the kit's own terms.
  await opened.dataSource.mutate(
    `DELETE { ${task} <${kit}title> ?old } INSERT { ${task} <${kit}title> "late" } WHERE { OPTIONAL { ${task} <${kit}title> ?old } }`,
  );
  assert.equal((await opened.items())[0]!.title, "late");
  await opened.dataSource.mutate(conversion);
  assert.equal((await opened.items())[0]!.title, "late");
  assert.equal(await opened.ask(`${task} kit:title ?old`), false);
  await updateItem(opened.dataSource, "demo", "a", { title: "newer" });
  assert.equal((await opened.items())[0]!.title, "newer");
});

test("each step converts 5,000 items next to 50,000 other names within the row limit", async () => {
  const opened = await openWorld();
  const { dataSource } = opened;
  const insert = async (count: number, fact: (n: number) => string) => {
    for (let from = 0; from < count; from += 1000)
      await dataSource.mutate(
        `${prefixes} INSERT DATA { ${Array.from({ length: 1000 }, (_, n) => fact(from + n)).join(" ")} }`,
      );
  };
  await insert(5000, (n) => facts("old", `${n}`));
  await insert(50_000, (n) => `<urn:x${n}> schema:name "n" .`);
  for (const step of steps) await opened.limited(step);
  assert.equal(await opened.count("?item kit:title ?title"), 0);
  assert.equal(await opened.count("?item s:position ?order"), 5000);
});
