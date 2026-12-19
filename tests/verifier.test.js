import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { applyAndVerify } from "../src/verifier.js";

test("applyAndVerify applies targeted search/replace patches and preserves untouched lines", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    const original = [
      "export const HEADER = 'keep-me';",
      "export function add(a, b) {",
      "  return a - b;",
      "}",
      "export const FOOTER = 'also-keep-me';",
    ].join("\n");
    await writeFile(path.join(dir, "math.js"), original, "utf8");

    const res = await applyAndVerify({
      cwd: dir,
      edits: [
        {
          path: "math.js",
          patches: [{ search: "  return a - b;", replace: "  return a + b;" }],
        },
      ],
      testCommand: "node -e 'process.exit(0)'",
    });

    assert.equal(res.passed, true);
    assert.deepEqual(res.appliedFiles, ["math.js"]);
    const updated = await readFile(path.join(dir, "math.js"), "utf8");
    assert.match(updated, /HEADER = 'keep-me'/);
    assert.match(updated, /return a \+ b;/);
    assert.match(updated, /FOOTER = 'also-keep-me'/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify rolls back earlier edits if a later patch search block is not found", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    await writeFile(path.join(dir, "a.js"), "export const a = 1;\n", "utf8");
    await writeFile(path.join(dir, "b.js"), "export const b = 2;\n", "utf8");

    const res = await applyAndVerify({
      cwd: dir,
      edits: [
        { path: "a.js", patches: [{ search: "a = 1", replace: "a = 99" }] },
        { path: "b.js", patches: [{ search: "DOES_NOT_EXIST", replace: "b = 99" }] },
      ],
      testCommand: "node -e 'process.exit(0)'",
    });

    assert.equal(res.passed, false);
    assert.match(res.testOutput, /not found/i);
    assert.equal(await readFile(path.join(dir, "a.js"), "utf8"), "export const a = 1;\n");
    assert.equal(await readFile(path.join(dir, "b.js"), "utf8"), "export const b = 2;\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify rejects ambiguous search blocks that match multiple times", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    await writeFile(path.join(dir, "dup.js"), "return 1;\nreturn 1;\n", "utf8");

    const res = await applyAndVerify({
      cwd: dir,
      edits: [{ path: "dup.js", patches: [{ search: "return 1;", replace: "return 2;" }] }],
      testCommand: "node -e 'process.exit(0)'",
    });

    assert.equal(res.passed, false);
    assert.match(res.testOutput, /multiple times/i);
    assert.equal(await readFile(path.join(dir, "dup.js"), "utf8"), "return 1;\nreturn 1;\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify keeps new file content edits when tests pass", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    const res = await applyAndVerify({
      cwd: dir,
      edits: [{ path: "tests/new.test.js", content: "export const ok = true;\n" }],
      testCommand: "node -e 'process.exit(0)'",
    });

    assert.equal(res.passed, true);
    assert.deepEqual(res.appliedFiles, ["tests/new.test.js"]);
    assert.equal(await readFile(path.join(dir, "tests/new.test.js"), "utf8"), "export const ok = true;\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify rolls back edits when tests fail", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    await writeFile(path.join(dir, "math.js"), "export const add = (a, b) => a + b;\n", "utf8");

    const res = await applyAndVerify({
      cwd: dir,
      edits: [{ path: "math.js", patches: [{ search: "a + b", replace: "BROKEN" }] }],
      testCommand: "node -e 'process.exit(1)'",
    });

    assert.equal(res.passed, false);
    assert.deepEqual(res.appliedFiles, []);
    assert.equal(await readFile(path.join(dir, "math.js"), "utf8"), "export const add = (a, b) => a + b;\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify refuses unsafe path traversal and protected workflow paths", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    await assert.rejects(
      () =>
        applyAndVerify({
          cwd: dir,
          edits: [{ path: "../escape.txt", content: "bad" }],
          testCommand: "node -e 'process.exit(0)'",
        }),
      /unsafe path/i
    );

    await assert.rejects(
      () =>
        applyAndVerify({
          cwd: dir,
          edits: [{ path: ".github/workflows/my-agent.yml", content: "pwned" }],
          testCommand: "node -e 'process.exit(0)'",
        }),
      /protected path/i
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
