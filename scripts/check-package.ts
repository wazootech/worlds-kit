/**
 * check-package installs the published form of this package into an empty
 * project and uses it the way a consumer would: the types compile, and it
 * renders components on Node.js, Bun and Deno. It does this with React 18 and
 * again with React 19. The source tests cannot see a missing file, a wrong
 * `exports` path, or a second copy of React.
 *
 * Usage: `bun scripts/check-package.ts [target]`. The target is a tarball path
 * or a registry spec such as `<package name>@<version>`. Without one, it packs
 * the current `dist/`, so run `bun run build` first.
 */
import { deepStrictEqual } from "node:assert/strict";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { runTool } from "./run-tool";

const repository = resolve(import.meta.dirname, "..");
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(path, "utf8"));
const { name } = readJson(join(repository, "package.json")) as { name: string };
/** expectedExports is every name the package must export, by kind. */
const expectedExports = readJson(
  join(repository, "scripts/package-exports.json"),
) as { values: string[]; types: string[] };
const argument = process.argv[2];
const fromRegistry = argument?.startsWith(`${name}@`) ?? false;
const temp = mkdtempSync(join(tmpdir(), "check-package-"));

/** findTarget returns what to install: the argument, or a fresh pack. */
function findTarget(): string {
  if (argument) return fromRegistry ? argument : resolve(argument);
  const pack = ["pack", "--silent", "--pack-destination", temp];
  return join(temp, runTool(repository, "npm", pack));
}

/** installTarget installs the target next to one React version. */
function installTarget(project: string, target: string, react: number): void {
  mkdirSync(project);
  writeFileSync(
    join(project, "package.json"),
    '{"private":true,"type":"module"}',
  );
  const peers = ["react", "react-dom", "@types/react"];
  // Without --prefer-online, a retry reuses npm's 5-minute-old listing.
  const flags = ["--prefer-online", "--no-audit", "--no-fund"];
  const packages = [target, ...peers.map((peer) => `${peer}@${react}`)];
  runTool(project, "npm", ["install", ...flags, ...packages]);
}

/** assertTypes compiles an import of every exported name, and some JSX. */
function assertTypes(project: string): void {
  const names = [...expectedExports.values, ...expectedExports.types];
  writeFileSync(
    join(project, "types.tsx"),
    `import type { ${names.join(", ")} } from "${name}";
import * as kit from "${name}";
export const app = (
  <kit.WorldsKitApp worldId="w" dataSource={kit.createWorldsKitDataSource("/")}>
    <kit.Source>
      <kit.Dataset template={<kit.SimpleRow editable />} addButton={<button />} />
    </kit.Source>
  </kit.WorldsKitApp>
);
`,
  );
  const flags =
    "--ignoreConfig --noEmit --strict --jsx react-jsx --module nodenext --target es2022 --lib es2022,dom --skipLibCheck false";
  const compiler = join(repository, "node_modules/typescript/bin/tsc");
  runTool(project, "node", [compiler, ...flags.split(" "), "types.tsx"]);
}

/** probeFromRegistry loads the package through Deno's own npm client. */
function probeFromRegistry(project: string, react: number): string {
  const empty = join(project, "deno");
  mkdirSync(empty);
  copyFileSync(join(project, "probe.mjs"), join(empty, "probe.mjs"));
  const imports = {
    [name]: `npm:${argument}`,
    react: `npm:react@${react}`,
    "react-dom/server": `npm:react-dom@${react}/server`,
  };
  writeFileSync(join(empty, "deno.json"), JSON.stringify({ imports }));
  // Deno skips day-old releases by default, and this one is minutes old.
  const flags =
    "run --node-modules-dir=none --minimum-dependency-age=0 --allow-env";
  return runTool(empty, "deno", [...flags.split(" "), "probe.mjs", "deno"]);
}

function check(target: string, react: number): void {
  const project = join(temp, `react-${react}`);
  installTarget(project, target, react);
  assertTypes(project);

  const source = join(repository, "scripts/package-probe.mjs");
  copyFileSync(source, join(project, "probe.mjs"));
  const expected = runTool(project, "node", ["probe.mjs", "node"]);
  deepStrictEqual(
    (JSON.parse(expected) as { exports: string[] }).exports,
    expectedExports.values,
    "the package's exports differ from scripts/package-exports.json",
  );
  const seen: Record<string, string> = {
    bun: runTool(project, "bun", ["probe.mjs", "bun"]),
    deno: runTool(project, "deno", ["run", "--allow-env", "probe.mjs", "deno"]),
  };
  if (fromRegistry) seen["deno (npm:)"] = probeFromRegistry(project, react);
  for (const [runtime, output] of Object.entries(seen)) {
    if (output === expected) continue;
    throw new Error(`${runtime} differs from node:\n${output}\n${expected}`);
  }
  console.log(expected);
  console.log(
    `${name} with React ${react}: the types compile, and node, ${Object.keys(seen).join(", ")} render the same HTML.`,
  );
}

try {
  const target = findTarget();
  for (const react of [18, 19]) check(target, react);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
