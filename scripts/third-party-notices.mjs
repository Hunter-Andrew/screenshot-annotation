// Generates the third-party notices shipped in the app (Microsoft Store ticket 10), from the lockfiles:
// the npm packages bundled into the UI (package-lock.json: not dev, optional or peer) and the Rust crates
// linked into the Windows exe (`cargo metadata` for x86_64-pc-windows-msvc: normal dependencies, not build
// scripts, dev-dependencies or proc-macros). Each package's own licence files are copied; packages with
// identical texts are listed together under one copy. A crate that publishes no licence file gets the
// standard SPDX text from scripts/licenses/.
//
// Every package must carry a licence on ALLOWED (for "A OR B", one of them; for "A AND B", both), or the
// script fails, so a dependency with an unexpected licence cannot slip into a release.
//
//   node scripts/third-party-notices.mjs          write src/settings/third-party-notices.txt
//   node scripts/third-party-notices.mjs --check  fail if that file is out of date (CI)

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(root, "src", "settings", "third-party-notices.txt");
const FALLBACKS = join(root, "scripts", "licenses");

/** Licences that may ship in the app. MPL-2.0 is file-level copyleft: notices plus the source, which crates.io keeps. */
export const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "Apache-2.0 WITH LLVM-exception",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "ISC",
  "Zlib",
  "Unicode-3.0",
  "Unicode-DFS-2016",
  "MPL-2.0",
  "BSL-1.0",
  "CC0-1.0",
  "Unlicense",
]);

/**
 * Whether an SPDX expression is allowed. Handles OR, AND, WITH, parentheses, and the old "/" separator
 * (which meant OR).
 */
