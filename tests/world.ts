import { MemoryStore, WazooSparqlEngine } from "@wazootech/sparql-engine";
import { subscribeToDataset, subscribeToValue } from "@/store";
import type { WorldsKitDataSource, WorldsKitItem } from "@/types";

export const kit = "https://kit.wazoo.dev/";
export const world = `${kit}world/demo`;
const prefixes = `PREFIX kit: <${kit}> PREFIX s: <https://schema.org/> PREFIX h: <http://schema.org/> PREFIX wazoo: <https://schema.wazoo.dev/> `;

/** Three ways to store the same item; `http` is schema.org's older spelling. */
export const forms = {
  old: { ns: "kit", names: ["inDataset", "parent", "title", "orderIndex"] },
  https: { ns: "s", names: ["isPartOf", "parentItem", "name", "position"] },
  http: { ns: "h", names: ["isPartOf", "parentItem", "name", "position"] },
};
export type Form = keyof typeof forms;

export function facts(
  form: Form,
  id: string,
  title = id,
  order = 0,
  value = "v",
) {
  const { ns, names } = forms[form];
  const [list, parent, name, position] = names.map((term) => `${ns}:${term}`);
  const completed = form === "old" ? "kit:completed" : "wazoo:completed";
  return `<${world}/item/${id}> ${list} <${world}/dataset/tasks> ; ${parent} <${world}/item/root> ; ${name} "${title}" ; ${completed} true ; ${position} ${order} ; ${ns}:value "${value}" .`;
}

/** openWorld is an in-memory world that runs the kit's real SPARQL. */
export async function openWorld(data = "") {
  const store = new MemoryStore();
  /** counted hides the kind of store, so that the engine asks it for each pattern. */
  const read = { facts: 0 };
  const counted = {
    match(...pattern: Parameters<MemoryStore["match"]>) {
      const stream = store.match(...pattern);
      stream.on("data", () => read.facts++);
      return stream;
    },
  };
  const engine = new WazooSparqlEngine({ store });
  const counting = new WazooSparqlEngine({
    store: counted as unknown as MemoryStore,
  });
  const run = async (query: string) => {
    const result = await engine.execute({ query });
    return "data" in result ? result.data : undefined;
  };
  if (data) await run(`${prefixes} INSERT DATA { ${data} }`);
  const dataSource: WorldsKitDataSource = { query: run, mutate: run };
  return {
    dataSource,
    /** factsRead counts what the store gives the engine for some queries. */
    factsRead: async (queries: string[]) => {
      read.facts = 0;
      for (const query of queries) await counting.execute({ query });
      return read.facts;
    },
    /** limited runs an update with the row limit that Worlds API uses. */
    limited: (query: string) => engine.execute({ query, maxRows: 100_000 }),
    ask: async (pattern: string) =>
      ((await run(`${prefixes} ASK { ${pattern} }`)) as { boolean: boolean })
        .boolean,
    count: async (pattern: string) => {
      const result = await run(`${prefixes} SELECT * { ${pattern} }`);
      return (result as { results: { bindings: unknown[] } }).results.bindings
        .length;
    },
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
