import { exec } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execAsync = promisify(exec);

const PROTECTED_PREFIXES = [".github/workflows/", ".myagent/"];

/**
 * Step C: Local Test Verifier
 * Supports targeted search/replace `patches` for existing files (avoiding
 * full-file rewrites) and `content` for creating new files. Runs `testCommand`
 * and automatically rolls back every file if any patch or test fails.
 */
function resolveSafePath(cwd, relativePath) {
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (PROTECTED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    throw new Error(`Refused edit to protected path: "${relativePath}"`);
  }
  const root = path.resolve(cwd);
  const target = path.resolve(root, relativePath);
  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Refused unsafe path outside repository: "${relativePath}"`);
  }
  return target;
}

export function applyPatchesToText(filePath, original, patches) {
  let updated = original;
  for (const patch of patches) {
    if (typeof patch?.search !== "string" || patch.search.length === 0) {
      throw new Error(`Invalid empty search block in "${filePath}"`);
    }
    if (typeof patch?.replace !== "string") {
      throw new Error(`Invalid replace block in "${filePath}"`);
    }

    const firstIdx = updated.indexOf(patch.search);
    if (firstIdx === -1) {
      throw new Error(`Patch search block not found in "${filePath}"`);
    }
    const secondIdx = updated.indexOf(patch.search, firstIdx + patch.search.length);
    if (secondIdx !== -1) {
      throw new Error(`Patch search block matched multiple times in "${filePath}"; include more surrounding lines`);
    }

    updated = updated.slice(0, firstIdx) + patch.replace + updated.slice(firstIdx + patch.search.length);
  }
  return updated;
}

export async function applyEdits(cwd, edits) {
  const backups = [];
  try {
    for (const edit of edits) {
      const target = resolveSafePath(cwd, edit.path);
      let previousContent = null;
      try {
        previousContent = await readFile(target, "utf8");
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }

      let nextContent;
      if (Array.isArray(edit.patches) && edit.patches.length > 0) {
        if (previousContent === null) {
          throw new Error(`Cannot apply patches to missing file "${edit.path}"`);
        }
        nextContent = applyPatchesToText(edit.path, previousContent, edit.patches);
      } else if (typeof edit.content === "string") {
        nextContent = edit.content;
      } else {
        throw new Error(`Edit for "${edit.path}" must provide either "patches" or "content"`);
      }

      backups.push({ target, previousContent });
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, nextContent, "utf8");
    }
    return backups;
  } catch (err) {
    await rollbackEdits(backups);
    throw err;
  }
}

export async function rollbackEdits(backups) {
  for (const { target, previousContent } of [...backups].reverse()) {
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

  let backups;
  try {
    backups = await applyEdits(cwd, edits);
  } catch (err) {
    if (/unsafe path|protected path/i.test(err.message)) {
      throw err;
    }
    return { passed: false, appliedFiles: [], testOutput: `Failed to apply patches: ${err.message}` };
  }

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
