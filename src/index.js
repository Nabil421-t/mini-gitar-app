#!/usr/bin/env node
import { assertGitHubConfig, assertLlmConfig, loadConfig } from "./config.js";
import { collectContext } from "./context.js";
import { GitHubClient } from "./github.js";
import { LlmClient } from "./llm.js";
import { runFix } from "./commands/fix.js";
import { runMerge } from "./commands/merge.js";
import { runReview } from "./commands/review.js";

const VALID_COMMANDS = new Set(["review", "fix", "merge"]);

async function main() {
  const command = (process.argv[2] || "").toLowerCase();
  if (!VALID_COMMANDS.has(command)) {
    console.error("Usage: node src/index.js <review|fix|merge>");
    process.exit(1);
  }

  const config = loadConfig(process.env);
  assertGitHubConfig(config);
  if (command !== "merge") {
    assertLlmConfig(config);
  }

  const github = new GitHubClient({
    token: config.githubToken,
    owner: config.owner,
    repo: config.repo,
  });

  const context = await collectContext({
    github,
    prNumber: config.prNumber,
    cwd: config.cwd,
    rulesPath: config.rulesPath,
  });

  if (command === "merge") {
    const result = await runMerge({ config, github, context });
    console.log(JSON.stringify({ command, ...result }, null, 2));
    return;
  }

  const llm = new LlmClient({
    provider: config.provider,
    model: config.model,
    apiKey: config.apiKey,
  });

  const result =
    command === "review"
      ? await runReview({ config, github, llm, context })
      : await runFix({ config, github, llm, context });

  console.log(JSON.stringify({ command, ok: true, summary: result.plan?.explanation || result.review?.summary }, null, 2));
}

main().catch((err) => {
  console.error(`[mini-gitar] Fatal error: ${err.message}`);
  process.exit(1);
});
