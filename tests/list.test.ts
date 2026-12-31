import assert from "node:assert/strict";
import test from "node:test";
import { BATCH_SIZE, planBatches } from "@/facts";
import {
  subscribeToDataset,
  subscribeToDatasetItem,
  subscribeToValue,
  updateItem,
} from "@/store";
import type { WorldsKitDataSource, WorldsKitItem } from "@/types";
import { sharedFactsQuery } from "@/vocabulary";
import { facts, kit, openWorld, world, type Form } from "./world";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const list = (form: Form, count: number) =>
  Array.from({ length: count }, (_, n) =>
    facts(form, uuid(n), `t${n}`, n),
  ).join(" ");

type Subscription = {
  sparql: string;
  /** refresh runs the query again and reports its result, as a poll does. */
  refresh: () => Promise<void>;
  stopped: boolean;
  pollIntervalMs?: number;
};

/** follow subscribes to the list through a source that only reads when told to. */
async function follow(data: string) {
  const opened = await openWorld(data);
  const { query, mutate } = opened.dataSource;
  const subscriptions: Subscription[] = [];
  const emitted: WorldsKitItem[][] = [];
  const dataSource: WorldsKitDataSource = {
    query,
    mutate,
    subscribe(sparql, onData, _onError, options) {
      const subscription: Subscription = {
        sparql,
        refresh: async () => onData(await query(sparql)),
        stopped: false,
        pollIntervalMs: options?.pollIntervalMs,
      };
      subscriptions.push(subscription);
      return () => {
        subscription.stopped = true;
      };
    },
  };
  const stop = subscribeToDataset(
    dataSource,
    "demo",
    "root",
    "tasks",
    (items) => emitted.push(items),
    assert.fail,
  );
  const update = (sparql: string) =>
    mutate(
      `PREFIX kit: <${kit}> PREFIX s: <https://schema.org/> PREFIX wazoo: <https://schema.wazoo.dev/> ${sparql}`,
    );
  const ids = () => emitted.at(-1)?.map(({ id }) => id);
  return { subscriptions, emitted, stop, update, ids, dataSource };
}
const remove = (id: string) => `DELETE WHERE { <${world}/item/${id}> ?p ?o }`;

/** queriesOf collects the queries that a read makes. */
async function queriesOf(
  data: string,
  read: (dataSource: WorldsKitDataSource, done: () => void) => void,
) {
  const opened = await openWorld(data);
  const queries: string[] = [];
  let running = 0;
  const query = async (sparql: string) => {
    queries.push(sparql);
    assert.equal(++running, 1, "one request at a time");
    const result = await opened.dataSource.query(sparql);
    running--;
    return result;
  };
  await new Promise<void>((resolve) =>
    read({ ...opened.dataSource, query }, resolve),
  );
  return { queries, factsRead: await opened.factsRead(queries) };
}

const reads = {
  list: (source: WorldsKitDataSource, done: () => void) =>
    subscribeToDataset(source, "demo", "root", "tasks", done, assert.fail),
  item: (source: WorldsKitDataSource, done: () => void) =>
    subscribeToDatasetItem(
      source,
      "demo",
      "root",
      "tasks",
      uuid(1),
      done,
      assert.fail,
    ),
  value: (source: WorldsKitDataSource, done: () => void) =>
    subscribeToValue(source, "demo", uuid(1), done, assert.fail),
};
const unrelated = Array.from(
  { length: 500 },
  (_, n) =>
    `<urn:x${n}> s:name "n" ; h:name "n" ; s:position ${n} ; s:value "v" ; wazoo:completed true ; s:isPartOf <urn:list> ; s:parentItem <urn:x0> .`,
).join(" ");

for (const form of ["old", "https"] as const)
  for (const [name, read] of Object.entries(reads))
    test(`the facts read for a ${name} in the ${form} terms do not grow with the world`, async () => {
      const small = await queriesOf(list(form, 5), read);
      const large = await queriesOf(list(form, 5) + unrelated, read);
      assert.ok(small.factsRead > 0);
      assert.equal(large.factsRead, small.factsRead);
    });

test("a list takes 2 requests for 100 items and 11 for 1,000, within the limits", async () => {
  for (const [count, requests] of [
    [100, 2],
    [1000, 11],
  ] as const) {
    const opened = await openWorld(list("https", count));
    const queries: string[] = [];
    const items = await new Promise<WorldsKitItem[]>((resolve) =>
      subscribeToDataset(
        {
          ...opened.dataSource,
          query: (sparql) => {
            queries.push(sparql);
            return opened.dataSource.query(sparql);
          },
        },
        "demo",
        "root",
        "tasks",
        resolve,
        assert.fail,
      ),
    );
    assert.equal(queries.length, requests);
    assert.ok(queries.every((query) => query.length <= 20_000));
    assert.deepEqual(
      items.map(({ title }) => title),
      Array.from({ length: count }, (_, n) => `t${n}`),
    );
  }
});

