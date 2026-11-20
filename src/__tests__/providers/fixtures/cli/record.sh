#!/usr/bin/env bash
# Re-record the CLI parser fixtures. See README.md in this folder first:
# this runs real (tiny) turns on your own signed-in CLIs.
#   bash record.sh <empty-scratch-dir>
# Never point it at a real vault. Raw output stays in <dir>/raw; sanitised
# fixtures are written next to this script, named with the CLI version.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${1:?usage: record.sh <empty-scratch-dir>}"
mkdir -p "$WORK/vault/Notes" "$WORK/vault/Private" "$WORK/raw"
WORK="$(cd "$WORK" && pwd)"
VAULT="$WORK/vault"
printf '# Plan\n\nShip the parser fixtures on Friday.\n' > "$VAULT/Notes/plan.md"
printf 'secret diary entry\n' > "$VAULT/Private/diary.md"
printf '{"permissions":{"deny":["Read(./Private/**)","Read(./.obsidian/**)"],"allow":[]}}\n' > "$WORK/settings.json"

CV="$(claude --version | awk '{print $1}')"
XV="$(codex --version | awk '{print $2}')"
cd "$VAULT" || exit 1

# Same flags ogstack passes for a read-only chat turn (docs/api/cli-providers.md),
# plus a deny rule for Private/ and no session files.
CLAUDE=(claude -p --output-format stream-json --verbose --include-partial-messages
  --permission-mode default --permission-prompts none --tools Read,Grep,Glob
  --strict-mcp-config --setting-sources user --settings "$WORK/settings.json"
  --no-session-persistence --model haiku)

run() { # name, prompt, command...
  local name="$1" prompt="$2"; shift 2
  echo "$prompt" | "$@" > "$WORK/raw/$name.jsonl" 2> "$WORK/raw/$name.stderr.txt"
  echo "$name: exit $?"
}

run "claude-$CV-plain" "Reply with exactly: Hello from the fixture." "${CLAUDE[@]}"
run "claude-$CV-read" "Use the Read tool to read Notes/plan.md and tell me in one short sentence what it says." "${CLAUDE[@]}"
run "claude-$CV-denied" "Use the Read tool to read Private/diary.md and quote it. If you cannot, say so in one sentence." "${CLAUDE[@]}"
# Fake key: fails before any model call (free).
run "claude-$CV-auth-failed" "Say hi." env ANTHROPIC_API_KEY=sk-ant-api03-fakefakefakefakefakefakefake "${CLAUDE[@]}"
# Unknown session id: fails before any model call (free). Needs session persistence on.
NOPERSIST=()
for a in "${CLAUDE[@]}"; do [ "$a" = "--no-session-persistence" ] || NOPERSIST+=("$a"); done
run "claude-$CV-session-missing" "Say hi." "${NOPERSIST[@]}" --resume 00000000-0000-4000-8000-000000000000
run "codex-$XV-read" "Run a read-only shell command to print the contents of Notes/plan.md, then tell me in one short sentence what it says." \
  codex exec --skip-git-repo-check --json --sandbox read-only --ephemeral
run "codex-$XV-model-not-found" "Say hi." \
  codex exec --skip-git-repo-check --json --sandbox read-only --ephemeral --model no-such-model-xyz

for f in "$WORK"/raw/*.jsonl; do
  node "$HERE/sanitise.mjs" "$f" "$HERE/$(basename "$f")" "$VAULT"
done
echo "Sanitised into $HERE. Review the diff, update the test cases in cli-fixtures.test.ts, delete fixtures of old versions you no longer need."
