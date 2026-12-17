import { commitAndPush } from "../utils/git.js";
import { applyAndVerify } from "../verifier.js";

/**
 * Flow 2: Auto-Fix (`issue_comment: /fix` trigger)
 * Asks the LLM for targeted file edits, verifies them with the local test suite,
 * and pushes a fix commit to the PR branch only if tests pass.
 */

const FIX_SYSTEM_PROMPT = `You are Mini Gitar, an automated bug-fixing agent.
Given the PR diff, current file contents, team rules, failing CI checks, and optional user instructions,
produce minimal, clean file edits that fix the issue and keep all tests passing.
Return strict JSON matching this schema:
{
  "commit_message": "Short imperative commit message",
  "explanation": "Brief explanation of what was fixed",
  "edits": [
    {
      "path": "relative/file/path.js",
      "content": "Complete updated file content"
    }
  ]
}
Only include files that actually need changes. Never include secrets.`;

export async function runFix({
  config,
  github,
  llm,
  context,
  verifier = applyAndVerify,
  pusher = commitAndPush,
}) {
  const failingChecks = context.checkRuns.filter(
    (c) => c.conclusion && !["success", "skipped", "neutral"].includes(c.conclusion)
  );

  const filesBlock = context.files
    .map((f) => `### File: ${f.path}\n\`\`\`\n${f.content}\n\`\`\``)
    .join("\n\n");

  const userPrompt = [
    `PR #${context.pr.number}: ${context.pr.title}`,
    config.commentBody ? `User instruction:\n${config.commentBody}` : "",
    context.rules ? `Team Rules:\n${context.rules}` : "",
    failingChecks.length > 0 ? `Failing CI Checks:\n${JSON.stringify(failingChecks, null, 2)}` : "",
    `PR Diff:\n${context.diff}`,
    `Current Files:\n${filesBlock}`,
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");

  const plan = await llm.completeJson({
    systemPrompt: FIX_SYSTEM_PROMPT,
    userPrompt,
  });

  const verification = await verifier({
    cwd: config.cwd,
    edits: plan.edits,
    testCommand: config.testCommand,
  });

  if (!verification.passed) {
    const failureMsg = [
      `### ❌ Mini Gitar Auto-Fix Rolled Back`,
      `Proposed fix did **not** pass \`${config.testCommand}\`, so all edits were automatically reverted.`,
      "",
      `<details><summary>Test output</summary>\n\n\`\`\`text\n${verification.testOutput.slice(0, 3000)}\n\`\`\`\n</details>`,
    ].join("\n");

    if (!config.dryRun) {
      await github.createIssueComment(context.pr.number, failureMsg);
    }
    return { fixed: false, verification, plan };
  }

  let pushResult = { pushed: false, sha: null };
  if (!config.dryRun) {
    pushResult = await pusher({
      files: verification.appliedFiles,
      message: plan.commit_message || "Apply Mini Gitar automated fix",
      branch: context.pr.headRef,
      cwd: config.cwd,
    });

    const successMsg = [
      `### ✅ Mini Gitar Applied & Verified Fix`,
      plan.explanation || "Applied automated fix.",
      "",
      `- **Commit:** \`${pushResult.sha || "local"}\``,
      `- **Files updated:** ${verification.appliedFiles.map((f) => `\`${f}\``).join(", ")}`,
      `- **Verification:** \`${config.testCommand}\` passed`,
    ].join("\n");

    await github.createIssueComment(context.pr.number, successMsg);
  }

  return { fixed: true, verification, pushResult, plan };
}
