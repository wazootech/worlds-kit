<p align="center">
  <a href="https://docs.wazoo.dev">
    <img src="https://wazoo.dev/assets/wazoo.svg" alt="Wazoo Worlds" width="120" />
  </a>
  <br /><br />
  <em>React composition library for building item-oriented interfaces on Worlds.</em>
  <br /><br />
  <a href="https://www.npmjs.com/package/@wazootech/worlds-kit"><img src="https://img.shields.io/npm/v/%40wazootech%2Fworlds-kit" alt="npm" /></a>
  <a href="https://www.npmjs.com/package/@wazootech/worlds-kit"><img src="https://img.shields.io/npm/dm/%40wazootech%2Fworlds-kit" alt="npm downloads" /></a>
  <a href="https://github.com/wazootech/worlds-kit"><img src="https://img.shields.io/badge/GitHub-black?logo=github" alt="GitHub" /></a>
  <a href="https://deepwiki.com/wazootech/worlds-kit"><img src="https://deepwiki.com/badge.svg" alt="Ask DeepWiki" /></a>
</p>

A React composition library for building item-oriented interfaces on top of [Worlds](https://wazoo.dev/worlds). WorldsKit keeps the interaction model demonstrated in Alexander Obenauer's Lab Note 001—implicit item binding, datasets, sortable datasets, add actions, and `Source`/`Detail` composition—while using Worlds as the RDF-native persistence and query layer.

> WorldsKit is an independent reimplementation inspired by the ideas and interaction demonstrated in [Lab Note 001: “Composing application interfaces”](https://alexanderobenauer.com/labnotes/001/). It is not Alexander Obenauer's original framework and does not claim source-level equivalence. The original demonstration video is [available on YouTube](https://www.youtube.com/watch?v=PkFBGKkUBD4).

## What is implemented

- `WorldsKitApp`: provides a WorldsKit data source, world ID, and implicit selection context.
- `Dataset`: queries an ordered RDF collection and renders each result through a supplied React template.
- `DatasetSortable`: adds drag-and-drop ordering and persists the resulting order as RDF mutations.
- `Source` and `Detail`: provide master-detail composition without manually threading selected IDs through the tree.
- `TextField`, `Checkbox`, and `Title`: item-bound primitives backed by SPARQL query/mutation operations.
- `Todo` and `SimpleRow`: small templates used by the reference demo.
- `createWorldsKitDataSource`: a minimal HTTP data-source adapter for Worlds query and update operations. Inject a richer WorldsKit data source when you need subscriptions or application-specific transport.

## Install

WorldsKit needs React 18 or newer.

### Package managers

```sh
npm install @wazootech/worlds-kit react react-dom             # Node.js 22 or newer
pnpm add @wazootech/worlds-kit react react-dom                # pnpm
yarn add @wazootech/worlds-kit react react-dom                # Yarn
bun add @wazootech/worlds-kit react react-dom                 # Bun
deno add npm:@wazootech/worlds-kit npm:react npm:react-dom    # Deno
```

Deno waits a day before it installs a new release. To get one sooner, add `--minimum-dependency-age=0` to the command.

Versions up to 0.1.1 were published on JSR as `@worlds/kit`. Only the name and the registry changed: every export is the same. The npm package is compiled, so it also loads in Node.js and Bun without a bundler.

### CDN (browser / no build step)

[esm.sh](https://esm.sh) serves WorldsKit as an ES module for browsers without an install or build step.

```js
import { createWorldsKitDataSource } from "https://esm.sh/@wazootech/worlds-kit@0.1.3";
```

To render components, use an import map, so that WorldsKit and your page share one copy of React. It also lets you use the same package names as the quick start.

```html
<script type="importmap">
  {
    "imports": {
      "@wazootech/worlds-kit": "https://esm.sh/@wazootech/worlds-kit@0.1.3?external=react",
      "react": "https://esm.sh/react@19.3.1",
      "react/": "https://esm.sh/react@19.3.1/",
      "react-dom/": "https://esm.sh/react-dom@19.3.1/"
    }
  }
</script>
<script type="module">
  import { createWorldsKitDataSource, WorldsKitApp } from "@wazootech/worlds-kit";
  import { createRoot } from "react-dom/client";
</script>
```

## Quick start

```tsx
import { createWorldsKitDataSource, DatasetSortable, Detail, SimpleRow, Source, Title, Todo, WorldsKitApp } from "@wazootech/worlds-kit";

const dataSource = createWorldsKitDataSource("https://your-worlds-endpoint.example");

export default function App() {
  return (
    <WorldsKitApp worldId="my-world" dataSource={dataSource}>
      <Source>
        <DatasetSortable itemId="lists" template={<SimpleRow editable />} addButton={<button>Add a list</button>} />
      </Source>
      <Detail>
        <Title />
        <DatasetSortable template={<Todo />} addButton={<button>Add a todo...</button>} />
      </Detail>
    </WorldsKitApp>
  );
}
```

WorldsKit stores items with the terms of the [shared Wazoo vocabulary](https://schema.wazoo.dev/), such as `schema:name` for `title`; see [Stored data](#stored-data). Item and list IRIs, and fields that your app makes up, are under `https://kit.wazoo.dev/`. The list/detail demo models list records as members of the `lists` dataset under `root`; todo records use the selected list item as their parent. The exact Worlds endpoint and authentication mechanism are intentionally injected through `WorldsKitDataSource` so the UI library does not own deployment or credentials.

## Stored data

| Field | Stored as | Up to 0.1.2 |
| --- | --- | --- |
| The list an item is in | `schema:isPartOf` | `kit:inDataset` |
| The item that the list belongs to | `schema:parentItem` | `kit:parent` |
| `title` | `schema:name` | `kit:title` |
| `completed` | `wazoo:completed` | `kit:completed` |
| `orderIndex` | `schema:position` | `kit:orderIndex` |
| `value` | `schema:value` | `kit:value` |
| `createdAt` | `schema:dateCreated` | `kit:createdAt` |
| Any other field, such as `dueDate` | `kit:dueDate` | `kit:dueDate` |

`schema:` is `https://schema.org/`, `wazoo:` is `https://schema.wazoo.dev/` and `kit:` is `https://kit.wazoo.dev/`.

An update replaces the field in every form that WorldsKit reads. So do not store your own plain `schema:name`, `schema:position` or `schema:value` on an item of the kit. Text with a language, such as `"Tarea"@es`, is left alone.

### Upgrading from 0.1.2 or older

WorldsKit reads both columns, also mixed on one item, so items stay visible without any change. An update moves the fields it changes to the new terms.

- **Upgrade every copy of your app together.** Version 0.1.2 can't see items or fields that a newer version wrote.
- **Change your own queries.** SPARQL that reads or writes the terms on the right, such as `kit:title`, needs the new ones.

To convert everything at once, run these seven updates in each world, for example with `dataSource.mutate(update, { worldId })`. You can run them again safely, and should if an old version was still open.

```sparql
PREFIX kit: <https://kit.wazoo.dev/>
PREFIX schema: <https://schema.org/>
PREFIX wazoo: <https://schema.wazoo.dev/>

DELETE { ?item kit:title ?value ; schema:name ?other }
INSERT { ?item schema:name ?value }
WHERE {
  ?item kit:title ?value .
  FILTER(STRSTARTS(STR(?item), "https://kit.wazoo.dev/world/"))
  FILTER(!isBlank(?value) && COALESCE(LANG(?value), "") = "")
  OPTIONAL { ?item schema:name ?other FILTER(!isBlank(?other) && COALESCE(LANG(?other), "") = "") }
} ;

DELETE { ?item kit:completed ?value ; wazoo:completed ?other }
INSERT { ?item wazoo:completed ?value }
WHERE {
  ?item kit:completed ?value .
  FILTER(STRSTARTS(STR(?item), "https://kit.wazoo.dev/world/"))
  OPTIONAL { ?item wazoo:completed ?other }
} ;

DELETE { ?item kit:orderIndex ?value ; schema:position ?other }
INSERT { ?item schema:position ?value }
WHERE {
  ?item kit:orderIndex ?value .
  FILTER(STRSTARTS(STR(?item), "https://kit.wazoo.dev/world/"))
  FILTER(isNumeric(?value))
  OPTIONAL { ?item schema:position ?other FILTER(isNumeric(?other)) }
} ;

DELETE { ?item kit:value ?value ; schema:value ?other }
INSERT { ?item schema:value ?value }
WHERE {
  ?item kit:value ?value .
  FILTER(STRSTARTS(STR(?item), "https://kit.wazoo.dev/world/"))
  FILTER(!isBlank(?value) && COALESCE(LANG(?value), "") = "")
  OPTIONAL { ?item schema:value ?other FILTER(!isBlank(?other) && COALESCE(LANG(?other), "") = "") }
} ;

DELETE { ?item kit:createdAt ?value ; schema:dateCreated ?other }
INSERT { ?item schema:dateCreated ?value }
WHERE {
  ?item kit:createdAt ?value .
  FILTER(STRSTARTS(STR(?item), "https://kit.wazoo.dev/world/"))
  FILTER(!isBlank(?value) && COALESCE(LANG(?value), "") = "")
  OPTIONAL { ?item schema:dateCreated ?other FILTER(!isBlank(?other) && COALESCE(LANG(?other), "") = "") }
} ;

DELETE { ?item kit:inDataset ?dataset }
INSERT { ?item schema:isPartOf ?dataset }
WHERE {
  ?item kit:inDataset ?dataset .
  FILTER(REPLACE(STR(?item), "^(https://kit.wazoo.dev/world/[^/]+)/item/.*", "$1/dataset/") = REPLACE(STR(?dataset), "^(https://kit.wazoo.dev/world/[^/]+/dataset/).*", "$1"))
} ;

DELETE { ?item kit:parent ?parent }
INSERT { ?item schema:parentItem ?parent }
WHERE {
  ?item kit:parent ?parent .
  FILTER(REPLACE(STR(?item), "^(https://kit.wazoo.dev/world/[^/]+)/item/.*", "$1/item/") = REPLACE(STR(?parent), "^(https://kit.wazoo.dev/world/[^/]+/item/).*", "$1"))
}
```

- If a field has both an old and a new value, the old one replaces the new one, because that is the one WorldsKit shows.
- Facts that WorldsKit did not write itself, such as a title with a language or an item with another IRI, keep the old terms. WorldsKit still reads them.
- Worlds stops an update that does too much work, and then changes nothing. With more than about 2,000 items, send the seven updates one by one, each with the three `PREFIX` lines.

## Demo

```sh
bun install
bun run build
cd demo
bun run --bun dev
```

The demo expects a Worlds-compatible HTTP endpoint in `VITE_WORLDS_ENDPOINT` and an optional `VITE_WORLDS_TOKEN`. It is deliberately a small composition example, not a hosted production app.

## Worlds adapter contract

`WorldsKitDataSource` has three operations:

```ts
export type WorldsKitDataSource = {
  query: (sparql: string, options?: { signal?: AbortSignal }) => Promise<unknown>;
  mutate: (update: string, options?: { signal?: AbortSignal }) => Promise<unknown>;
  subscribe?: (sparql: string, onData: (data: unknown) => void, onError: (error: Error) => void) => () => void;
};
```

`subscribe` is optional. Without it, WorldsKit performs an initial query; with it, datasets and bound items can receive live result updates. A list uses two kinds of query: one finds its items, and others read their shared terms in batches of up to 111 items. A source that polls can use `options.pollIntervalMs`, which WorldsKit raises for long lists. This keeps the React library independent of a particular Worlds transport while making SPARQL the durable source of truth.

## Development

```sh
bun install --frozen-lockfile --ignore-scripts
bun run ci
bun run check:package
```

`bun run ci` checks formatting, lints, type-checks, tests and builds. `bun run check:package` installs the built package in an empty project, then renders components with React 18 and 19 on Node.js, Bun and Deno, which must all be on your PATH.

**Releases:** bump `version` in `package.json` in a pull request (a patch, unless the change breaks callers). Merging it to `main` publishes that version to npm. Merging without a new version publishes nothing. A version with a suffix, such as `0.2.0-rc.0`, goes to the `next` tag instead of `latest`.

npm accepts the publish because this repository's `publish.yml` is the package's trusted publisher, so there is no npm token to store or rotate. After publishing, a second job installs the new version from npm and checks it. If only that job fails, re-run it on its own.

## Scope and limitations

This first Worlds-backed implementation mirrors the demonstrated interaction model, not undisclosed internals. It does not yet provide authentication, authorization policy, schema validation, deletion UI, offline conflict resolution, or mutation history. Production applications must supply a properly scoped WorldsKit data source and enforce authorization in the Worlds service.

The later item graph, references, views, actions, services, mutations, modules, and fluid interaction roadmap remains intentionally separate from this compatibility foundation. See `ROADMAP.md` for the proposed next steps and the corresponding Lab Note references.

## Sources

- Alexander Obenauer, [LN 001: Composing application interfaces](https://alexanderobenauer.com/labnotes/001/), January 10, 2021.
- [Worlds documentation](https://docs.wazoo.dev/llms-full.txt).
- [Worlds TypeScript SDK documentation](https://docs.wazoo.dev/platform/typescript-sdk).
- [SPARQL 1.1 Query Language](https://www.w3.org/TR/sparql11-query/).
- [SPARQL 1.1 Update](https://www.w3.org/TR/sparql11-update/).
