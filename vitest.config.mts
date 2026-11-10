import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", ".claude/**"],
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/__mocks__/obsidian-globals.ts"],
  },
  resolve: {
    alias: {
      obsidian: path.resolve(import.meta.dirname, "src/__mocks__/obsidian.ts"),
    },
  },
});
