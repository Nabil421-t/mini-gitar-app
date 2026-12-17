import { readFile } from "node:fs/promises";
import path from "node:path";

const MAX_DIFF_CHARS = 30_000;
const MAX_FILE_CHARS = 12_000;

/**
 * Step A: Context Collector
 * Gathers PR metadata, diff, changed file contents, `.myagent/rules.md`, and CI check status.
 */
export async function readRulesFile(cwd, rulesPath = ".myagent/rules.md") {
  const fullPath = path.resolve(cwd, rulesPath);
  try {
    return await readFile(fullPath, "utf8");
  } catch (err) {
    if (err.code === "ENOENT") return "";
    throw err;
  }
}

export async function readChangedFiles(cwd, files) {
  const results = [];
  for (const file of files) {
    if (file.status === "removed") continue;
    const fullPath = path.resolve(cwd, file.filename);
    if (!fullPath.startsWith(path.resolve(cwd) + path.sep)) continue;
    try {
      const content = await readFile(fullPath, "utf8");
      results.push({
        path: file.filename,
        status: file.status,
        content: content.slice(0, MAX_FILE_CHARS),
      });
    } catch {
      // Skip binary or unreadable files
    }
  }
  return results;
}

export async function collectContext({ github, prNumber, cwd, rulesPath }) {
  const [pr, rawDiff, files, rules] = await Promise.all([
    github.getPullRequest(prNumber),
    github.getPullRequestDiff(prNumber),
    github.getPullRequestFiles(prNumber),
    readRulesFile(cwd, rulesPath),
  ]);

  const checkRunsResponse = await github.getCheckRuns(pr.head.sha);
  const checkRuns = (checkRunsResponse?.check_runs || []).map((run) => ({
    name: run.name,
    status: run.status,
    conclusion: run.conclusion,
    summary: run.output?.summary || "",
  }));

  const fileContents = await readChangedFiles(cwd, files);

  return {
    pr: {
      number: pr.number,
      title: pr.title,
      body: pr.body || "",
      headRef: pr.head.ref,
      headSha: pr.head.sha,
      baseRef: pr.base.ref,
    },
    diff: rawDiff.slice(0, MAX_DIFF_CHARS),
    files: fileContents,
    rules,
    checkRuns,
  };
}
