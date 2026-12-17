import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function runGit(args, cwd = process.cwd()) {
  const { stdout, stderr } = await execFileAsync("git", args, { cwd });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

export async function configureBotIdentity(cwd = process.cwd()) {
  await runGit(["config", "user.name", "mini-gitar-agent[bot]"], cwd);
  await runGit(["config", "user.email", "mini-gitar-agent[bot]@users.noreply.github.com"], cwd);
}

export async function commitAndPush({ files, message, branch, cwd = process.cwd() }) {
  await configureBotIdentity(cwd);
  await runGit(["add", "--", ...files], cwd);

  const status = await runGit(["status", "--porcelain"], cwd);
  if (!status.stdout) {
    return { pushed: false, sha: null };
  }

  await runGit(["commit", "-m", message], cwd);
  const { stdout: sha } = await runGit(["rev-parse", "--short", "HEAD"], cwd);
  await runGit(["push", "origin", `HEAD:${branch}`], cwd);
  return { pushed: true, sha };
}
