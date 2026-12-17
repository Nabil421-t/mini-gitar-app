# Team Code Review Rules

Follow these rules on every pull request:

1. **No secrets in code:** Never hardcode API keys, tokens, or passwords. Always read them from environment variables.
2. **Validate external inputs:** Check required fields and types before processing user or webhook payloads.
3. **Preserve existing invariants:** When refactoring, never drop authorization, validation, or idempotency checks.
4. **Tests required:** Bug fixes and new logic must include or update unit tests covering the edge case.
5. **Clear error handling:** Return or raise clear, actionable error messages instead of silently swallowing exceptions.
