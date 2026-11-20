// ESLint with the Obsidian community-plugin rules (eslint-plugin-obsidianmd).
// Run: npm run lint
import { defineConfig, globalIgnores } from "eslint/config";
import obsidianmd from "eslint-plugin-obsidianmd";

export default defineConfig([
  globalIgnores([
    "node_modules",
    "main.js",
    "temp",
    ".claude",
    "scripts",
    "esbuild.config.mjs",
    "vitest.config.mts",
    "src/__tests__",
    "src/__mocks__",
  ]),
  ...obsidianmd.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.*"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // Deliberate, file-scoped exceptions. The obsidianmd config forbids inline
  // `eslint-disable` for these rules, so each lives here, next to its reason.
  // Keep this list short; never turn a rule off for all of src/.
  {
    files: ["src/main.ts"],
    rules: {
      // Owner decision: keep the default Mod+Shift+Space hotkey for "Show AI bar".
      // Removing it would silently take it away from existing users; the README
      // explains how to rebind it (Settings -> Hotkeys).
      "obsidianmd/commands/no-default-hotkeys": "off",
    },
  },
  {
    files: ["src/providers/transport.ts"],
    rules: {
      // requestUrl cannot stream. The CORS-safe transport uses fetch for
      // streaming and falls back to requestUrl when fetch is blocked.
      "no-restricted-globals": "off",
    },
  },
  {
    files: ["src/settings.ts"],
    rules: {
      // getSettingDefinitions() is the Obsidian 1.13 declarative settings API;
      // the pinned obsidian@1.12.3 typings do not include it. Revisit on upgrade.
      "obsidianmd/settings-tab/prefer-setting-definitions": "off",
    },
  },
  {
    files: ["src/providers/cli/types.ts"],
    rules: {
      // DEFAULT_VAULT_CONFIG_DIR is the one fallback for callers that cannot pass
      // app.vault.configDir (CLI read/write deny rules must name the config folder).
      "obsidianmd/hardcoded-config-path": "off",
    },
  },
]);
