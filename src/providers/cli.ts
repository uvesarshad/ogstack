// CLI providers: run a locally installed agent CLI (Claude Code, Codex, Gemini
// CLI) as a child process and stream its reply. This file is the public entry
// point; the code lives in src/providers/cli/ (one module per concern). Trust
// boundary, flags and lifecycle rules are documented in
// docs/api/cli-providers.md — read it before changing anything there, those
// files are security-sensitive.

export * from "./cli/types";
export * from "./cli/binary";
export * from "./cli/prompt";
export * from "./cli/args";
export * from "./cli/env";
export * from "./cli/windows";
export * from "./cli/parsers";
export * from "./cli/errors";
export * from "./cli/run";
export * from "./cli/run-files";
export * from "./cli/status";
