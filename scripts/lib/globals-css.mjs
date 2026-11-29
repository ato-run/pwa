// The split of src/styles/globals.css into the open-source core rules
// (src/styles/globals.css) and ato.run's platform-only rules
// (src/platform/styles/globals.platform.css).
//
// The partition is computed, never hand-picked: a rule is PLATFORM when every
// selector in its selector list has at least one class token that no module of
// the self-hosted bundle (nor selfhost/index.html) uses. Every other rule is
// CORE. @media/@supports/@container/@layer blocks are platform only when every
// style rule inside is platform. The platform-only rules of a mixed block move
// out on their own and the core block keeps an inner anchor at each position,
// so a top-level structure never has to be sliced apart. @keyframes/@font-face/
// @property/@import and everything else stay core.
// Comments travel with the node that follows them, except the big
// "/* ==== */" section headers, which always stay core.
//
// The composed stylesheet (core with every platform block re-inserted at its
// anchor) must stay byte-identical to the stylesheet this split started from;
// nothing is ever re-stringified, the original source text is sliced by node
// offsets.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import postcss from "postcss";

/** The repository root (the directory Vite runs from). */
export const repoRoot = fileURLToPath(new URL("../../", import.meta.url));

/** The open-source stylesheet the self-hosted build loads. */
export const CORE_GLOBALS_PATH = "src/styles/globals.css";
/** ato.run's platform-only rules, each block named by its anchor. */
export const PLATFORM_GLOBALS_PATH = "src/platform/styles/globals.platform.css";
/** The composed hosted stylesheet (generated, never committed). */
export const HOSTED_GLOBALS_PATH = "src/platform/styles/generated/globals.hosted.css";

const ANCHOR_PATTERN = /\/\* @platform-anchor ([A-Za-z0-9_-]+) \*\//g;
const BLOCK_MARKER = /^\/\* @platform-block ([A-Za-z0-9_-]+) \*\/$/;
const GROUP_AT_RULES = new Set(["media", "supports", "container", "layer"]);
const SECTION_HEADER = /^=+$/;

/* ------------------------------------------------------------------ */
/* Markers                                                             */
/* ------------------------------------------------------------------ */

/** The big "====" section headers always stay in the core stylesheet. */
export function isSectionHeaderComment(node) {
  if (!node || node.type !== "comment") return false;
  const firstLine = node.text.split("\n")[0].trim();
  return firstLine.length >= 3 && SECTION_HEADER.test(firstLine);
}

/**
 * The platform blocks of a platform stylesheet, in file order. A block's
 * content is the exact source text of one run of platform nodes (never
 * trimmed or reformatted except for the blank lines that separate blocks).
 * A block that came from inside a mixed at-rule holds that at-rule's
 * platform-only children, without the enclosing at-rule wrapper.
 */
export function parsePlatformBlocks(platformText) {
  const blocks = new Map();
  let id = null;
  let lines = [];
  const flush = () => {
    if (id === null) return;
    const content = lines.join("\n").replace(/\n+$/, "");
    if (blocks.has(id)) throw new Error("duplicate @platform-block " + id);
    blocks.set(id, content);
  };
  for (const line of platformText.split("\n")) {
    const marker = BLOCK_MARKER.exec(line);
    if (marker) {
      flush();
      id = marker[1];
      lines = [];
      continue;
    }
    if (id !== null) lines.push(line);
  }
  flush();
  return blocks;
}

/** Serialize platform blocks into the platform stylesheet (stable bytes). */
export function serializePlatformBlocks(blocks) {
  const header = [
    "/* Platform-only rules for the hosted ato.run stylesheet.",
    "   Split out of src/styles/globals.css by scripts/split-globals-css.mjs.",
    "   Each block is re-inserted where its anchor sits in the core stylesheet,",
    "   so a rule may be edited in place but never reordered. */",
    "",
  ].join("\n");
  const body = blocks
    .map(({ id, content }) => "/* @platform-block " + id + " */\n" + content + "\n")
    .join("\n");
  return header + body;
}

