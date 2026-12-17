#!/usr/bin/env node
// Heuristic checks for risky changes in a pull request.
// CI usage: BASE_SHA=<sha> HEAD_SHA=<sha> AUTHOR_ASSOCIATION=<association> node scripts/pr-guard.mjs
// These checks are a safety net, not a substitute for reading the diff.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const BLOCKED_EXTENSIONS = [
  ".exe", ".dll", ".so", ".dylib", ".bin", ".msi", ".dmg", ".apk", ".jar", ".class",
  ".bat", ".cmd", ".scr", ".vbs", ".ps1",
  ".zip", ".tar", ".gz", ".tgz", ".7z", ".rar", ".wasm",
];

const SENSITIVE_PATHS = [
  /^\.github\//,
  /^scripts\//,
  /(^|\/)package\.json$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)Cargo\.(toml|lock)$/,
  /(^|\/)Dockerfile/,
  /^rust-toolchain\.toml$/,
  /^\.cargo\//,
  /(^|\/)build\.rs$/,
];

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER"]);
const SELF_EXEMPT = new Set(["scripts/pr-guard.mjs", "scripts/pr-guard.test.mjs", "docs/PR_SECURITY.md"]);
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;

const isMarkdown = (p) => p.toLowerCase().endsWith(".md");
const isJs = (p) => /\.(js|mjs|cjs|jsx|ts|tsx)$/.test(p);
const isWorkflow = (p) => /^\.github\/workflows\//.test(p);
const isPackageJson = (p) => /(^|\/)package\.json$/.test(p);
const isPackageLock = (p) => /(^|\/)package-lock\.json$/.test(p);
const isCargoToml = (p) => /(^|\/)Cargo\.toml$/.test(p);
const isCargoLock = (p) => /(^|\/)Cargo\.lock$/.test(p);
const notLock = (p) => !isPackageLock(p) && !isCargoLock(p);

