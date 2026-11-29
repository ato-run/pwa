import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import ts from "typescript";
import { defineConfig, type Plugin } from "vite";
import { checkSplit as checkGlobalsCssSplit } from "./scripts/lib/globals-css.mjs";

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The self-hosted distribution must not ship platform-only code. Checked on the
// bundled module graph and the emitted text, so a stray import fails the build.
const PLATFORM_ONLY_MODULES = [
  "src/platform/",
  "src/monetization/",
  "src/analytics/",
  "src/components/landing/",
  "src/components/capsule-hub/",
  "src/components/billing/",
];
const PLATFORM_ONLY_TEXT = [
  "api.ato.run",
  "/v1/billing",
  "/v1/credits",
  // The public Discover catalogue: ato.run's alone. The core details screen
  // reads a listing's public source only through the platform extension.
  "/v1/discover",
  // The hosted showcase feed the Discover surfaces read. No self-hosted module
  // calls it, and the catalog key that named it belongs to the platform
  // catalog (no self-hosted server sends that message).
  "/v1/showcase",
];

function rejectPlatformCode(): Plugin {
  const root = source("./");
  const relative = (id: string) => id.slice(root.length).split("?")[0];
  return {
    name: "ato-selfhost-reject-platform-code",
    generateBundle(_options, bundle) {
      const found = new Set<string>();
      // How the entry reaches a rejected module, so the import to cut is named.
      const chain = (id: string): string => {
        const path = [relative(id)];
        const seen = new Set([id]);
        let current = id;
        for (;;) {
          const info = this.getModuleInfo(current);
          const next = [...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])]
            .find((importer) => importer.startsWith(root) && !seen.has(importer));
          if (!next || path.length > 12) break;
          seen.add(next);
          path.push(relative(next));
          current = next;
        }
        return path.join(" <- ");
      };
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of Object.keys(output.modules)) {
          if (!id.startsWith(root)) continue;
          if (PLATFORM_ONLY_MODULES.some((prefix) => relative(id).startsWith(prefix))) found.add(chain(id));
        }
        for (const text of PLATFORM_ONLY_TEXT) {
          if (output.code.includes(text)) found.add(`${output.fileName} contains ${text}`);
        }
      }
      if (found.size) {
        this.error(`Self-hosted build includes platform-only code:\n${[...found].sort().join("\n")}`);
      }
    },
  };
}


// A message written literally in a bundled module must exist in the CORE
// catalog: the self-hosted distribution ships only that catalog, so a key the
// split moved to the platform catalog would render untranslated at best. The
// check runs on the module graph, so it names the module and key to fix.
const CORE_CATALOG = "src/i18n/locales/en.json";

function coreMessageKeys(): Plugin {
  const root = source("./");
  const catalog = new Set<string>(Object.keys(JSON.parse(readFileSync(source(`./${CORE_CATALOG}`), "utf8"))));
  const parsed = new Map<string, Set<string>>();
  const usedKeys = (file: string): Set<string> => {
    const known = parsed.get(file);
    if (known) return known;
    const keys = new Set<string>();
    const content = readFileSync(file, "utf8");
    const sourceFile = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const text = (node: ts.Node | undefined): string | undefined => {
      if (!node) return undefined;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
      if (ts.isJsxExpression(node) && node.expression) return text(node.expression);
      return undefined;
    };
    const messageAttribute = (attributes: ts.JsxAttributes) => {
      const message = attributes.properties.find(
        (property): property is ts.JsxAttribute =>
          ts.isJsxAttribute(property) && property.name.getText(sourceFile) === "message",
      );
      const key = text(message?.initializer);
      if (key !== undefined) keys.add(key);
    };
    const add = (node: ts.Node | undefined) => {
      const key = text(node);
      if (key !== undefined) keys.add(key);
    };
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(sourceFile);
        if (callee === "t") add(node.arguments[0]);
        else if (callee === "plural") for (const argument of node.arguments.slice(1, 3)) add(argument);
      }
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(sourceFile) === "Message") messageAttribute(node.attributes);
      if (ts.isJsxOpeningElement(node) && node.tagName.getText(sourceFile) === "Message") messageAttribute(node.attributes);
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    parsed.set(file, keys);
    return keys;
  };
  return {
    name: "ato-selfhost-core-message-keys",
    generateBundle(_options, bundle) {
      const uncovered = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of Object.keys(output.modules)) {
          if (!id.startsWith(root)) continue;
          const relative = id.slice(root.length).split("?")[0];
          if (!relative.startsWith("src/") && !relative.startsWith("selfhost/")) continue;
          if (!/\.tsx?$/.test(relative)) continue;
          for (const key of usedKeys(id.split("?")[0])) {
            if (!catalog.has(key)) uncovered.add(`${relative}: ${JSON.stringify(key)}`);
          }
        }
      }
      if (uncovered.size) {
        this.error(
          `Self-hosted build uses message keys the core catalog does not hold:\n` +
            `${[...uncovered].sort().join("\n")}\n` +
            `Move the message to ${CORE_CATALOG} or its module out of the self-hosted graph.`,
        );
      }
    },
  };
}

