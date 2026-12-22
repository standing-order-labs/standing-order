#!/usr/bin/env node
// Heuristic checks for risky changes in a pull request.
// CI usage: BASE_SHA=<sha> HEAD_SHA=<sha> AUTHOR_ASSOCIATION=<association> node scripts/pr-guard.mjs
// These checks are a safety net, not a substitute for reading the diff.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const BLOCKED_EXTENSIONS = [
  ".exe", ".dll", ".so", ".dylib", ".bin", ".msi", ".dmg", ".apk", ".jar", ".class", ".node", ".o", ".pyc",
  ".bat", ".cmd", ".scr", ".vbs", ".ps1", ".hta", ".lnk", ".deb", ".rpm", ".appimage",
  ".zip", ".tar", ".gz", ".tgz", ".7z", ".rar", ".xz", ".bz2", ".zst", ".wasm",
];

const SENSITIVE_PATHS = [
  /^\.github\//,
  /^scripts\//,
  /(^|\/)package\.json$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)Cargo\.(toml|lock)$/,
  /(^|\/)Dockerfile/,
  /(^|\/)Makefile$/,
  /^rust-toolchain(\.toml)?$/,
  /(^|\/)\.cargo\//,
  /(^|\/)build\.rs$/,
  /(^|\/)(\.npmrc|\.yarnrc(\.yml)?|\.pnpmfile\.cjs|binding\.gyp)$/,
  /(^|\/)\.git(attributes|modules)$/,
  /(^|\/)\.(husky|vscode|devcontainer)\//,
];

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER"]);
// These files contain the patterns they look for, so content rules cannot apply to them.
// To stop them being used as a hiding place, outside changes to them fail the check.
const SELF_EXEMPT = new Set(["scripts/pr-guard.mjs", "scripts/pr-guard.test.mjs"]);
const BIDI = /[\u202A-\u202E\u2066-\u2069]/;
// Runs of variation selectors render as nothing and have been used to smuggle encoded payloads.
const INVISIBLE_PAYLOAD = /[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]{4,}/u;
const MAX_REPEATS = 3;
// Long lines are scanned in overlapping pieces, so a crafted line cannot make a pattern run for minutes.
const PIECE = 4000;
const OVERLAP = 1000;
const LONG_LINE = 20000;

const isMarkdown = (p) => p.toLowerCase().endsWith(".md");
const isMedia = (p) => /\.(png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|eot|mp4|webm|pdf)$/i.test(p);
const isJs = (p) => /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx)$/i.test(p);
const isRust = (p) => /\.rs$/.test(p);
const isWorkflow = (p) => /^\.github\/(workflows|actions)\//.test(p) || /(^|\/)action\.ya?ml$/.test(p);
const isPackageJson = (p) => /(^|\/)package\.json$/.test(p);
const isPackageLock = (p) => /(^|\/)(package-lock|npm-shrinkwrap)\.json$/.test(p);
const isCargoToml = (p) => /(^|\/)Cargo\.toml$/.test(p);
const isCargoLock = (p) => /(^|\/)Cargo\.lock$/.test(p);
const isNpmrc = (p) => /(^|\/)\.npmrc$/.test(p);
const isVscodeTasks = (p) => /(^|\/)\.vscode\/tasks\.json$/.test(p);
const notLock = (p) => !isPackageLock(p) && !isCargoLock(p);

// A shell or interpreter that reads its program from a pipe, with an optional path, sudo or env prefix.
const PREFIX = String.raw`(?:(?:sudo|env|exec|nohup)\s+(?:-\S+\s+)*)*(?:\/\S*\/)?`;
const PIPED_SHELL = String.raw`\|\s*${PREFIX}(?:(?:ba|z|da|k)?sh\b(?!\.)|(?:python[\d.]*|node|perl|ruby)(?:\s+-)?\s*(?:$|[;&|"'\x60)]))`;
const SUBSHELL = String.raw`(?:\b(?:ba|z|da|k)?sh\s+(?:-\w+\s+)*|\beval\s+|\bsource\s+|(?:^|[\s;&])\.\s+)["']?(?:\$\(|<\(|\x60)\s*`;
const DECODE = String.raw`(?:\bbase64\s+(?:-\w+\s+)*(?:-d\w*|-D|-\w*d\b|--decode)|\bopenssl\s+(?:enc\s+)?-?base64\b[^|]*\s-d\b|\bxxd\s+(?:-\w+\s+)*-(?:r|p\w*r)\w*)`;
function pieces(text) {
  if (text.length <= PIECE) {
    return [text];
  }
  const result = [];
  for (let start = 0; start < text.length; start += PIECE - OVERLAP) {
    result.push(text.slice(start, start + PIECE));
  }
  return result;
}
const re = (source, flags) => new RegExp(source, flags);

