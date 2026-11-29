// The core-only test configuration of the exported, self-hosted tree.
//
// The private repository's vite.config.ts also wires the hosted build
// plugins, and its test setup (src/test/setup.ts) also registers the hosted
// product's platform catalogs. Neither is part of this tree: the suites that
// are not exported. The exported suites run against the core alone, as the
// self-hosted distribution itself does.
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const nodeMajor = Number.parseInt(process.versions.node.split(".")[0] ?? "0", 10);
// Node 25 exposes an incomplete native localStorage; the jsdom suites want
// the standards-compliant Storage implementation instead.
const testWorkerExecArgv = nodeMajor >= 25 ? ["--no-experimental-webstorage"] : [];

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    poolOptions: {
      forks: { execArgv: testWorkerExecArgv },
      threads: { execArgv: testWorkerExecArgv },
    },
  },
});
