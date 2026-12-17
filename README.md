# Mini Gitar Agent MVP (Node.js)

A **serverless GitHub Actions AI Agent** built with **Node.js 22** (zero external runtime dependencies) that automates:
1. **AI Code Review** on every `pull_request` using your team's `.myagent/rules.md`.
2. **Auto-Fix (`/fix`)** — generates minimal code fixes via LLM, verifies them locally with `npm test` (auto-reverts if tests fail), and pushes a fix commit to the PR branch.
3. **Safe Merge (`/merge`)** — verifies every CI check is green before approving and squash-merging into `main`.

## Architecture

- **Triggers:** [.github/workflows/my-agent.yml](.github/workflows/my-agent.yml) (`pull_request`, `issue_comment: /fix`, `issue_comment: /merge`)
- **Step A — Context Collector:** [src/context.js](src/context.js) (PR diff, changed files, `.myagent/rules.md`, CI check runs)
- **Step B — Agent Script + LLM API:** [src/llm.js](src/llm.js) (supports `gemini`, `openai`, `anthropic`) + [src/commands/](src/commands/)
- **Step C — Local Test Verifier:** [src/verifier.js](src/verifier.js) (safe path validation, test execution, automatic rollback on failure)
- **Guardrail:** [.github/workflows/test.yml](.github/workflows/test.yml) + GitHub Branch Ruleset (`require-tests`)

## Quick Setup (GitHub)

1. Push this repository to GitHub.
2. In your repo's **Settings → Secrets and variables → Actions**, add your LLM API key secret:
   - `GEMINI_API_KEY` *(default provider: `gemini`)*
   - or `OPENAI_API_KEY` (and set repository variable `LLM_PROVIDER=openai`)
   - or `ANTHROPIC_API_KEY` (and set repository variable `LLM_PROVIDER=anthropic`)
3. In **Settings → Actions → General → Workflow permissions**, select **Read and write permissions** and check **Allow GitHub Actions to create and approve pull requests**.
4. *(Recommended guardrail)* In **Settings → Rules → Rulesets**, create a branch ruleset `require-tests` targeting `main` and require the `test` status check to pass.

## Usage on Any Pull Request

- **Open a PR:** Mini Gitar automatically reviews the diff against `.myagent/rules.md` and posts a summary + inline comments.
- **Comment `/fix` (or `/fix <extra instructions>`):** Mini Gitar edits the code, runs `npm test` in the runner sandbox, and pushes a commit only if tests pass.
- **Comment `/merge`:** Mini Gitar checks that all CI checks are green, approves the PR, and squash-merges it into `main`.

## Local Development & Tests

```bash
npm test
```