const PIPE_TO_SHELL = re(String.raw`\b(?:curl|wget)\b.*${PIPED_SHELL}`);
const SUBSHELL_DOWNLOAD = re(String.raw`${SUBSHELL}(?:curl|wget)\b`);
const POWERSHELL_DOWNLOAD = /\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b.*\b(iex|invoke-expression)\b|\b(iex|invoke-expression)\b.*\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring)\b/i;
const DECODE_TO_SHELL = re(String.raw`${DECODE}.*${PIPED_SHELL}`);
const SUBSHELL_DECODE = re(String.raw`${SUBSHELL}.*${DECODE}`);
const DOWNLOAD_THEN_RUN = /\b(curl|wget)\b.*(&&|;)\s*(sudo\s+)?((ba|z|da)?sh\s+\S|chmod\s+(\+x|[0-7]*[1357][0-7]*)\s)/;

const DATA_ENDPOINTS = [
  "webhook\\.site", "webhook\\.cool", "discord(app)?\\.com/api/webhooks", "api\\.telegram\\.org/bot",
  "pastebin\\.com", "paste\\.ee", "hastebin\\.com", "termbin\\.com", "transfer\\.sh", "file\\.io", "gofile\\.io", "0x0\\.st",
  "requestbin\\.\\w+", "requestcatcher\\.com", "hookbin\\.com", "beeceptor\\.com", "pipedream\\.net",
  "oastify\\.com", "burpcollaborator\\.net", "interact\\.sh", "oast\\.(fun|pro|live|site|online|me)", "dnslog\\.cn",
  "ngrok(-free)?\\.(io|app|dev)", "trycloudflare\\.com",
];
const EXFIL = re(`(^|[^\\w-])(${DATA_ENDPOINTS.join("|")})(?![\\w-])`, "i");

