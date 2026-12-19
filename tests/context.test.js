import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { collectContext, readRulesFile } from "../src/context.js";
import { extractJson } from "../src/llm.js";

test("readRulesFile returns rules markdown or empty string when missing", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ctx-"));
  try {
    assert.equal(await readRulesFile(dir, ".myagent/rules.md"), "");
    await mkdir(path.join(dir, ".myagent"), { recursive: true });
    await writeFile(path.join(dir, ".myagent/rules.md"), "# Rule 1\nNo secrets.", "utf8");
    assert.equal(await readRulesFile(dir, ".myagent/rules.md"), "# Rule 1\nNo secrets.");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("collectContext gathers PR metadata, diff, file contents, rules, and check runs", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-ctx-"));
  try {
    await mkdir(path.join(dir, ".myagent"), { recursive: true });
    await writeFile(path.join(dir, ".myagent/rules.md"), "Always validate inputs.", "utf8");
    await writeFile(path.join(dir, "app.js"), "export const x = 1;\n", "utf8");

    const fakeGithub = {
      async getPullRequest() {
        return {
          number: 7,
          title: "Add feature",
          body: "Details",
          head: { ref: "feat/demo", sha: "abc123" },
          base: { ref: "main" },
        };
      },
      async getPullRequestDiff() {
        return "diff --git a/app.js b/app.js";
      },
      async getPullRequestFiles() {
        return [
          { filename: "app.js", status: "modified" },
          { filename: "deleted.js", status: "removed" },
        ];
      },
      async getCheckRuns() {
        return {
          check_runs: [{ name: "test", status: "completed", conclusion: "success", output: { summary: "ok" } }],
        };
      },
    };

    const ctx = await collectContext({
      github: fakeGithub,
      prNumber: 7,
      cwd: dir,
      rulesPath: ".myagent/rules.md",
    });

    assert.equal(ctx.pr.number, 7);
    assert.equal(ctx.pr.headRef, "feat/demo");
    assert.equal(ctx.rules, "Always validate inputs.");
    assert.equal(ctx.files.length, 1);
    assert.equal(ctx.files[0].path, "app.js");
    assert.equal(ctx.checkRuns[0].conclusion, "success");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("extractJson handles raw JSON and markdown code-fenced JSON", () => {
  assert.deepEqual(extractJson('{"ok": true}'), { ok: true });
  assert.deepEqual(extractJson('```json\n{"risk": "low"}\n```'), { risk: "low" });
});

test("collectContext fetches tail logs only for failed check runs and handles log errors gracefully", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mini-gitar-logs-"));
  const requestedJobIds = [];
  try {
    const fakeGithub = {
      async getPullRequest() {
        return {
          number: 9,
          title: "Broken test",
          body: "",
          head: { ref: "fix/bug", sha: "sha999" },
          base: { ref: "main" },
        };
      },
      async getPullRequestDiff() {
        return "diff";
      },
      async getPullRequestFiles() {
        return [];
      },
      async getCheckRuns() {
        return {
          check_runs: [
            { id: 101, name: "lint", status: "completed", conclusion: "success", output: {} },
            { id: 202, name: "test", status: "completed", conclusion: "failure", output: { summary: "" } },
            { id: 303, name: "external-ci", status: "completed", conclusion: "failure", output: {} },
          ],
        };
      },
      async getJobLogs(jobId) {
        requestedJobIds.push(jobId);
        if (jobId === 303) throw new Error("404 not an Actions job");
        return "prefix-noise\n".repeat(1000) + "AssertionError: expected 409 got 200";
      },
    };

    const ctx = await collectContext({
      github: fakeGithub,
      prNumber: 9,
      cwd: dir,
      rulesPath: ".myagent/rules.md",
    });

    assert.deepEqual(requestedJobIds, [202, 303]);
    assert.equal(ctx.checkRuns[0].logs, "");
    assert.match(ctx.checkRuns[1].logs, /AssertionError: expected 409 got 200/);
    assert.ok(ctx.checkRuns[1].logs.length <= 8000);
    assert.equal(ctx.checkRuns[2].logs, "");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