test("batches of long IRIs stay under the query length limit", () => {
  const iris = Array.from(
    { length: 200 },
    (_, n) => `urn:${n}:${"x".repeat(400)}`,
  );
  const batches = planBatches(iris, "<urn:list>");
  assert.deepEqual(batches.flat(), iris);
  assert.ok(
    batches.every((b) => sharedFactsQuery(b, "<urn:list>").length <= 20_000),
  );
  assert.ok(batches[0]!.length < BATCH_SIZE);
  assert.deepEqual(planBatches([], "<urn:list>"), []);
  assert.equal(
    planBatches([`urn:${"x".repeat(30_000)}`, "urn:a"], "<urn:l>").length,
    2,
  );
});

test("an item deleted between the two reads is left out", async () => {
  const { subscriptions, update, ids } = await follow(
    facts("https", "a") + facts("https", "b"),
  );
  await subscriptions[0]!.refresh();
  assert.equal(ids(), undefined);
  await update(remove("a"));
  await subscriptions[1]!.refresh();
  assert.deepEqual(ids(), ["b"]);
});

test("an item in the kit's own terms that is deleted between the reads goes with the next", async () => {
  const { subscriptions, update, ids } = await follow(
    facts("https", "a") +
      facts("old", "b", "b", 1).replace(/; kit:value "v"/, ""),
  );
  await subscriptions[0]!.refresh();
  await update(remove("b"));
  await subscriptions[1]!.refresh();
  assert.deepEqual(ids(), ["a", "b"]);
  await subscriptions[0]!.refresh();
  await subscriptions[2]!.refresh();
  assert.deepEqual(ids(), ["a"]);
});

test("an item added between the reads comes with the next, and is never shown half read", async () => {
  const { subscriptions, emitted, update, ids } = await follow(
    facts("https", "a"),
  );
  await subscriptions[0]!.refresh();
  await update(`INSERT DATA { ${facts("https", "b", "b", 1)} }`);
  await subscriptions[1]!.refresh();
  assert.deepEqual(ids(), ["a"]);
  await subscriptions[0]!.refresh();
  assert.equal(emitted.length, 1);
  assert.equal(subscriptions[1]!.stopped, true);
  await subscriptions[1]!.refresh();
  assert.equal(emitted.length, 1);
  await subscriptions[2]!.refresh();
  assert.deepEqual(ids(), ["a", "b"]);
  assert.equal(emitted.at(-1)![1]!.title, "b");
});

test("a list follows changes in either read, and stops both", async () => {
  const { subscriptions, emitted, update, stop } = await follow(
    facts("https", "a") + facts("old", "b", "b", 1),
  );
  const titles = () => emitted.at(-1)!.map(({ title }) => title);
  await subscriptions[0]!.refresh();
  await subscriptions[1]!.refresh();
  const rename = (id: string, term: string) =>
    update(
      `DELETE { ?s ${term} ?t } INSERT { ?s ${term} "new ${id}" } WHERE { BIND(<${world}/item/${id}> AS ?s) ?s ${term} ?t }`,
    );
  await rename("a", "s:name");
  await subscriptions[1]!.refresh();
  assert.deepEqual(titles(), ["new a", "b"]);
  await rename("b", "kit:title");
  await subscriptions[0]!.refresh();
  assert.deepEqual(titles(), ["new a", "new b"]);
  assert.equal(subscriptions.length, 2);
  stop();
  assert.ok(subscriptions.every(({ stopped }) => stopped));
});

test("the first update of an item in the old terms never shows it without a title", async () => {
  const { subscriptions, emitted, dataSource } = await follow(
    facts("old", "a", "before"),
  );
  await subscriptions[0]!.refresh();
  assert.equal(subscriptions.length, 1);
  await updateItem(dataSource, "demo", "a", { title: "after" });
  await subscriptions[0]!.refresh();
  await subscriptions[1]!.refresh();
  assert.deepEqual(
    emitted.map(([item]) => item!.title),
    ["before", "after"],
  );
});

test("batches start one after another, and a long list polls less often", async () => {
  const { subscriptions, emitted } = await follow(
    list("https", BATCH_SIZE * 3 + 1),
  );
  await subscriptions[0]!.refresh();
  for (let index = 1; index <= 4; index++) {
    assert.equal(subscriptions.length, index + 1);
    assert.equal(emitted.length, 0);
    assert.equal(subscriptions[index]!.pollIntervalMs, 6000);
    await subscriptions[index]!.refresh();
  }
  assert.equal(emitted.at(-1)!.length, BATCH_SIZE * 3 + 1);
});

test("reads an item whose subject is a blank node without a second read", async () => {
  const { subscriptions, emitted } = await follow(
    `[] kit:inDataset <${world}/dataset/tasks> ; kit:parent <${world}/item/root> ; kit:title "blank" .`,
  );
  await subscriptions[0]!.refresh();
  assert.equal(subscriptions.length, 1);
  assert.equal(emitted.at(-1)![0]!.title, "blank");
});
