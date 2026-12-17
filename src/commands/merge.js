/**
 * Flow 3: Safe Merge (`issue_comment: /merge` trigger)
 * Verifies every CI check (excluding this agent's own workflow run) is green,
 * then approves and merges the PR into the base branch.
 */

const AGENT_CHECK_NAMES = new Set(["mini-gitar", "my-agent", "Mini Gitar Agent"]);

export function evaluateChecks(checkRuns) {
  const relevant = checkRuns.filter((run) => !AGENT_CHECK_NAMES.has(run.name));
  const pending = relevant.filter((run) => run.status !== "completed");
  const failed = relevant.filter(
    (run) => run.status === "completed" && !["success", "skipped", "neutral"].includes(run.conclusion)
  );

  return {
    total: relevant.length,
    pending,
    failed,
    allGreen: relevant.length > 0 && pending.length === 0 && failed.length === 0,
  };
}

export async function runMerge({ config, github, context }) {
  const status = evaluateChecks(context.checkRuns);

  if (!status.allGreen) {
    const reasons = [];
    if (status.total === 0) reasons.push("No CI test checks found on this commit yet.");
    if (status.pending.length > 0) {
      reasons.push(`Pending checks: ${status.pending.map((c) => `\`${c.name}\``).join(", ")}`);
    }
    if (status.failed.length > 0) {
      reasons.push(`Failing checks: ${status.failed.map((c) => `\`${c.name}\` (${c.conclusion})`).join(", ")}`);
    }

    const blockedMsg = [
      `### 🛑 Mini Gitar Safe Merge Blocked`,
      `Cannot merge PR #${context.pr.number} until all CI checks pass:`,
      ...reasons.map((r) => `- ${r}`),
    ].join("\n");

    if (!config.dryRun) {
      await github.createIssueComment(context.pr.number, blockedMsg);
    }
    return { merged: false, status };
  }

  if (!config.dryRun) {
    await github.createPullRequestReview(context.pr.number, {
      body: "✅ All CI checks passed. Approved by Mini Gitar Agent.",
      event: "APPROVE",
    });

    await github.mergePullRequest(context.pr.number, {
      commitTitle: `${context.pr.title} (#${context.pr.number})`,
      mergeMethod: "squash",
    });

    await github.createIssueComment(
      context.pr.number,
      `### 🚀 Merged into \`${context.pr.baseRef}\`\nAll ${status.total} CI check(s) passed.`
    );
  }

  return { merged: true, status };
}
