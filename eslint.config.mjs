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
    "vitest.config.ts",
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
]);
