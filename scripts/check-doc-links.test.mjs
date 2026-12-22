import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { findBrokenLinks } from "./check-doc-links.mjs";

function withRepo(files, run) {
  const root = mkdtempSync(join(tmpdir(), "doclinks-"));
  try {
    for (const [path, content] of Object.entries(files)) {
      const full = join(root, path);
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, content);
    }
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("accepts links to existing files and directories", () => {
  withRepo(
    { "README.md": "[a](docs/a.md) and [dir](docs)\n", "docs/a.md": "# A\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});

test("reports a link to a missing file", () => {
  withRepo({ "README.md": "[gone](docs/missing.md)\n" }, (root) => {
    const broken = findBrokenLinks(root);
    assert.equal(broken.length, 1);
    assert.equal(broken[0].target, "docs/missing.md");
  });
});

test("resolves links relative to the file that contains them", () => {
  withRepo(
    { "docs/a.md": "[up](../README.md)\n", "README.md": "# Root\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});

test("ignores external links, anchors and mail links", () => {
  withRepo(
    { "README.md": "[x](https://example.com) [y](#section) [z](mailto:a@b.c)\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});

test("ignores the anchor part when the file exists", () => {
  withRepo(
    { "README.md": "[a](docs/a.md#intro)\n", "docs/a.md": "# A\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});

test("ignores links inside fenced code blocks", () => {
  withRepo(
    { "README.md": "```\n[example](nope.md)\n```\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});

test("skips node_modules", () => {
  withRepo(
    { "node_modules/pkg/README.md": "[bad](nope.md)\n", "README.md": "# Ok\n" },
    (root) => assert.deepEqual(findBrokenLinks(root), []),
  );
});
