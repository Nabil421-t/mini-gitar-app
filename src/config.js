/**
 * Runtime configuration loader for Mini Gitar Agent.
 * Reads GitHub Actions environment variables and optional overrides.
 */

const DEFAULT_MODELS = {
  gemini: "gemini-3.5-flash-lite",
  openai: "gpt-4o-mini",
  anthropic: "claude-sonnet-4-20250514",
};

export function parseRepository(raw = "") {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const [owner = "", repo = ""] = cleaned.split("/");
  return { owner, repo };
}

export function loadConfig(env = process.env) {
  const { owner, repo } = parseRepository(env.GITHUB_REPOSITORY || "");
  const prNumber = Number(env.PR_NUMBER || 0);
  const provider = (env.LLM_PROVIDER || "gemini").toLowerCase();

  if (!DEFAULT_MODELS[provider]) {
    throw new Error(`Unsupported LLM_PROVIDER "${provider}". Use: gemini, openai, or anthropic.`);
  }

  const apiKey =
    provider === "gemini"
      ? env.GEMINI_API_KEY
      : provider === "openai"
        ? env.OPENAI_API_KEY
        : env.ANTHROPIC_API_KEY;

  return {
    owner,
    repo,
    prNumber,
    githubToken: env.GITHUB_TOKEN || "",
    provider,
    model: env.LLM_MODEL || DEFAULT_MODELS[provider],
    apiKey: apiKey || "",
    testCommand: env.TEST_COMMAND || "npm test",
    rulesPath: env.AGENT_RULES_PATH || ".myagent/rules.md",
    commentBody: env.COMMENT_BODY || "",
    dryRun: env.DRY_RUN === "true",
    cwd: env.AGENT_CWD || process.cwd(),
  };
}

export function assertGitHubConfig(config) {
  if (!config.githubToken) {
    throw new Error("Missing GITHUB_TOKEN environment variable.");
  }
  if (!config.owner || !config.repo) {
    throw new Error('Missing GITHUB_REPOSITORY (expected "owner/repo").');
  }
  if (!Number.isInteger(config.prNumber) || config.prNumber <= 0) {
    throw new Error("Missing or invalid PR_NUMBER.");
  }
}

export function assertLlmConfig(config) {
  if (!config.apiKey) {
    const keyName =
      config.provider === "gemini"
        ? "GEMINI_API_KEY"
        : config.provider === "openai"
          ? "OPENAI_API_KEY"
          : "ANTHROPIC_API_KEY";
    throw new Error(`Missing ${keyName} for LLM provider "${config.provider}".`);
  }
}