/** Every @platform-anchor line of the core stylesheet, with its line number. */
export function parseAnchors(coreText) {
  const anchors = [];
  let line = 1;
  let cursor = 0;
  for (const match of coreText.matchAll(ANCHOR_PATTERN)) {
    line += coreText.slice(cursor, match.index).split("\n").length - 1;
    cursor = match.index;
    anchors.push({ id: match[1], line, index: match.index });
  }
  return anchors;
}

/**
 * The composed stylesheet: every anchor replaced by its platform block, all
 * marker lines removed. Byte-identical to the stylesheet the split started
 * from. Pure: reads nothing, writes nothing.
 */
export function composeGlobals(coreText, platformText) {
  const blocks = parsePlatformBlocks(platformText ?? "");
  const used = new Set();
  const composed = coreText.replace(ANCHOR_PATTERN, (match, id) => {
    if (!blocks.has(id)) {
      throw new Error("@platform-anchor " + id + " has no @platform-block");
    }
    used.add(id);
    return blocks.get(id);
  });
  for (const id of blocks.keys()) {
    if (!used.has(id)) throw new Error("@platform-block " + id + " has no @platform-anchor");
  }
  return composed;
}

/* ------------------------------------------------------------------ */
/* Selectors                                                           */
/* ------------------------------------------------------------------ */