// eval, Function and string-compiling equivalents. Method names such as page.$eval() are not matched.
const DYNAMIC_CODE = re(
  [
    String.raw`(?<![\w$.])eval\s*(?:\?\.)?\((?!\s*\))`,
    String.raw`=\s*eval\s*(?:[;,)]|$)`,
    String.raw`=>\s*\{\s*\}\s*\)\s*\.constructor\b`,
    String.raw`\b(?:globalThis|window|global)\s*\[[^\]\"'\x60]+\]\s*\(`,
    String.raw`\bset(?:Timeout|Interval)\s*\(\s*(?:[\"'\x60]|atob\b)`,
    String.raw`\b(?:globalThis|window|global|self)\s*(?:\.\s*(?:eval|Function)\b|\[\s*["'\x60](?:eval|Function)["'\x60]\s*\])`,
    String.raw`\(\s*0\s*,\s*eval\s*\)`,
    String.raw`\bnew\s+Function\s*\((?!\s*\))`,
    String.raw`(?<![\w$.])Function\s*\(\s*["'\x60\w]`,
    String.raw`\.constructor\s*\(\s*["'\x60]`,
    String.raw`\bvm\s*\.\s*(?:runIn\w*Context|compileFunction|Script)\b`,
    String.raw`\b(?:import|require)\s*\(\s*(?:["'\x60]data:|atob\b|Buffer\.from\b)`,
  ].join("|"),
);
const DECODER = /\bdata:[^"'`]{0,60};base64|\batob\s*\(|\bBuffer\.from\s*\([^)]*,\s*["'`](base64(url)?|hex)["'`]|\bString\.fromCharCode\b|\bunescape\s*\(/;
// A whole-line comment cannot run. The exclusions are ways to end a comment within the line.
const isJsComment = (l) => /^\s*\/\//.test(l) && !/\*\/|[\r\u2028\u2029]/.test(l);
const REMOTE_FETCH = /(?<![\w$.])fetch\s*\(|\baxios\b|\bhttps?\.(get|request)\s*\(|\bXMLHttpRequest\b/;

const NPM_REGISTRY = "https://registry.npmjs.org/";
const REMOTE_SPEC = /^(git[+:@]|github:|gitlab:|bitbucket:|gist:|ssh:|https?:|[\w.-]+\/[\w.-]+(#.*)?$)/i;
// npm runs these by itself during `npm install`.
const INSTALL_HOOKS = ["preinstall", "install", "postinstall", "preprepare", "prepare", "postprepare", "prepublish", "dependencies"];
// npm runs these by itself only when packing or publishing.
const PUBLISH_HOOKS = ["prepack", "postpack", "prepublishOnly", "publish", "postpublish"];

const hasLockfileProblem = (l) => {
  const value = /"resolved"\s*:\s*"([^"]*)"/.exec(l)?.[1];
  return value === undefined ? /"resolved"\s*:/.test(l) : !isTrustedResolved(value);
};

// npm records workspace packages as links to a folder in this repository, for example "packages/sdk".
function isTrustedResolved(value) {
  return !/\.\.|%2e|\\/i.test(value) && (value.startsWith(NPM_REGISTRY) || /^(apps|packages)\/[\w@./-]+$/.test(value));
}

const RULES = [
  {
    id: "pipe-to-shell",
    severity: "high",
    message: "Downloads content and runs it in a shell",
    test: (l) => PIPE_TO_SHELL.test(l) || SUBSHELL_DOWNLOAD.test(l) || POWERSHELL_DOWNLOAD.test(l),
  },
  {
    id: "base64-to-shell",
    severity: "high",
    message: "Decodes data and runs it",
    test: (l) => DECODE_TO_SHELL.test(l) || SUBSHELL_DECODE.test(l),
  },
  {
    id: "download-then-run",
    severity: "medium",
    message: "Downloads a file and then runs it or makes it executable",
    test: (l) => DOWNLOAD_THEN_RUN.test(l),
  },
  {
    id: "exfil-endpoint",
    severity: "high",
    message: "References a known data-collection or paste endpoint",
    test: (l) => EXFIL.test(l),
  },
  {
    id: "env-exfil",
    severity: "high",
    message: "Sends or encodes the whole environment, which can leak secrets",
    test: (l) =>
      /(^|[\s;&|("'`])(env|printenv|export\s+-p)\s*\|.*\b(curl|wget|nc|ncat|base64|xxd)\b/.test(l) ||
      (/JSON\.stringify\(\s*process\.env\s*[,)]/.test(l) && (REMOTE_FETCH.test(l) || /base64/.test(l))),
  },
  {
    id: "crypto-miner",
    severity: "high",
    message: "Looks like cryptocurrency mining",
    test: (l) => /(xmrig|stratum\+(tcp|ssl)|cryptonight|minergate|coinhive)/i.test(l),
  },
  {
    id: "credential-files",
    severity: "high",
    message: "Reads credential or key files",
    test: (l) =>
      /(\.ssh\/id_|\.aws\/credentials|\/etc\/(passwd|shadow)\b|\.config\/solana\/id\.json|\.config\/(stellar|soroban)\/identity|\.git-credentials|\.docker\/config\.json|(~|\$HOME|\$\{HOME\})\/\.npmrc|\/proc\/(self|\d+)\/environ)/.test(l),
  },
  {
    id: "install-script",
    severity: "high",
    message: "Adds an npm lifecycle script that runs automatically on install",
    appliesTo: isPackageJson,
    test: (l) => re(`"(${INSTALL_HOOKS.filter((h) => h !== "dependencies").join("|")})"\\s*:`).test(l),
  },
  {
    id: "publish-script",
    severity: "medium",
    message: "Adds an npm lifecycle script that runs when the package is packed or published",
    appliesTo: isPackageJson,
    test: (l) => re(`"(${PUBLISH_HOOKS.join("|")})"\\s*:`).test(l),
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
    test: hasLockfileProblem,
  },
  {
    id: "npmrc-registry",
    severity: "high",
    message: "Points npm at a registry other than registry.npmjs.org",
    appliesTo: isNpmrc,
    test: (l) => /^\s*(@[\w.-]+:)?registry\s*=/.test(l) && !/=\s*["']?https:\/\/registry\.npmjs\.org\/?["']?\s*$/.test(l),
  },
  {
    id: "npmrc-scripts",
    severity: "medium",
    message: "Changes how npm runs scripts",
    appliesTo: isNpmrc,
    test: (l) => /^\s*(ignore-scripts\s*=\s*["']?false|script-shell\s*=|node-options\s*=|git\s*=)/.test(l),
  },
  {
    id: "editor-autorun",
    severity: "high",
    message: "Runs a task automatically when the folder is opened in an editor",
    appliesTo: isVscodeTasks,
    test: (l) => /"runOn"\s*:\s*"folderOpen"/.test(l),
  },
  {
    id: "pull-request-target",
    severity: "high",
    message: "Uses pull_request_target, which runs with elevated permissions",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) => /\bpull_request_target\b/.test(l),
  },
  {
    id: "write-all-permissions",
    severity: "high",
    message: "Grants write-all permissions to a workflow",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) => /permissions["']?\s*:\s*["']?write-all/.test(l),
  },
  {
    id: "workflow-write-permission",
    severity: "medium",
    message: "Grants a write permission to a workflow",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) =>
      /\b(actions|attestations|checks|contents|deployments|discussions|id-token|issues|packages|pages|pull-requests|repository-projects|security-events|statuses)["']?\s*:\s*["']?write\b/.test(l),
  },
  {
    // Raised to high severity by scanFile when the workflow also has a privileged trigger.
    id: "checkout-pr-head",
    severity: "medium",
    message: "Checks out the pull request head explicitly",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) =>
      /\bref["']?\s*:.*(github\.(event\.pull_request\.head|event\.workflow_run\.head|head_ref)|refs\/pull\/)/.test(l) ||
      /\bgh\s+pr\s+checkout\b/.test(l) ||
      /\bgit\s+(fetch|pull)\b.*\bpull\//.test(l),
  },
  {
    id: "all-secrets",
    severity: "high",
    message: "Reads or passes on every repository secret at once",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) => /toJSON\(\s*secrets\s*\)/i.test(l) || /\bsecrets["']?\s*:\s*["']?inherit\b/.test(l),
  },
  {
    id: "workflow-secrets",
    severity: "medium",
    message: "A workflow uses repository secrets",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) => /\$\{\{[^}]*\bsecrets\s*[.[]/.test(l),
  },
  {
    id: "workflow-injection",
    severity: "medium",
    message: "Puts text that a pull request or issue author controls directly into a workflow command; pass it through env instead",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) =>
      /\$\{\{[^}]*\bgithub\.(head_ref|event\.[\w.]*(title|body|message|head\.ref|head\.label|head_branch))\b/.test(l) &&
      !/^\s*(-\s+)?[\w-]+\s*:\s*["']?\$\{\{[^}]*\}\}["']?\s*$/.test(l),
  },
  {
    id: "self-hosted-runner",
    severity: "medium",
    message: "Runs a workflow on a self-hosted machine",
    appliesTo: isWorkflow,
    skipComments: true,
    test: (l) => /\bruns-on\b.*\bself-hosted\b/.test(l),
  },
  {
    id: "cargo-git-dependency",
    severity: "medium",
    message: "Adds a Cargo dependency from a git repository",
    appliesTo: isCargoToml,
    test: (l) => /\bgit\s*=\s*["']/.test(l),
  },
  {
    id: "cargo-patch",
    severity: "medium",
    message: "Adds a Cargo [patch] or [replace] section that can replace dependencies",
    appliesTo: isCargoToml,
    test: (l) => /^\s*\[(patch|replace)\b/.test(l),
  },
  {
    id: "cargo-build-script",
    severity: "medium",
    message: "Names a Cargo build script, which runs at compile time",
    appliesTo: isCargoToml,
    test: (l) => /^\s*build\s*=\s*["']/.test(l),
  },
  {
    id: "cargo-git-source",
    severity: "medium",
    message: "Cargo.lock resolves a package from a git source",
    appliesTo: isCargoLock,
    test: (l) => /source\s*=\s*"git\+/.test(l),
  },
  {
    id: "cargo-registry",
    severity: "high",
    message: "Cargo.lock resolves a package from somewhere other than crates.io",
    appliesTo: isCargoLock,
    test: (l) =>
      /source\s*=\s*"/.test(l) &&
      !/source\s*=\s*"(git\+|registry\+https:\/\/github\.com\/rust-lang\/crates\.io-index"|sparse\+https:\/\/index\.crates\.io\/")/.test(l),
  },
  {
    id: "encoded-eval",
    severity: "high",
    message: "Runs decoded or downloaded text as code",
    appliesTo: notLock,
    test: (l) => !isJsComment(l) && DYNAMIC_CODE.test(l) && (DECODER.test(l) || REMOTE_FETCH.test(l)),
  },
  {
    id: "dynamic-eval",
    severity: "medium",
    message: "Uses eval, Function or another way of running text as code",
    appliesTo: isJs,
    test: (l) => !isJsComment(l) && DYNAMIC_CODE.test(l),
  },
  {
    id: "child-process",
    severity: "medium",
    message: "Runs child processes",
    appliesTo: (p) => isJs(p) || isRust(p) || isPackageJson(p),
    test: (l) => /["'`](node:)?child_process["'`]|\bprocess::Command\b/.test(l),
  },
  {
    id: "offscreen-code",
    severity: "high",
    message: "Hides code far to the right of the visible line",
    appliesTo: (p) => isJs(p) || isRust(p) || isWorkflow(p) || /\.(sh|json|ya?ml|toml)$/.test(p),
    test: (l) => /[^\s][ \t\u00A0\u3000]{150,}[^\s]/.test(l),
  },
  {
    id: "escaped-string",
    severity: "medium",
    message: "Contains a long run of escaped characters, which can hide code",
    appliesTo: isJs,
    test: (l) => /(\\x[0-9a-f]{2}|\\u[0-9a-f]{4}|\\u\{[0-9a-f]+\}){20,}/i.test(l) || /fromCharCode\s*\((\s*(0x)?[0-9a-f]+\s*,){8,}/i.test(l),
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
  if (isMedia(path)) {
    return findings;
  }
  if (BIDI.test(text)) {
    findings.push({
      rule: "bidi-control",
      severity: "high",
      message: "Contains hidden bidirectional text control characters",
    });
  }
  if (INVISIBLE_PAYLOAD.test(text)) {
    findings.push({
      rule: "invisible-payload",
      severity: "high",
      message: "Contains a run of invisible characters, which can hide data",
    });
  }
  if (isMarkdown(path) || SELF_EXEMPT.has(path)) {
    return findings;
  }
  const isComment = /^\s*#/.test(text);
  const parts = pieces(text);
  for (const rule of RULES) {
    if ((rule.appliesTo && !rule.appliesTo(path)) || (rule.skipComments && isComment)) {
      continue;
    }
    if (parts.some((part) => rule.test(part))) {
      findings.push({ rule: rule.id, severity: rule.severity, message: rule.message });
    }
  }
  return findings;
}

// Joins shell commands that are split over several added lines, so a pipe cannot hide on the next line.
export function joinContinuations(path, lines) {
  if (isMarkdown(path) || isMedia(path)) {
    return lines;
  }
  const joined = [];
  let previous = null;
  for (const { line, text } of lines) {
    const last = joined[joined.length - 1];
    const continues =
      previous !== null &&
      line === previous.line + 1 &&
      last.text.length < PIECE &&
      (/\\$/.test(previous.text) || /(&&|[^:\s]\s*\|)\s*$/.test(previous.text) || /^\s*(\||&&)/.test(text));
    if (continues) {
      last.text = `${last.text.replace(/\\$/, "")} ${text.trim()}`;
    } else {
      joined.push({ line, text });
    }
    previous = { line, text };
  }
  return joined;
}

const GITHUB_HOSTS = /^(api\.|uploads\.)?github\.com$/;

const SECRET = String.raw`\$\{\{[^}]*\b(?:secrets\s*[.[]|github\.token)`;
const SECRET_NAME = re(String.raw`([A-Za-z_]\w*)["']?\s*:\s*["']?[^:,{}$]*${SECRET}`, "g");
const SECRET_USE = re(SECRET);
const NETWORK = /\b(curl|wget|nc|ncat)\b|\bfetch\s*\(|\bhttps?\.(get|request)\s*\(|\brequests\.\w+\s*\(|\burllib\b|\/dev\/tcp\//;
const REROUTED = /\s(-x|--proxy|--resolve|--connect-to)\b/;

// Finds commands that send a secret to a host other than GitHub, including through an env variable.
function secretSenders(content) {
  const lines = joinContinuations(
    "workflow",
    content.split("\n").map((text, i) => ({ line: i + 1, text: text.replace(/\r$/, "") })),
  ).flatMap(({ line, text }) => pieces(text).map((part) => ({ line, text: part })));
  const names = new Set(lines.flatMap(({ text }) => [...text.matchAll(SECRET_NAME)].map((m) => m[1])));
  return lines.filter(({ text }) => {
    if (/^\s*#/.test(text)) {
      return false;
    }
    const variables = [...text.matchAll(/(?:\$\{?|\bprocess\.env\.|\benviron\b\W{1,8}(?:get\W{1,4})?)([A-Za-z_]\w*)/g)];
    if (!SECRET_USE.test(text) && !variables.some((m) => names.has(m[1]))) {
      return false;
    }
    if (/\|.*\b(base64|xxd|rev|od|hexdump)\b/.test(text)) {
      return true;
    }
    if (!NETWORK.test(text)) {
      return false;
    }
    const hosts = [...text.matchAll(/https?:\/\/([^/\s"'?#]+)/g)].map((m) => m[1]);
    return hosts.length === 0 || REROUTED.test(text) || hosts.some((host) => !GITHUB_HOSTS.test(host));
  });
}

// Finds downloads that are saved to a file or variable on one line and run on a later one.
function delayedDownloads(path, lines) {
  const files = new Set();
  const names = new Set();
  const found = [];
  for (const { line, text } of joinContinuations(path, lines).flatMap((l) => pieces(l.text).map((text) => ({ line: l.line, text })))) {
    if (/^\s*#/.test(text)) {
      continue;
    }
    const run = /(?:^|[\s;&|])(?:(?:ba|z|da)?sh|source|\.|chmod\s+(?:\+x|[0-7]{3,4}))\s+["']?([^\s"';&|]+)/.exec(text);
    if (run && files.has(run[1])) {
      found.push({ line, rule: "download-then-run", severity: "medium", message: "Runs a file that was downloaded earlier" });
    }
    if (/\b(eval|(ba|z|da)?sh\s+-c|(ba|z|da)?sh\s*<<<)/.test(text) && [...text.matchAll(/\$\{?([A-Za-z_]\w*)/g)].some((m) => names.has(m[1]))) {
      found.push({ line, rule: "pipe-to-shell", severity: "high", message: "Runs text that was downloaded into a variable" });
    }
    if (/\b(curl|wget)\b/.test(text)) {
      for (const m of text.matchAll(/(?:\s-\w*[oO]\s*|\s--output[\s=]|>\s*)["']?([^\s"';&|]+)/g)) {
        files.add(m[1]);
      }
      const variable = /\b([A-Za-z_]\w*)=["']?(?:\$\(|`)\s*(?:curl|wget)\b/.exec(text);
      if (variable) {
        names.add(variable[1]);
        if (new RegExp(`;.*\\b(eval|sh\\s+-c)\\b.*\\$\\{?${variable[1]}\\b`).test(text)) {
          found.push({ line, rule: "pipe-to-shell", severity: "high", message: "Runs text that was downloaded into a variable" });
        }
      }
    }
  }
  return found;
}

function parseJson(text) {
  try {
    const value = JSON.parse((text ?? "").replace(/^\uFEFF/, ""));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function manifestProblems(manifest) {
  const problems = [];
  for (const [name, command] of Object.entries(manifest?.scripts ?? {})) {
    if (INSTALL_HOOKS.includes(name)) {
      problems.push({ rule: "install-script", severity: "high", key: name, value: command, message: `Adds or changes the npm lifecycle script "${name}", which runs automatically on install` });
    } else if (PUBLISH_HOOKS.includes(name)) {
      problems.push({ rule: "publish-script", severity: "medium", key: name, value: command, message: `Adds or changes the npm lifecycle script "${name}", which runs when the package is packed or published` });
    }
  }
  const visit = (section) => {
    for (const [name, spec] of Object.entries(section ?? {})) {
      if (spec && typeof spec === "object") {
        visit(spec);
      } else if (typeof spec === "string" && REMOTE_SPEC.test(spec)) {
        problems.push({ rule: "url-dependency", severity: "high", key: name, value: spec, message: `Installs "${name}" from a git or web address instead of the npm registry` });
      } else if (typeof spec === "string" && spec.startsWith("npm:")) {
        problems.push({ rule: "aliased-dependency", severity: "medium", key: name, value: spec, message: `Installs a different package under the name "${name}"` });
      }
    }
  };
  for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies", "overrides", "resolutions"]) {
    visit(manifest?.[section]);
  }
  return problems;
}

function lockfileProblems(lock) {
  const problems = [];
  for (const [key, entry] of Object.entries(lock?.packages ?? {})) {
    if (!entry || typeof entry !== "object" || typeof entry.resolved !== "string") {
      continue;
    }
    const name = entry.name ?? key.split("node_modules/").pop();
    if (!isTrustedResolved(entry.resolved)) {
      problems.push({ rule: "lockfile-resolved", severity: "high", key, value: entry.resolved, message: "Lockfile resolves a package from somewhere other than the npm registry" });
    } else if (!entry.link && !decodeURIComponentSafe(entry.resolved).startsWith(`${NPM_REGISTRY}${name}/-/`)) {
      problems.push({ rule: "lockfile-mismatch", severity: "high", key, value: entry.resolved, message: `Lockfile downloads a different package for "${name}"` });
    }
    if (entry.hasInstallScript) {
      problems.push({ rule: "dependency-install-script", severity: "medium", key, value: entry.resolved, message: `The dependency "${name}" has an install script` });
    }
  }
  return problems;
}

function decodeURIComponentSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Reports problems in the new version of a file that its old version did not have.
function newProblems(find, before, after) {
  const id = (p) => JSON.stringify([p.rule, p.key, p.value]);
  const known = new Set(find(before).map(id));
  return find(after).filter((p) => !known.has(id(p)));
}

// Checks that need more than one line: parsed manifests, whole workflows and code spread over a file.
export function scanFile(path, { before = "", after = "", lines = [] }) {
  if (isMarkdown(path) || isMedia(path) || SELF_EXEMPT.has(path)) {
    return [];
  }
  const findings = [];
  const add = ({ rule, severity, message }, line = null) => findings.push({ rule, severity, message, line });

  if (isPackageJson(path) || isPackageLock(path)) {
    const manifest = parseJson(after);
    if (after && !manifest) {
      add({ rule: "invalid-json", severity: "medium", message: "This file is not valid JSON, so it could not be fully checked" });
    }
    const find = isPackageJson(path) ? manifestProblems : lockfileProblems;
    for (const problem of newProblems(find, parseJson(before), manifest)) {
      const needle = isPackageJson(path) ? `"${problem.key}"` : String(problem.value);
      add(problem, lines.find(({ text }) => text.includes(needle))?.line);
    }
  }

  if (notLock(path)) {
    const long = lines.find(({ text }) => text.length > LONG_LINE);
    if (long) {
      const severity = isWorkflow(path) || /\.sh$/.test(path) ? "high" : "medium";
      add({ rule: "very-long-line", severity, message: "Contains an extremely long line, which cannot be reviewed or fully checked" }, long.line);
    }
  }
  if (isWorkflow(path) || /(\.(sh|bash|ya?ml)|(^|\/)(Makefile|Dockerfile[^/]*))$/.test(path)) {
    for (const problem of delayedDownloads(path, lines)) {
      add(problem, problem.line);
    }
  }

  if (isWorkflow(path)) {
    const find = (content) =>
      secretSenders(content).map(({ line, text }) => ({
        rule: "secret-exfil", severity: "high", key: text.trim(), line, message: "Encodes a secret or sends it to a host other than GitHub",
      }));
    for (const problem of newProblems(find, before, after)) {
      add(problem, problem.line);
    }
    const privileged = /^(?!\s*#).*\b(pull_request_target|workflow_run|issue_comment)\b/m;
    const checksOutHead = (content) =>
      content.split("\n").some((text) => scanLine(path, text).some((f) => f.rule === "checkout-pr-head"));
    const risky = (content) => privileged.test(content) && checksOutHead(content);
    if (risky(after) && !risky(before)) {
      add({ rule: "privileged-checkout", severity: "high", message: "Checks out pull request code in a workflow that runs with elevated permissions" });
    }
  }

  if (isJs(path)) {
    const has = (pattern) => (l) => !isJsComment(l.text) && pieces(l.text).some((part) => pattern.test(part));
    const sameLine = lines.some((l) => scanLine(path, l.text).some((f) => f.rule === "encoded-eval"));
    if (!sameLine && lines.some(has(DYNAMIC_CODE)) && (lines.some(has(DECODER)) || lines.some(has(REMOTE_FETCH)))) {
      add(
        { rule: "encoded-eval", severity: "high", message: "Runs text as code in a file that also decodes or downloads data" },
        lines.find(has(DYNAMIC_CODE))?.line,
      );
    }
    const mangled = lines.flatMap((l) => l.text.match(/\b_0x[0-9a-f]{3,}\b/gi) ?? []);
    if (mangled.length >= 3) {
      add(
        { rule: "obfuscated-code", severity: "high", message: "Looks like the output of a JavaScript obfuscator" },
        lines.find((l) => /\b_0x[0-9a-f]{3,}\b/i.test(l.text))?.line,
      );
    }
  }
  return findings;
}

// Recognizes programs and archives by their first bytes, whatever the file is called.
export function isExecutableContent(bytes) {
  const hex = bytes.subarray(0, 4).toString("hex");
  if (["7f454c46", "0061736d", "504b0304", "cffaedfe", "cefaedfe", "feedface", "feedfacf", "cafebabe"].includes(hex)) {
    return true;
  }
  return hex.startsWith("1f8b") || (hex.startsWith("4d5a") && bytes.subarray(0, 1024).includes(0));
}

// Turns a path from a "+++" line into a plain path. Git quotes paths with special characters
// and adds a trailing tab to paths with spaces.
function diffPath(raw) {
  let value = raw.replace(/\t$/, "");
  if (value.startsWith('"') && value.endsWith('"')) {
    const escapes = { a: "\x07", b: "\b", t: "\t", n: "\n", v: "\v", f: "\f", r: "\r" };
    value = value
      .slice(1, -1)
      .replace(/\\([0-7]{3}|.)/g, (_, c) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : (escapes[c] ?? c)));
  }
  return value === "/dev/null" ? null : value.replace(/^b\//, "");
}

export function parseAddedLines(diff) {
  const added = new Map();
  let file = null;
  let line = 0;
  // Lines left in the current hunk. Counting them means that content which looks like
  // a diff header (for example an added line "++ /dev/null") cannot end the scan early.
  let oldLeft = 0;
  let newLeft = 0;
  for (const raw of diff.split("\n")) {
    if (oldLeft > 0 || newLeft > 0) {
      if (raw.startsWith("+")) {
        if (file !== null) {
          if (!added.has(file)) {
            added.set(file, []);
          }
          added.get(file).push({ line, text: raw.slice(1).replace(/\r$/, "") });
        }
        line += 1;
        newLeft -= 1;
      } else if (raw.startsWith("-")) {
        oldLeft -= 1;
      } else if (!raw.startsWith("\\")) {
        line += 1;
        oldLeft -= 1;
        newLeft -= 1;
      }
      continue;
    }
    if (raw.startsWith("+++ ")) {
      file = diffPath(raw.slice(4));
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) {
      oldLeft = Number(hunk[1] ?? 1);
      line = Number(hunk[2]);
      newLeft = Number(hunk[3] ?? 1);
    }
  }
  return added;
}

// `contents` maps a path to { before, after } buffers. Without it only the line-based checks run.
export function analyze({ changes, added, trusted, contents = new Map() }) {
  const findings = [];
  const seen = new Set();
  const push = (finding) => {
    const key = JSON.stringify([finding.rule, finding.path, finding.line]);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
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

  for (const { status, path, mode } of changes) {
    if (status === "D") {
      continue;
    }
    const whole = (rule, severity, message) => push({ rule, severity, path, line: null, message });
    const after = contents.get(path)?.after;
    if (isBlockedBinary(path)) {
      whole("blocked-file-type", "high", "Adds or changes a binary, archive or executable file");
    } else if (after && isExecutableContent(after)) {
      whole("disguised-binary", "high", "Contains a program or archive under a different file type");
    } else if (after && !isMedia(path) && after.includes(0)) {
      whole("binary-content", "medium", "Contains binary data, so GitHub may not show its diff");
    }
    if (mode === "160000") {
      whole("submodule", "high", "Adds or changes a git submodule, which pulls in code from another repository");
    }
    if (mode === "120000") {
      whole("symlink", "medium", "Adds or changes a symbolic link; check where it points");
    }
    if (/(^|\/)binding\.gyp$/.test(path)) {
      whole("install-script", "high", "Adds binding.gyp, which makes npm run a native build on install");
    }
    if (SELF_EXEMPT.has(path)) {
      whole("guard-changed", "high", "Changes the PR guard itself, which is exempt from the content rules; review it by hand");
    }
    if (isSensitive(path)) {
      whole("sensitive-path", "medium", "Changes CI, build, dependency or script configuration; review this file line by line");
    }
  }

  for (const [path, lines] of added) {
    for (const { line, text } of joinContinuations(path, lines)) {
      for (const finding of scanLine(path, text)) {
        push({ ...finding, path, line });
      }
    }
  }
  for (const { status, path } of changes) {
    if (status === "D") {
      continue;
    }
    const content = contents.get(path);
    const text = { before: content?.before?.toString("utf8"), after: content?.after?.toString("utf8") };
    for (const finding of scanFile(path, { ...text, lines: added.get(path) ?? [] })) {
      push({ ...finding, path });
    }
  }
  return findings;
}

// Puts failures first and shortens long runs of the same finding in one file,
// because GitHub shows only the first ten annotations of each kind.
export function condense(findings) {
  const groups = new Map();
  for (const f of findings) {
    const key = JSON.stringify([f.severity, f.rule, f.path]);
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const result = [];
  for (const group of groups.values()) {
    const shown = group.slice(0, MAX_REPEATS);
    if (group.length > MAX_REPEATS) {
      const last = shown[MAX_REPEATS - 1];
      shown[MAX_REPEATS - 1] = { ...last, message: `${last.message} (and ${group.length - MAX_REPEATS} more in this file)` };
    }
    result.push(...shown);
  }
  const rank = (f) => (f.severity === "high" ? 0 : f.rule === "sensitive-path" ? 2 : 1);
  return result.sort((a, b) => rank(a) - rank(b));
}

function git(args, options = {}) {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 1024,
    ...options,
  });
}

// Parses `git diff --raw -z`, which keeps unusual file names intact.
export function parseRawDiff(raw) {
  const parts = raw.split("\0");
  const changes = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [, mode, oldId, newId, status] = parts[i].replace(/^:/, "").split(" ");
    changes.push({ status: status[0], path: parts[i + 1], mode, oldId, newId });
  }
  return changes;
}

function readContents(changes) {
  const wanted = changes.filter((c) => c.status !== "D" && c.mode !== "160000");
  const ids = [...new Set(wanted.flatMap((c) => [c.oldId, c.newId]))].filter((id) => !/^0+$/.test(id));
  const blobs = new Map();
  if (ids.length > 0) {
    const output = git(["cat-file", "--batch"], { input: Buffer.from(`${ids.join("\n")}\n`), encoding: "buffer" });
    let offset = 0;
    for (const id of ids) {
      const end = output.indexOf(10, offset);
      const [, type, size] = output.toString("latin1", offset, end).split(" ");
      if (type === "missing") {
        offset = end + 1;
        continue;
      }
      const start = end + 1;
      blobs.set(id, type === "blob" ? output.subarray(start, start + Number(size)) : undefined);
      offset = start + Number(size) + 1;
    }
  }
  return new Map(wanted.map((c) => [c.path, { before: blobs.get(c.oldId), after: blobs.get(c.newId) }]));
}

function escapeAnnotation(value) {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

function escapeProperty(value) {
  return escapeAnnotation(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
}

export function escapeCell(value) {
  return value.replace(/[\r\n]/g, " ").replace(/[\\|`<>[\]]/g, "\\$&");
}

function report(findings) {
  for (const f of findings) {
    const level = f.severity === "high" ? "error" : "warning";
    const location = f.path ? ` file=${escapeProperty(f.path)}${f.line ? `,line=${f.line}` : ""}` : "";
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
        const where = f.path ? `${escapeCell(f.path)}${f.line ? `:${f.line}` : ""}` : "";
        lines.push(`| ${f.severity} | ${f.rule} | ${where} | ${escapeCell(f.message)} |`);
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

  // --no-renames scans moved files in full, because a new name can make old content run.
  // --text scans files that would otherwise be skipped as binary.
  const flags = ["--no-renames", "--no-ext-diff", "--no-textconv", "--no-color"];
  const changes = parseRawDiff(git(["diff", "--raw", "-z", "--no-abbrev", ...flags, range]));
  const added = parseAddedLines(git(["diff", "--unified=0", "--text", "--src-prefix=a/", "--dst-prefix=b/", ...flags, range]));
  const trusted = TRUSTED_ASSOCIATIONS.has(process.env.AUTHOR_ASSOCIATION ?? "");

  const findings = analyze({ changes, added, trusted, contents: readContents(changes) });
  report(condense(findings));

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
