#!/usr/bin/env node
// Checks that relative links in Markdown files point to files or directories that exist.
// Usage: node scripts/check-doc-links.mjs [root]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", ".next"]);
const LINK_PATTERN = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

export function listMarkdownFiles(root) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) {
          walk(join(dir, entry.name));
        }
      } else if (entry.name.endsWith(".md")) {
        files.push(join(dir, entry.name));
      }
    }
  };
  walk(root);
  return files.sort();
}

function isExternal(target) {
  return /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("//");
}

function stripFencedCode(text) {
  return text.replace(/```[\s\S]*?```/g, "");
}

function safeDecode(value) {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

export function findBrokenLinks(root) {
  const base = resolve(root);
  const broken = [];
  for (const file of listMarkdownFiles(base)) {
    const text = stripFencedCode(readFileSync(file, "utf8"));
    for (const match of text.matchAll(LINK_PATTERN)) {
      const raw = match[1];
      if (isExternal(raw) || raw.startsWith("#")) {
        continue;
      }
      const target = safeDecode(raw.split("#")[0].split("?")[0]);
      if (target === "") {
        continue;
      }
      const resolved = target.startsWith("/") ? join(base, target) : resolve(dirname(file), target);
      if (!existsSync(resolved)) {
        broken.push({ file: relative(base, file), target: raw });
      }
    }
  }
  return broken;
}

function main() {
  const root = process.argv[2] ?? ".";
  const broken = findBrokenLinks(root);
  if (broken.length === 0) {
    console.log("All relative Markdown links resolve.");
    return;
  }
  for (const item of broken) {
    console.error(`${item.file}: broken link -> ${item.target}`);
  }
  console.error(`${broken.length} broken link(s)`);
  process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