export function isAllowed(expression) {
  if (!expression) return false;
  const tokens = expression
    .replace(/\s*\/\s*/g, " OR ")
    .replace(/([()])/g, " $1 ")
    .trim()
    .split(/\s+/);
  let i = 0;
  const atom = () => {
    if (tokens[i] === "(") {
      i++;
      const value = or();
      i++; // ")"
      return value;
    }
    let id = tokens[i++];
    if (tokens[i] === "WITH") {
      id = `${id} WITH ${tokens[i + 1]}`;
      i += 2;
    }
    return ALLOWED.has(id);
  };
  const and = () => {
    let value = atom();
    while (tokens[i] === "AND") {
      i++;
      value = atom() && value;
    }
    return value;
  };
  const or = () => {
    let value = and();
    while (tokens[i] === "OR") {
      i++;
      value = or() || value;
    }
    return value;
  };
  const result = or();
  return result && i === tokens.length;
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;

/**
 * The licence texts in `dir`, in file-name order, with line endings made LF. A package offered under a
 * choice of licences ("MIT OR Apache-2.0") is used under one of them, so when its files are split per
 * licence (LICENSE-MIT, LICENSE-APACHE, ...) only the chosen licence's files are kept: MIT if offered,
 * otherwise the first offered licence with a file of its own.
 */
function licenceTexts(dir, expression = "") {
  if (!existsSync(dir)) return [];
  let names = readdirSync(dir).filter((name) => LICENSE_FILE.test(name)).sort();
  const offered = topLevelChoices(expression);
  if (offered.length > 1) {
    const choice = [...offered.filter((id) => id === "MIT"), ...offered].find((id) => names.some((n) => fileIsFor(n, id)));
    if (choice) names = names.filter((n) => fileIsFor(n, choice) || (choice === "Apache-2.0" && /^notice/i.test(n)));
  }
  return names.map((name) => readFileSync(join(dir, name), "utf8").replace(/\r\n?/g, "\n").trim());
}

/** The licences of an expression's top-level OR (none for a single licence or an AND). */
function topLevelChoices(expression) {
  const normalized = expression.replace(/\s*\/\s*/g, " OR ").trim();
  if (normalized.includes("(") || /\bAND\b/.test(normalized)) return [];
  const ids = normalized.split(/\s+OR\s+/);
  return ids.length > 1 ? ids : [];
}

/** Whether a licence file's name says it is for licence `id` (LICENSE-MIT, LICENSE-APACHE, COPYING.ZLIB, ...). */
function fileIsFor(name, id) {
  const tag = { "Apache-2.0": "apache", "BSD-2-Clause": "bsd", "BSD-3-Clause": "bsd", "Unlicense": "unlicense" }[id] ?? id.toLowerCase();
  return name.toLowerCase().includes(tag);
}

/** The standard SPDX texts for a crate without licence files: the first id of the expression we have a copy of. */
function fallbackTexts(expression, holders) {
  const ids = expression.replace(/[()]/g, " ").split(/\s+|\//).filter((t) => t && !["OR", "AND", "WITH"].includes(t));
  for (const id of ids) {
    const file = join(FALLBACKS, `${id}.txt`);
    if (existsSync(file)) {
      const text = readFileSync(file, "utf8").replace(/\r\n?/g, "\n").trim();
      return [text.replace(/Copyright \(c\) <year> <[^>]+>\.?/i, `Copyright (c) ${holders}`)];
    }
  }
  return [];
}

function npmPackages() {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const packages = [];
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key || entry.dev || entry.optional || entry.devOptional || entry.peer) continue;
    const name = key.replace(/^.*node_modules\//, "");
    packages.push({ name, version: entry.version, license: entry.license, texts: licenceTexts(join(root, key), entry.license) });
  }
  return packages;
}

function rustPackages() {
  const json = execFileSync(
    "cargo",
    ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-msvc"],
    { cwd: join(root, "src-tauri"), encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const meta = JSON.parse(json);
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const stack = [meta.resolve.root];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps) {
      if (dep.dep_kinds.some((k) => k.kind === null)) stack.push(dep.pkg);
    }
  }
  seen.delete(meta.resolve.root);
  const packages = [];
  for (const id of seen) {
    const p = byId.get(id);
    if (p.targets.every((t) => t.kind.includes("proc-macro"))) continue; // runs at compile time, not shipped
    const holders = p.authors?.length ? p.authors.map((a) => a.replace(/\s*<[^>]*>/, "")).join(", ") : `the ${p.name} authors`;
    let texts = licenceTexts(dirname(p.manifest_path), p.license ?? "");
    let note;
    if (!texts.length && p.license) {
      texts = fallbackTexts(p.license, holders);
      note = "The published crate has no licence file; this is the standard text of its licence.";
    }
    packages.push({ name: p.name, version: p.version, license: p.license, texts, note });
  }
  return packages;
}

export function render(packages) {
  const groups = new Map();
  for (const p of packages) {
    // Copies of one licence that differ only in spacing or line wrapping are the same text.
    const key = [p.note ?? "", ...p.texts].join("\n\n----\n\n").replace(/\s+/g, " ");
    if (!groups.has(key)) groups.set(key, { note: p.note, texts: p.texts, members: [] });
    groups.get(key).members.push(p);
  }
  const sorted = [...groups.values()]
    .map((g) => ({ ...g, members: g.members.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)) }))
    .sort((a, b) => a.members[0].name.localeCompare(b.members[0].name));
  const rule = "=".repeat(78);
  const lines = [
    "THIRD-PARTY NOTICES",
    "",
    "Sigil (Screenshot Annotation) includes the open-source software listed below. Each entry names the",
    "packages, their versions and licences, followed by the licence text they are distributed under.",
    "The source of every package is available from npm (npmjs.com) or crates.io.",
    "",
    "This file is generated by scripts/third-party-notices.mjs; do not edit it by hand.",
  ];
  for (const group of sorted) {
    lines.push("", rule, "");
    for (const m of group.members) lines.push(`${m.name} ${m.version} (${m.license})`);
    if (group.note) lines.push("", group.note);
    for (const text of group.texts) lines.push("", text);
  }
  return lines.join("\n") + "\n";
}

function main() {
  const check = process.argv.includes("--check");
  const packages = [...npmPackages(), ...rustPackages()];
  const problems = [];
  for (const p of packages) {
    if (!isAllowed(p.license)) problems.push(`${p.name} ${p.version}: licence "${p.license ?? "none"}" is not allowed`);
    else if (!p.texts.length) problems.push(`${p.name} ${p.version}: no licence text found (add scripts/licenses/<SPDX id>.txt)`);
  }
  if (problems.length) {
    console.error(`Third-party licences need attention:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  const text = render(packages);
  if (check) {
    const current = existsSync(OUTPUT) ? readFileSync(OUTPUT, "utf8").replace(/\r\n?/g, "\n") : "";
    if (current !== text) {
      console.error("src/settings/third-party-notices.txt is out of date: run `npm run notices` and commit the result.");
      process.exit(1);
    }
    console.log(`Third-party notices are up to date (${packages.length} packages).`);
    return;
  }
  writeFileSync(OUTPUT, text);
  console.log(`Wrote ${OUTPUT} (${packages.length} packages).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