const RULES = [
  {
    id: "pipe-to-shell",
    severity: "high",
    message: "Downloads content and pipes it into a shell",
    test: (l) => /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/.test(l),
  },
  {
    id: "base64-to-shell",
    severity: "high",
    message: "Decodes base64 data and runs it",
    test: (l) => /base64\s+(-d|--decode)[^\n]*\|\s*(sudo\s+)?(ba|z)?sh\b/.test(l),
  },
  {
    id: "exfil-endpoint",
    severity: "high",
    message: "References a known data-collection or paste endpoint",
    test: (l) =>
      /(webhook\.site|discord(app)?\.com\/api\/webhooks|pastebin\.com|transfer\.sh|requestbin|oastify\.com|interact\.sh|ngrok(-free)?\.(io|app|dev)|pipedream\.net)/i.test(l),
  },
  {
    id: "crypto-miner",
    severity: "high",
    message: "Looks like cryptocurrency mining",
    test: (l) => /(xmrig|stratum\+tcp|cryptonight|minergate|coinhive)/i.test(l),
  },
  {
    id: "credential-files",
    severity: "high",
    message: "Reads credential or key files",
    test: (l) => /(\.ssh\/id_|\.aws\/credentials|\/etc\/passwd|\.config\/solana\/id\.json)/.test(l),
  },
  {
    id: "install-script",
    severity: "high",
    message: "Adds an npm lifecycle script that runs automatically on install",
    appliesTo: isPackageJson,
    test: (l) => /"(preinstall|install|postinstall|prepare|prepack|postpack|prepublishOnly)"\s*:/.test(l),
  },
  {
    id: "url-dependency",
    severity: "high",
    message: "Adds a dependency installed from a git or tarball URL",
    appliesTo: isPackageJson,
    test: (l) =>
      !/"(url|repository|homepage)"\s*:/.test(l) &&
      /"[^"]+"\s*:\s*"(git\+|git:\/\/|github:|https?:\/\/[^"]*\.(tgz|tar\.gz))/.test(l),
  },
  {
    id: "lockfile-resolved",
    severity: "high",
    message: "Lockfile resolves a package from somewhere other than the npm registry",
    appliesTo: isPackageLock,
    test: (l) => /"resolved"\s*:/.test(l) && !/registry\.npmjs\.org/.test(l),
  },
  {
    id: "pull-request-target",
    severity: "high",
    message: "Uses pull_request_target, which runs with elevated permissions",
    appliesTo: isWorkflow,
    test: (l) => /\bpull_request_target\b/.test(l),
  },
  {
    id: "write-all-permissions",
    severity: "high",
    message: "Grants write-all permissions to a workflow",
    appliesTo: isWorkflow,
    test: (l) => /permissions:\s*write-all/.test(l),
  },
  {
    id: "checkout-pr-head",
    severity: "high",
    message: "Checks out the pull request head, which can run untrusted code",
    appliesTo: isWorkflow,
    test: (l) => /ref:\s*\$\{\{\s*github\.(event\.pull_request\.head|head_ref)/.test(l),
  },
  {
    id: "workflow-secrets",
    severity: "medium",
    message: "A workflow uses repository secrets",
    appliesTo: isWorkflow,
    test: (l) => /\$\{\{\s*secrets\./.test(l),
  },
  {
    id: "cargo-git-dependency",
    severity: "medium",
    message: "Adds a Cargo dependency from a git repository",
    appliesTo: isCargoToml,
    test: (l) => /\bgit\s*=\s*"/.test(l),
  },
  {
    id: "cargo-patch",
    severity: "medium",
    message: "Adds a Cargo [patch] section that can replace dependencies",
    appliesTo: isCargoToml,
    test: (l) => /^\s*\[patch/.test(l),
  },
  {
    id: "cargo-git-source",
    severity: "medium",
    message: "Cargo.lock resolves a package from a git source",
    appliesTo: isCargoLock,
    test: (l) => /source\s*=\s*"git\+/.test(l),
  },
  {
    id: "dynamic-eval",
    severity: "medium",
    message: "Uses eval or new Function",
    appliesTo: isJs,
    test: (l) => /\b(eval|new Function)\s*\(/.test(l),
  },
  {
    id: "child-process",
    severity: "medium",
    message: "Runs child processes",
    appliesTo: isJs,
    test: (l) => /(require\(\s*["']child_process["']\s*\)|from\s+["'](node:)?child_process["'])/.test(l),
  },
  {
    id: "long-encoded-blob",
    severity: "medium",
    message: "Contains a very long encoded string, which can hide code",
    appliesTo: notLock,
    test: (l) => /[A-Za-z0-9+\/]{300,}={0,2}/.test(l),
  },
];

export function isBlockedBinary(path) {
  const lower = path.toLowerCase();
  return BLOCKED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function isSensitive(path) {
  return SENSITIVE_PATHS.some((pattern) => pattern.test(path));
}

export function scanLine(path, text) {
  const findings = [];
  if (BIDI.test(text)) {
    findings.push({
      rule: "bidi-control",
      severity: "high",
      message: "Contains hidden bidirectional text control characters",
    });
  }
  if (isMarkdown(path) || SELF_EXEMPT.has(path)) {
    return findings;
  }
  for (const rule of RULES) {
    if (rule.appliesTo && !rule.appliesTo(path)) {
      continue;
    }
    if (rule.test(text)) {
      findings.push({ rule: rule.id, severity: rule.severity, message: rule.message });
    }
  }
  return findings;
}

export function parseAddedLines(diff) {
  const added = new Map();
  let file = null;
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      const target = raw.slice(4);
      file = target === "/dev/null" ? null : target.replace(/^b\//, "");
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      line = Number(hunk[1]);
      continue;
    }
    if (file === null) {
      continue;
    }
    if (raw.startsWith("+")) {
      if (!added.has(file)) {
        added.set(file, []);
      }
      added.get(file).push({ line, text: raw.slice(1) });
      line += 1;
    } else if (raw.startsWith(" ")) {
      line += 1;
    }
  }
  return added;
}

export function analyze({ changes, added, trusted }) {
  const findings = [];
  const push = (finding) => {
    if (trusted && finding.severity === "high") {
      findings.push({
        ...finding,
        severity: "medium",
        message: `${finding.message} (author is a maintainer, so this is a warning)`,
      });
    } else {
      findings.push(finding);
    }
  };

  for (const { status, path } of changes) {
    if (status === "D") {
      continue;
    }
    if (isBlockedBinary(path)) {
      push({
        rule: "blocked-file-type",
        severity: "high",
        path,
        line: null,
        message: "Adds or changes a binary, archive or executable file",
      });
    }
    if (isSensitive(path)) {
      findings.push({
        rule: "sensitive-path",
        severity: "medium",
        path,
        line: null,
        message: "Changes CI, build, dependency or script configuration; review this file line by line",
      });
    }
  }

  for (const [path, lines] of added) {
    for (const { line, text } of lines) {
      for (const finding of scanLine(path, text)) {
        push({ ...finding, path, line });
      }
    }
  }
  return findings;
}

function git(args) {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
}

function escapeAnnotation(value) {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function report(findings) {
  for (const f of findings) {
    const level = f.severity === "high" ? "error" : "warning";
    const location = f.path ? ` file=${f.path}${f.line ? `,line=${f.line}` : ""}` : "";
    console.log(`::${level}${location}::${escapeAnnotation(`[${f.rule}] ${f.message}`)}`);
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const lines = ["## PR guard", ""];
    if (findings.length === 0) {
      lines.push("No risky changes detected.");
    } else {
      lines.push("| Severity | Rule | Location | Message |", "| --- | --- | --- | --- |");
      for (const f of findings) {
        const where = f.path ? `${f.path}${f.line ? `:${f.line}` : ""}` : "";
        lines.push(`| ${f.severity} | ${f.rule} | ${where} | ${f.message} |`);
      }
    }
    appendFileSync(summaryPath, `${lines.join("\n")}\n`);
  }
}

function main() {
  const base = process.env.BASE_SHA;
  const head = process.env.HEAD_SHA;
  if (!base || !head) {
    console.error("BASE_SHA and HEAD_SHA are required");
    process.exit(2);
  }
  const range = `${base}...${head}`;

  const changes = git(["diff", "--name-status", "-M", "--no-color", range])
    .split("\n")
    .filter(Boolean)
    .map((row) => {
      const parts = row.split("\t");
      return { status: parts[0][0], path: parts[parts.length - 1] };
    });
  const added = parseAddedLines(git(["diff", "--unified=0", "--no-color", "-M", range]));
  const trusted = TRUSTED_ASSOCIATIONS.has(process.env.AUTHOR_ASSOCIATION ?? "");

  const findings = analyze({ changes, added, trusted });
  report(findings);

  const high = findings.filter((f) => f.severity === "high").length;
  if (high > 0) {
    console.error(`${high} high-severity finding(s). A maintainer must review this pull request by hand.`);
    process.exit(1);
  }
  console.log(`PR guard finished with ${findings.length} warning(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
