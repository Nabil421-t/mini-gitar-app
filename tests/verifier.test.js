import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { applyAndVerify } from "../src/verifier.js";

test("applyAndVerify keeps edits when tests pass", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ver-"));
  try {
    await writeFile(path.join(dir, "math.js"), "export const add = (a, b) => a - b;\n", "utf8");

    const res = await applyAndVerify({
      cwd: dir,
      edits: [{ path: "math.js", content: "export const add = (a, b) => a + b;\n" }],
      testCommand: "node -e 'process.exit(0)'",
    });

    assert.equal(res.passed, true);
    assert.deepEqual(res.appliedFiles, ["math.js"]);
    assert.equal(await readFile(path.join(dir, "math.js"), "utf8"), "export const add = (a, b) => a + b;\n");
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
      edits: [{ path: "math.js", content: "BROKEN CODE\n" }],
      testCommand: "node -e 'process.exit(1)'",
    });

    assert.equal(res.passed, false);
    assert.deepEqual(res.appliedFiles, []);
    assert.equal(await readFile(path.join(dir, "math.js"), "utf8"), "export const add = (a, b) => a + b;\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("applyAndVerify refuses unsafe path traversal outside repo", async () => {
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
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
