# Agent guidelines

## What this repo is

`@wazootech/worlds-kit` is a React component library for composing Worlds-backed
interfaces. `demo/` is a separate Vite app that consumes the built package.

## The npm package

- `bun run build` makes `dist/index.js` and `dist/index.d.ts` with tsdown. React
  stays external, and the build fails if the output imports anything else.
- `bun run check:package` packs `dist/`, installs the file in an empty project,
  and renders components on Node.js, Bun and Deno, which must all be on your
  PATH. Run `bun run build` first. It is not part of `bun run ci`; CI runs it on
  Linux and Windows.
- `scripts/package-exports.json` lists every exported name. When you add or
  remove one, update the list in the same pull request.
- `bunfig.toml` runs scripts with Bun, so inside `bun run` the `node` command is
  Bun. `scripts/run-tool.ts` undoes that for the package check.

## Code health

Family-wide rules live in the [wazootech workspace constitution](https://github.com/wazootech/workspace/blob/main/AGENTS.md#code-health-standards); this repo's specifics:

- Before pushing, run `bun run ci` (prettier, oxlint with `--deny-warnings`,
  `tsc` over `src/` and `tests/`, tests, build, then the `demo/` typecheck).
- After writing tests, run `bun run mutation --mutate src/store.ts` on the source
  files they cover, one by one or with commas. Add `:10-40` to a path to check only
  those lines. Stryker changes the code in small ways and lists each change that no
  test noticed ("Survived"). Read that list: each one is a gap in the tests, or a
  change that makes no difference. Don't write a test just to raise the score, and
  don't run it in CI.
- `typescript/no-explicit-any` (oxlint) is an error; use real types or
  `unknown`.
- `WorldsKitDataSource` methods resolve to `unknown`; callers narrow with
  `queryBindings` rather than passing a type argument.
- Actions are pinned to commit SHAs. `.node-version` is for local tools; each
  workflow names the Node.js versions it uses.
- `secret-scan.yml` (gitleaks) runs on every PR; `code-health.yml` fails on a file over 120 lines of code (300 for tests);
  files that were already over it are listed there with a ceiling that only
  shrinks. A `TODO`/`FIXME` without an issue link only warns. `CODEOWNERS` assigns review.
- Merging a new `version` in `package.json` publishes it to npm, so that merge
  needs approval; see [Development](README.md#development). Never run
  `npm publish` by hand.
