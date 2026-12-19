/**
 * Flow 1: AI Code Review (`pull_request` trigger)
 * Reviews PR diff against `.myagent/rules.md`, maintains a single live-updating
 * dashboard comment (`<!-- mini-gitar-dashboard -->`), and posts inline findings.
 */

export const DASHBOARD_MARKER = "<!-- mini-gitar-dashboard -->";

const REVIEW_SYSTEM_PROMPT = `You are Mini Gitar, a strict and concise AI code verification agent.
Review the pull request diff, changed files, and team rules.
Focus ONLY on real bugs, security flaws, broken invariants, or rule violations.
Return strict JSON matching this schema:
{
  "risk": "low" | "medium" | "high",
  "verdict": "approve" | "request_changes" | "comment",
  "summary": "2-4 sentence summary of the PR and any issues found",
  "findings": [
    {
      "path": "relative/file/path.js",
      "line": 12,
      "severity": "bug" | "important" | "nit",
      "title": "Short finding title",
      "body": "Clear explanation of the problem and how to fix it"
    }
  ]
}
If there are no issues, return "findings": [] and "verdict": "approve".`;

export function formatReviewBody(review, headSha = "") {
  const riskBadge = review.risk === "high" ? "🔴 High" : review.risk === "medium" ? "🟡 Medium" : "🟢 Low";
  const verdictLabel =
    review.verdict === "request_changes"
      ? "⚠️ Changes requested"
      : review.verdict === "approve"
        ? "✅ Approved"
        : "💬 Commented";

  const findingsList =
    review.findings?.length > 0
      ? review.findings
          .map((f) => `- **[${(f.severity || "bug").toUpperCase()}]** \`${f.path}:${f.line}\` — ${f.title}`)
          .join("\n")
      : "_No blocking issues found._";

  const shaNote = headSha ? ` | **Commit:** \`${headSha.slice(0, 7)}\`` : "";

  return [
    DASHBOARD_MARKER,
    `### 🤖 Mini Gitar Code Review`,
    `**Status:** ${verdictLabel} | **Risk:** ${riskBadge} | **Findings:** ${review.findings?.length || 0}${shaNote}`,
    "",
    review.summary,
    "",
    "#### Findings",
    findingsList,
    "",
    "_Reply `/fix` on this PR to auto-fix and verify tests, or `/merge` when all CI checks are green._",
  ].join("\n");
}

export async function upsertDashboardComment(github, prNumber, body) {
  if (typeof github.listIssueComments === "function" && typeof github.updateIssueComment === "function") {
    const existingComments = await github.listIssueComments(prNumber);
    const dashboard = (existingComments || []).find(
      (c) => typeof c.body === "string" && c.body.includes(DASHBOARD_MARKER)
    );
    if (dashboard) {
      await github.updateIssueComment(dashboard.id, body);
      return { action: "updated", commentId: dashboard.id };
    }
  }

  const created = await github.createIssueComment(prNumber, body);
  return { action: "created", commentId: created?.id ?? null };
}

export async function runReview({ config, github, llm, context }) {
  const userPrompt = [
    `PR #${context.pr.number}: ${context.pr.title}`,
    context.pr.body ? `Description:\n${context.pr.body}` : "",
    context.rules ? `Team Rules (.myagent/rules.md):\n${context.rules}` : "Team Rules: (none provided)",
    `Diff:\n${context.diff}`,
  ]
    .filter(Boolean)
    .join("\n\n---\n\n");

  const review = await llm.completeJson({
    systemPrompt: REVIEW_SYSTEM_PROMPT,
    userPrompt,
  });

  const body = formatReviewBody(review, context.pr.headSha);
  const inlineComments = (review.findings || [])
    .filter((f) => f.path && Number.isInteger(f.line) && f.line > 0)
    .map((f) => ({
      path: f.path,
      line: f.line,
      side: "RIGHT",
      body: `**[${(f.severity || "bug").toUpperCase()}] ${f.title}**\n\n${f.body}`,
    }));

  const event =
    review.verdict === "request_changes"
      ? "REQUEST_CHANGES"
      : review.verdict === "approve"
        ? "APPROVE"
        : "COMMENT";

  let dashboardResult = null;
  if (!config.dryRun) {
    dashboardResult = await upsertDashboardComment(github, context.pr.number, body);

    if (inlineComments.length > 0 || event !== "COMMENT") {
      try {
        await github.createPullRequestReview(context.pr.number, {
          body:
            event === "APPROVE"
              ? "✅ Mini Gitar approved this pull request."
              : event === "REQUEST_CHANGES"
                ? `⚠️ Mini Gitar requested changes (${inlineComments.length} inline finding(s)). See the dashboard comment above.`
                : "💬 Mini Gitar left inline review comments.",
          event,
          comments: inlineComments,
        });
      } catch {
        // Inline lines outside the diff hunk are already summarized in the dashboard comment
      }
    }
  }

  return { review, body, inlineComments, dashboardResult };
}