/** Split a selector list on its top-level commas. */
export function splitSelectorList(selector) {
  const selectors = [];
  let current = "";
  let parentheses = 0;
  let brackets = 0;
  let quote = null;
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (character === "\\") {
      current += character + (selector[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (quote) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (character === "(") parentheses += 1;
    else if (character === ")") parentheses = Math.max(0, parentheses - 1);
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets = Math.max(0, brackets - 1);
    if (character === "," && parentheses === 0 && brackets === 0) {
      if (current.trim()) selectors.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  if (current.trim()) selectors.push(current.trim());
  return selectors;
}

/**
 * The class tokens a selector uses. Attribute selectors and strings are not
 * class tokens; only .name compounds are.
 */
export function classTokens(selector) {
  let visible = "";
  let brackets = 0;
  let quote = null;
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "\\") {
      visible += character + (selector[index + 1] ?? "");
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "[") {
      brackets += 1;
      continue;
    }
    if (character === "]") {
      brackets = Math.max(0, brackets - 1);
      continue;
    }
    if (brackets > 0) continue;
    visible += character;
  }
  const tokens = [];
  for (const match of visible.matchAll(/\.(-?[_a-zA-Z][-_a-zA-Z0-9]*)/g)) tokens.push(match[1]);
  return tokens;
}

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

/**
 * Build the class-usage index from source texts. A token is core-used when it
 * occurs as a whole word (a run of [A-Za-z0-9_-] with non-word neighbours), or
 * when a source builds names dynamically with a leading part of it (a prefix
 * ending at a hyphen) followed by a template substitution or by string
 * concatenation.
 */
export function usageFromSources(sources) {
  const words = new Map();
  const dynamicPrefixes = new Map();
  for (const { module, text } of sources) {
    for (const word of text.split(/[^A-Za-z0-9_-]+/)) {
      if (word && !words.has(word)) words.set(word, module);
    }
    for (const match of text.matchAll(/([A-Za-z0-9_-]+)-\$\{/g)) {
      const prefix = match[1] + "-";
      if (!dynamicPrefixes.has(prefix)) dynamicPrefixes.set(prefix, module);
    }
    for (const match of text.matchAll(/(["'\x60])([A-Za-z0-9_-]+)-\1\s*\+/g)) {
      const prefix = match[2] + "-";
      if (!dynamicPrefixes.has(prefix)) dynamicPrefixes.set(prefix, module);
    }
  }
  return {
    words,
    dynamicPrefixes,
    isCoreUsed(token) {
      if (words.has(token)) return true;
      for (const prefix of dynamicPrefixes.keys()) {
        if (token.startsWith(prefix)) return true;
      }
      return false;
    },
    moduleFor(token) {
      const word = words.get(token);
      if (word !== undefined) return word;
      for (const [prefix, module] of dynamicPrefixes) {
        if (token.startsWith(prefix)) return module;
      }
      return undefined;
    },
  };
}

/** The class-usage index of the self-hosted bundle: its modules plus index.html. */
export function collectCoreUsage({ root = repoRoot, modules }) {
  const sources = [];
  for (const module of [...modules].sort()) {
    if (module === CORE_GLOBALS_PATH) continue;
    if (!/\.(?:ts|tsx|js|mjs|css)$/.test(module)) continue;
    sources.push({ module, text: readFileSync(root + module, "utf8") });
  }
  sources.push({ module: "selfhost/index.html", text: readFileSync(root + "selfhost/index.html", "utf8") });
  return usageFromSources(sources);
}

/** The subject of a selector: the rightmost compound (its last simple selector group). */
export function rightmostCompound(selector) {
  let start = 0;
  let parentheses = 0;
  let brackets = 0;
  let quote = null;
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (quote) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = null;
      continue;
    }
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === "(") parentheses += 1;
    else if (character === ")") parentheses = Math.max(0, parentheses - 1);
    else if (character === "[") brackets += 1;
    else if (character === "]") brackets = Math.max(0, brackets - 1);
    else if (
      parentheses === 0 &&
      brackets === 0 &&
      (character === " " || character === "\t" || character === "\n" || character === ">" || character === "+" || character === "~")
    ) {
      start = index + 1;
    }
  }
  return selector.slice(start).trim();
}

/** A selector is platform when it has a class token that is not core-used. */
export function selectorIsPlatform(selector, usage) {
  const tokens = classTokens(selector);
  if (!tokens.length) return false;
  return tokens.some((token) => !usage.isCoreUsed(token));
}

/** A rule is platform when every selector in its list is platform. */
export function ruleIsPlatform(rule, usage) {
  const selectors = splitSelectorList(rule.selector);
  return selectors.length > 0 && selectors.every((selector) => selectorIsPlatform(selector, usage));
}

/** The style rules reachable inside an at-rule (nested group at-rules included). */
export function styleRulesInside(atRule) {
  const rules = [];
  if (atRule.nodes) atRule.walkRules((rule) => rules.push(rule));
  return rules;
}

/** Classify one node. */
export function nodeIsPlatform(node, usage) {
  if (node.type === "rule") return ruleIsPlatform(node, usage);
  if (node.type !== "atrule") return false;
  if (!GROUP_AT_RULES.has(node.name.toLowerCase())) return false;
  const rules = styleRulesInside(node);
  if (!rules.length) return false;
  return rules.every((rule) => ruleIsPlatform(rule, usage));
}

/* ------------------------------------------------------------------ */
/* Partition                                                           */
/* ------------------------------------------------------------------ */

/** A group at-rule holding both core and platform style rules. */
function isMixedAtRule(node, usage) {
  if (node.type !== "atrule" || !GROUP_AT_RULES.has(node.name.toLowerCase())) return false;
  const rules = styleRulesInside(node);
  if (!rules.length) return false;
  const platformRules = rules.filter((rule) => ruleIsPlatform(rule, usage));
  return platformRules.length > 0 && platformRules.length < rules.length;
}

/** How many style rules a moved node carries (a rule, or all rules of an at-rule). */
function movedRuleCount(node) {
  if (node.type === "rule") return 1;
  if (node.type === "atrule") return styleRulesInside(node).length;
  return 0;
}

/**
 * Assign a container's direct children to core or platform. Comments travel
 * with the node they precede; section headers always stay core.
 */
function childAssignments(container, usage) {
  const assignments = [];
  let pendingComments = [];
  const flush = (destination) => {
    for (const comment of pendingComments) assignments.push({ destination, node: comment });
    pendingComments = [];
  };
  for (const node of container.nodes ?? []) {
    if (node.type === "comment") {
      if (isSectionHeaderComment(node)) {
        flush("core");
        assignments.push({ destination: "core", node });
      } else {
        pendingComments.push(node);
      }
      continue;
    }
    const platform = nodeIsPlatform(node, usage);
    flush(platform ? "platform" : "core");
    assignments.push({ destination: platform ? "platform" : "core", node });
  }
  flush("core");
  return assignments;
}

/**
 * The maximal runs of consecutive platform nodes among a container's direct
 * children. A mixed group at-rule is not one run: it stays in the core text
 * and its own platform children become inner runs, each with an anchor inside
 * the at-rule body. Recursion handles a mixed at-rule nested in a mixed one.
 */
function collectRuns(container, usage, runs, depth) {
  let run = null;
  const flush = () => {
    if (!run) return;
    run.depth = depth;
    runs.push(run);
    run = null;
  };
  for (const { destination, node } of childAssignments(container, usage)) {
    if (destination === "platform") {
      const start = node.source.start.offset;
      const end = node.source.end.offset;
      if (run) {
        run.end = end;
        run.nodes.push(node);
      } else {
        run = { start, end, line: node.source.start.line, nodes: [node] };
      }
      continue;
    }
    flush();
    if (isMixedAtRule(node, usage)) collectRuns(node, usage, runs, depth + 1);
  }
  flush();
}

/**
 * Assign the stylesheet's style rules to core or platform and find the runs of
 * consecutive platform nodes: top-level runs and inner runs that sit inside a
 * mixed at-rule, in file order.
 */
export function analyzeComposed(composedText, usage) {
  const root = postcss.parse(composedText);
  const runs = [];
  collectRuns(root, usage, runs, 0);

  const stats = {
    topLevelRules: 0,
    coreRules: 0,
    platformRules: 0,
    coreAtRules: 0,
    platformAtRules: 0,
    blocks: runs.length,
    innerAnchors: 0,
    nestedPlatformRules: 0,
    mixedAtRules: [],
  };

  let candidateRules = 0;
  for (const node of root.nodes) {
    if (node.type === "rule") {
      stats.topLevelRules += 1;
      candidateRules += 1;
      continue;
    }
    if (node.type !== "atrule" || !GROUP_AT_RULES.has(node.name.toLowerCase())) continue;
    const rules = styleRulesInside(node);
    if (!rules.length) {
      stats.coreAtRules += 1;
      continue;
    }
    candidateRules += rules.length;
    if (rules.every((rule) => ruleIsPlatform(rule, usage))) stats.platformAtRules += 1;
    else stats.coreAtRules += 1;
  }

  for (const run of runs) {
    let count = 0;
    for (const node of run.nodes) count += movedRuleCount(node);
    stats.platformRules += count;
    if (run.depth > 0) {
      stats.innerAnchors += 1;
      stats.nestedPlatformRules += count;
    }
  }
  stats.coreRules = candidateRules - stats.platformRules;

  root.walkAtRules((node) => {
    if (!isMixedAtRule(node, usage)) return;
    const rules = styleRulesInside(node);
    stats.mixedAtRules.push({
      startLine: node.source.start.line,
      endLine: node.source.end.line,
      lines: node.source.end.line - node.source.start.line + 1,
      rules: rules.length,
      platformRules: rules.filter((rule) => ruleIsPlatform(rule, usage)).length,
    });
  });

  return { root, runs, stats };
}

/**
 * Split a composed stylesheet into the core text (with one anchor where each
 * run of platform nodes used to be, at the top level or inside a mixed at-rule)
 * and the platform text (one block per run, in file order).
 */
export function splitGlobals(composedText, usage) {
  const { runs, stats } = analyzeComposed(composedText, usage);
  const blocks = [];
  const pieces = [];
  let cursor = 0;
  for (const [index, run] of runs.entries()) {
    if (run.start < cursor) throw new Error("overlapping platform runs at byte " + run.start);
    const id = "p" + String(index + 1).padStart(3, "0");
    pieces.push(composedText.slice(cursor, run.start));
    pieces.push("/* @platform-anchor " + id + " */");
    cursor = run.end;
    blocks.push({ id, content: composedText.slice(run.start, run.end) });
  }
  pieces.push(composedText.slice(cursor));
  return {
    coreText: pieces.join(""),
    platformText: serializePlatformBlocks(blocks),
    blocks,
    stats: { ...stats, blocks: blocks.length },
  };
}

/* ------------------------------------------------------------------ */
/* Files and check                                                     */
/* ------------------------------------------------------------------ */

/** The two source stylesheets (the platform file may not exist yet). */
export function readGlobalsSources(root = repoRoot) {
  const coreText = readFileSync(root + CORE_GLOBALS_PATH, "utf8");
  const platformFile = root + PLATFORM_GLOBALS_PATH;
  const platformText = existsSync(platformFile) ? readFileSync(platformFile, "utf8") : "";
  return { coreText, platformText };
}

/** Write the composed hosted stylesheet; returns its text and path. */
export function writeHostedGlobals(root = repoRoot) {
  const { coreText, platformText } = readGlobalsSources(root);
  const composed = composeGlobals(coreText, platformText);
  const target = root + HOSTED_GLOBALS_PATH;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, composed);
  return { composed, target };
}

/**
 * The split is consistent when
 *  (i) no rule in the core stylesheet is platform-only (at the top level or
 *      inside an at-rule body),
 *  (ii) no rule in a platform block is core-used,
 *  (iii) every anchor has exactly one block and every block an anchor.
 * Returns the problems (empty when consistent) and the measured numbers.
 */
export function checkSplit({ root = repoRoot, modules }) {
  const problems = [];
  const usage = collectCoreUsage({ root, modules });
  const { coreText, platformText } = readGlobalsSources(root);
  const anchors = parseAnchors(coreText);
  const blocks = parsePlatformBlocks(platformText);

  const seenAnchors = new Set();
  for (const anchor of anchors) {
    if (seenAnchors.has(anchor.id)) {
      problems.push("core: duplicate @platform-anchor " + anchor.id + " at line " + anchor.line);
    }
    seenAnchors.add(anchor.id);
    if (!blocks.has(anchor.id)) {
      problems.push("core: @platform-anchor " + anchor.id + " (line " + anchor.line + ") has no @platform-block");
    }
  }
  for (const id of blocks.keys()) {
    if (!seenAnchors.has(id)) {
      problems.push("platform: @platform-block " + id + " has no @platform-anchor in the core stylesheet");
    }
  }

  /* (i) platform-only rules left anywhere in the core stylesheet, including
     inside an at-rule body. Every one of them has to move into a platform
     block; when the enclosing at-rule is core, the core text keeps an inner
     @platform-anchor where the rule was. */
  const coreRoot = postcss.parse(coreText);
  coreRoot.walkRules((rule) => {
    if (!ruleIsPlatform(rule, usage)) return;
    const parent = rule.parent;
    const inside =
      parent && parent.type === "atrule" ? " (inside @" + parent.name + " " + (parent.params ?? "") + ")" : "";
    problems.push(
      'core: rule "' +
        rule.selector +
        '" at line ' +
        rule.source.start.line +
        inside +
        " is platform-only (move it into a platform block)",
    );
  });

  /* (ii) rules in a platform block that a core module now uses */
  for (const [id, content] of blocks) {
    let blockRoot;
    try {
      blockRoot = postcss.parse(content);
    } catch (error) {
      problems.push("platform: block " + id + " is not parseable CSS: " + error.message);
      continue;
    }
    blockRoot.walkRules((rule) => {
      for (const selector of splitSelectorList(rule.selector)) {
        if (selectorIsPlatform(selector, usage)) continue;
        const token = classTokens(selector).find((candidate) => usage.isCoreUsed(candidate));
        const usedBy = token ? usage.moduleFor(token) : undefined;
        problems.push(
          "platform: block " +
            id +
            ' selector "' +
            selector +
            '" is core-used' +
            (usedBy ? ' (class "' + token + '" used by ' + usedBy + ")" : " (no class token)"),
        );
      }
    });
  }

  const coreLineCount = coreText.split("\n").length - (coreText.endsWith("\n") ? 1 : 0);
  const platformLineCount = platformText.split("\n").length - (platformText.endsWith("\n") ? 1 : 0);
  const platformRules = [...blocks.values()].reduce((total, content) => {
    let count = 0;
    try {
      postcss.parse(content).walkRules(() => {
        count += 1;
      });
    } catch {
      // reported above
    }
    return total + count;
  }, 0);
  return {
    problems,
    numbers: {
      anchors: anchors.length,
      blocks: blocks.size,
      coreLines: coreLineCount,
      platformLines: platformLineCount,
      platformRules,
    },
  };
}
