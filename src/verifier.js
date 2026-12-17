import { exec } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(exec);

/**
 * Step C: Local Test Verifier
 * Applies LLM-proposed file edits inside `cwd`, runs `testCommand`,
 * and automatically rolls back every file if tests fail.
 */
function resolveSafePath(cwd, relativePath) {
  const root = path.resolve(cwd);
  const target = path.resolve(root, relativePath);
  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Refused unsafe path outside repository: "${relativePath}"`);
  }
  return target;
}

export async function applyEdits(cwd, edits) {
  const backups = [];
  for (const edit of edits) {
    const target = resolveSafePath(cwd, edit.path);
    let previousContent = null;
    try {
      previousContent = await readFile(target, "utf8");
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    backups.push({ target, previousContent });

    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, edit.content, "utf8");
  }
  return backups;
}

export async function rollbackEdits(backups) {
  for (const { target, previousContent } of backups.reverse()) {
    if (previousContent === null) {
      await rm(target, { force: true });
    } else {
      await writeFile(target, previousContent, "utf8");
    }
  }
}

export async function runTestCommand(testCommand, cwd) {
  try {
    const { stdout, stderr } = await execAsync(testCommand, {
      cwd,
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return { passed: true, output: `${stdout}\n${stderr}`.trim() };
  } catch (err) {
    const output = `${err.stdout || ""}\n${err.stderr || ""}\n${err.message || ""}`.trim();
    return { passed: false, output };
  }
}

export async function applyAndVerify({ cwd, edits, testCommand, runTests = runTestCommand }) {
  if (!Array.isArray(edits) || edits.length === 0) {
    return { passed: false, appliedFiles: [], testOutput: "No file edits were proposed." };
  }

  const backups = await applyEdits(cwd, edits);
  const result = await runTests(testCommand, cwd);

  if (!result.passed) {
    await rollbackEdits(backups);
    return {
      passed: false,
      appliedFiles: [],
      testOutput: result.output,
    };
  }

  return {
    passed: true,
    appliedFiles: edits.map((e) => e.path),
    testOutput: result.output,
  };
}
