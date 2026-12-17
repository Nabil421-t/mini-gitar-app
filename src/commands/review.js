/**
 * Flow 1: AI Code Review (`pull_request` trigger)
 * Reviews PR diff against `.myagent/rules.md` and posts a summary + inline comments.
 */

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

export function formatReviewBody(review) {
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

  return [
    `### 🤖 Mini Gitar Code Review`,
    `**Status:** ${verdictLabel} | **Risk:** ${riskBadge} | **Findings:** ${review.findings?.length || 0}`,
    "",
    review.summary,
    "",
    "#### Findings",
    findingsList,
    "",
    "_Reply `/fix` on this PR to auto-fix and verify tests, or `/merge` when all CI checks are green._",
  ].join("\n");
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

  const body = formatReviewBody(review);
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

  if (!config.dryRun) {
    try {
      await github.createPullRequestReview(context.pr.number, {
        body,
        event,
        comments: inlineComments,
      });
    } catch {
      // Fallback to issue comment if an inline line falls outside the diff hunk
      await github.createIssueComment(context.pr.number, body);
    }
  }

  return { review, body, inlineComments };
}
