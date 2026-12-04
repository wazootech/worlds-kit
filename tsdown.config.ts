import { defineConfig } from "tsdown";

// One file, because Node.js and Deno can't follow this source's imports without
// file extensions. React stays the app's own copy: the build fails if anything
// is bundled, or if the output imports a package other than `react`.
export default defineConfig({
  entry: "src/index.ts",
  format: "esm",
  platform: "neutral",
  target: "es2022",
  dts: true,
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
  deps: { onlyBundle: [], onlyImport: ["react"] },
});
