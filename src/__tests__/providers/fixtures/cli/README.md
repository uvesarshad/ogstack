# Recorded CLI transcripts

Real stdout from the agent CLIs, used as parser fixtures by
`src/__tests__/providers/cli-fixtures.test.ts` (audit A11). File names carry
the CLI version that produced them.

| File | What happened |
|---|---|
| `claude-2.1.329-plain.jsonl` | One-line reply, subscription login, no tools used |
| `claude-2.1.329-read.jsonl` | Read tool on `Notes/plan.md`, then a reply |
| `claude-2.1.329-denied.jsonl` | Read of `Private/diary.md` refused by a settings deny rule; thinking block; `permission_denials` in the result |
| `claude-2.1.329-auth-failed.jsonl` | Fake API key in the environment: `apiKeySource: ANTHROPIC_API_KEY`, `<synthetic>` error message, `authentication_failed`, exit 1 |
| `claude-2.1.329-session-missing.jsonl` | `--resume` with an unknown session id: only a `result` with `errors[]`, exit 1 |
| `claude-2.1.322-unrestricted-tools.jsonl` | Trimmed by hand, not a full recording: the `system/init` tool list Claude Code 2.1.322 reported live (26-11-11) with the old `--disallowedTools` flags (18 tools beyond Read/Grep/Glob), plus a one-line reply. Pins the tool-list safety check (A13): ogstack must refuse a run whose init lists tools outside its allow-list |
| `codex-0.169.0-read.jsonl` | Codex ran `cat Notes/plan.md` in the read-only sandbox, then replied |
| `codex-0.169.0-model-not-found.jsonl` | Unknown model: `turn.failed`, exit 1 |
| `*.stderr.txt` | stderr of the two Claude failures, for reference (not replayed) |

## How they were recorded (2026-11-20, macOS)
- Throwaway folder with `Notes/plan.md` and `Private/diary.md`; never a real vault.
- Claude Code 2.1.329, `--model haiku`, with the flags ogstack uses for a
  read-only chat turn plus `--tools Read,Grep,Glob`, `--permission-prompts none`,
  `--no-session-persistence` and a `--settings` file denying `Read(./Private/**)`.
- Codex 0.169.0 with `exec --skip-git-repo-check --json --sandbox read-only --ephemeral`.
- The auth failure used a fake `ANTHROPIC_API_KEY` and the missing session an
  all-zero uuid; both fail before any model call.
- Gemini CLI was not installed, so there is no Gemini fixture yet.

## Sanitising
`sanitise.mjs` rewrites each raw transcript before it is committed:
the vault path becomes `/vault` and the home folder `/home/user`; Claude's
init event keeps only the fields the parsers or a reader need (the command,
skill, plugin, agent and memory lists are dropped); hook events keep their
structure but not their output; request ids, emails, org and account ids
and credential expiry are dropped; thinking signatures become `redacted`;
streamed tool input is joined into one delta per block (the path is split
across chunks otherwise). Event order and the ids the parsers use are kept.
A test fails if a fixture contains a local path, account field or request id.

## Re-recording (after a CLI update)
1. Sign in to the CLIs you want to record. Expect ~3 tiny paid turns per run.
2. `bash record.sh <empty scratch folder>` from anywhere (needs `claude`,
   `codex` and `node` on PATH). It writes version-named fixtures here.
3. Read the new files, add or update the matching cases in
   `cli-fixtures.test.ts`, and run that test. Keep older-version fixtures only
   while ogstack still supports that version.
4. If an event shape changed, update `src/providers/cli/parsers.ts` and
   `docs/api/cli-output.md`.
