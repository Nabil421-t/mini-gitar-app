import assert from "node:assert/strict";
import test from "node:test";

import { runFix } from "../src/commands/fix.js";
import { evaluateChecks, runMerge } from "../src/commands/merge.js";
import { DASHBOARD_MARKER, runReview } from "../src/commands/review.js";

function makeContext(checkRuns = [{ name: "test", status: "completed", conclusion: "success" }]) {
  return {
    pr: {
      number: 12,
      title: "Fix ticket scan",
      body: "Restores duplicate check",
      headRef: "feat/scan",
      headSha: "deadbeef",
      baseRef: "main",
    },
    diff: "diff --git a/checkin.js b/checkin.js",
    files: [{ path: "checkin.js", status: "modified", content: "export function scan() {}" }],
    rules: "Preserve invariants.",
    checkRuns,
  };
}

test("runReview creates dashboard comment on first run and posts inline findings", async () => {
  const reviews = [];
  const createdComments = [];
  const fakeGithub = {
    async listIssueComments() {
      return [];
    },
    async createIssueComment(prNumber, body) {
      createdComments.push({ prNumber, body });
      return { id: 501 };
    },
    async updateIssueComment() {
      throw new Error("should not update when no dashboard comment exists");
    },
    async createPullRequestReview(prNumber, payload) {
      reviews.push({ prNumber, payload });
    },
  };
  const fakeLlm = {
    async completeJson() {
      return {
        risk: "high",
        verdict: "request_changes",
        summary: "Duplicate check-in validation was removed.",
        findings: [
          {
            path: "checkin.js",
            line: 10,
            severity: "bug",
            title: "Duplicate ticket scan allowed",
            body: "Restore the checked_in_at guard.",
          },
        ],
      };
    },
  };

  const res = await runReview({
    config: { dryRun: false },
    github: fakeGithub,
    llm: fakeLlm,
    context: makeContext(),
  });

  assert.equal(createdComments.length, 1);
  assert.ok(createdComments[0].body.includes(DASHBOARD_MARKER));
  assert.equal(res.dashboardResult.action, "created");
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].prNumber, 12);
  assert.equal(reviews[0].payload.event, "REQUEST_CHANGES");
  assert.equal(reviews[0].payload.comments.length, 1);
  assert.match(res.body, /High/);
});

test("runReview PATCHes existing dashboard comment on subsequent pushes instead of spamming", async () => {
  const updated = [];
  let createdCount = 0;

  const fakeGithub = {
    async listIssueComments() {
      return [
        { id: 10, body: "Regular user comment" },
        { id: 501, body: `${DASHBOARD_MARKER}\nOld review summary` },
      ];
    },
    async createIssueComment() {
      createdCount++;
    },
    async updateIssueComment(commentId, body) {
      updated.push({ commentId, body });
    },
    async createPullRequestReview() {},
  };
  const fakeLlm = {
    async completeJson() {
      return {
        risk: "low",
        verdict: "approve",
        summary: "All issues fixed.",
        findings: [],
      };
    },
  };

  const res = await runReview({
    config: { dryRun: false },
    github: fakeGithub,
    llm: fakeLlm,
    context: makeContext(),
  });

  assert.equal(createdCount, 0);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].commentId, 501);
  assert.ok(updated[0].body.includes(DASHBOARD_MARKER));
  assert.equal(res.dashboardResult.action, "updated");
});

test("runFix pushes commit and comments only when verification passes", async () => {
  const comments = [];
  let pushed = false;

  const fakeGithub = {
    async createIssueComment(prNumber, body) {
      comments.push({ prNumber, body });
    },
  };
  const fakeLlm = {
    async completeJson() {
      return {
        commit_message: "Restore duplicate scan check",
        explanation: "Added checked_in_at guard.",
        edits: [{ path: "checkin.js", content: "export function scan() { return true; }" }],
      };
    },
  };

  const res = await runFix({
    config: { cwd: "/tmp", testCommand: "npm test", dryRun: false, commentBody: "/fix" },
    github: fakeGithub,
    llm: fakeLlm,
    context: makeContext([{ name: "test", status: "completed", conclusion: "failure" }]),
    verifier: async () => ({ passed: true, appliedFiles: ["checkin.js"], testOutput: "ok" }),
    pusher: async () => {
      pushed = true;
      return { pushed: true, sha: "1234abc" };
    },
  });

  assert.equal(res.fixed, true);
  assert.equal(pushed, true);
  assert.equal(comments.length, 1);
  assert.match(comments[0].body, /1234abc/);
});

test("runFix does NOT push when tests fail and posts rollback comment", async () => {
  const comments = [];
  let pushed = false;

  const res = await runFix({
    config: { cwd: "/tmp", testCommand: "npm test", dryRun: false, commentBody: "/fix" },
    github: {
      async createIssueComment(prNumber, body) {
        comments.push({ prNumber, body });
      },
    },
    llm: {
      async completeJson() {
        return { commit_message: "Bad fix", explanation: "oops", edits: [{ path: "checkin.js", content: "bad" }] };
      },
    },
    context: makeContext(),
    verifier: async () => ({ passed: false, appliedFiles: [], testOutput: "AssertionError" }),
    pusher: async () => {
      pushed = true;
      return { pushed: true, sha: "never" };
    },
  });

  assert.equal(res.fixed, false);
  assert.equal(pushed, false);
  assert.match(comments[0].body, /Rolled Back/);
});

test("runMerge blocks merge when any CI check fails or is pending", async () => {
  const comments = [];
  let merged = false;

  const res = await runMerge({
    config: { dryRun: false },
    github: {
      async createIssueComment(prNumber, body) {
        comments.push({ prNumber, body });
      },
      async mergePullRequest() {
        merged = true;
      },
    },
    context: makeContext([
      { name: "Mini Gitar Agent", status: "in_progress", conclusion: null },
      { name: "test", status: "completed", conclusion: "failure" },
    ]),
  });

  assert.equal(res.merged, false);
  assert.equal(merged, false);
  assert.match(comments[0].body, /Safe Merge Blocked/);
});

test("runMerge approves and merges when all CI checks are green", async () => {
  const events = [];

  const res = await runMerge({
    config: { dryRun: false },
    github: {
      async createPullRequestReview(_pr, payload) {
        events.push(`review:${payload.event}`);
      },
      async mergePullRequest(_pr, payload) {
        events.push(`merge:${payload.mergeMethod}`);
      },
      async createIssueComment() {
        events.push("comment");
      },
    },
    context: makeContext([
      { name: "Mini Gitar Agent", status: "in_progress", conclusion: null },
      { name: "test", status: "completed", conclusion: "success" },
    ]),
  });

  assert.equal(res.merged, true);
  assert.deepEqual(events, ["review:APPROVE", "merge:squash", "comment"]);
});

test("evaluateChecks ignores agent's own check run", () => {
  const status = evaluateChecks([
    { name: "Mini Gitar Agent", status: "in_progress", conclusion: null },
    { name: "test", status: "completed", conclusion: "success" },
  ]);
  assert.equal(status.allGreen, true);
  assert.equal(status.total, 1);
});