// The self-hosted stylesheet ships only the open-source core rules; ato.run's
// platform-only rules live in src/platform/styles/globals.platform.css and are
// composed back only for the hosted build. Fail when:
//  - an emitted CSS asset carries a platform marker,
//  - a platform-only rule is left in the core stylesheet (or a platform block
//    is core-used again, or an anchor/block pairing is broken) - the same
//    --check logic scripts/split-globals-css.mjs --check runs.
// The module graph of THIS build is the class-usage index the check uses, so
// the split is judged against exactly the code this build ships.
//
// The split comparison needs ato.run's platform side. An open-source export has
// no src/platform/ tree, so the comparison is skipped there (with a build log
// line); the emitted-asset marker check above it, and every other gate in this
// file, is core-only and still runs.
const PLATFORM_TREE = source("./src/platform/");
function coreGlobalsOnly(): Plugin {
  const root = source("./");
  return {
    name: "ato-selfhost-core-globals-only",
    generateBundle(_options, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.type !== "asset" || !output.fileName.endsWith(".css")) continue;
        const text =
          typeof output.source === "string" ? output.source : Buffer.from(output.source).toString("utf8");
        if (text.includes("@platform-block")) {
          this.error(
            "Self-hosted CSS asset " + output.fileName + " carries a platform marker (@platform-block).",
          );
        }
      }
      // The graph measurement build skips the split check (the split may be
      // stale precisely because this build is about to tell us how to fix it).
      if (process.env.ATO_SKIP_CSS_SPLIT_GATE === "1") return;
      if (!existsSync(PLATFORM_TREE)) {
        this.warn(
          "ato-selfhost-core-globals-only: skipping the stylesheet split gate: src/platform/ is not present in this tree (open-source export), so there is no platform side to compare the core stylesheet against.",
        );
        return;
      }
      const modules = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of Object.keys(output.modules ?? {})) {
          const clean = id.split("?")[0];
          if (!clean.startsWith(root)) continue;
          const relative = clean.slice(root.length);
          if (relative.startsWith("src/") || relative.startsWith("selfhost/")) modules.add(relative);
        }
      }
      const { problems } = checkGlobalsCssSplit({ root, modules });
      if (problems.length) {
        this.error("Self-hosted build ships a stale core stylesheet:\n" + problems.join("\n"));
      }
    },
  };
}

// `publicDir` is off, so Vite does not copy public/. The page still asks for
// the Ato brand mark and the same favicon the hosted index.html declares, at
// the paths a hosted build serves, so emit them here. The font licenses travel
// beside the bundled fonts, at the URL the hosted build serves them from.
const PUBLIC_ASSETS = [
  "icons/ato-icon-no-border.svg",
  "icons/ato-icon-no-border.png",
  "favicon.ico",
  "favicon-32.png",
  "favicon-16.png",
  "favicon.png",
  "licenses/fonts.txt",
] as const;

function selfhostIcons(): Plugin {
  return {
    name: "ato-selfhost-icons",
    generateBundle() {
      for (const fileName of PUBLIC_ASSETS) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(source(`./public/${fileName}`)) });
      }
    },
  };
}

// The styles import the @fontsource-variable families, so Vite emits their font
// files into the bundle. Each family's license is in public/licenses/fonts.txt,
// which this distribution serves at /licenses/fonts.txt; a font file whose
// family the notice does not name must fail the build instead of shipping.
const FONT_NOTICE = "licenses/fonts.txt";
const FONT_FILE = /\.(?:woff2?|ttf|otf)$/i;

function fontLicenses(): Plugin {
  return {
    name: "ato-selfhost-font-licenses",
    generateBundle(_options, bundle) {
      if (!bundle[FONT_NOTICE]) {
        this.error(`Self-hosted build did not emit ${FONT_NOTICE}.`);
      }
      const notice = readFileSync(source(`./public/${FONT_NOTICE}`), "utf8");
      // The families the notice has a section for, one
      // `@fontsource-variable/<name>` header apiece. An emitted font file is
      // named after its family.
      const families = [...notice.matchAll(/^@fontsource-variable\/([a-z0-9-]+) /gm)].map(
        (match) => match[1],
      );
      const uncovered = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "asset" || !FONT_FILE.test(output.fileName)) continue;
        const name = output.fileName.split("/").pop() ?? output.fileName;
        if (!families.some((family) => name.startsWith(`${family}-`))) {
          uncovered.add(output.fileName);
        }
      }
      if (uncovered.size) {
        this.error(
          `Self-hosted build ships fonts that ${FONT_NOTICE} does not license:\n` +
            `${[...uncovered].sort().join("\n")}\n` +
            `Expected a file name starting with one of: ${families.join(", ")}.`,
        );
      }
    },
  };
}

export default defineConfig({
  root: source("./selfhost/"),
  envDir: false,
  publicDir: false,
  plugins: [
    react(),
    tailwindcss(),
    rejectPlatformCode(),
    coreMessageKeys(),
    coreGlobalsOnly(),
    selfhostIcons(),
    fontLicenses(),
  ],
  resolve: { alias: { "@": source("./src/") } },
  define: {
    "import.meta.env.VITE_ATO_DISTRIBUTION": JSON.stringify("selfhost"),
    "import.meta.env.VITE_OWNER_RUNNER_CONTROLS": JSON.stringify("true"),
  },
  build: { outDir: source("./dist-selfhost/"), emptyOutDir: true },
});
