import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

const shellSuite = "src/components/dialogue/DialogueShell.test.tsx";

export default defineConfig({
  assetsInclude: ["**/*.wgsl"],
  plugins: [react(), tsconfigPaths()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url))
    }
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.ts"],
    projects: [
      // Avoid parsing thousands of stage CSS rules for each jsdom role query.
      // Browser smoke covers the real CSS. Other unit suites still load it.
      { extends: true, test: { name: "dialogue-shell", include: [shellSuite], css: false } },
      { extends: true, test: { name: "unit", exclude: [shellSuite], css: true } }
    ],
    maxWorkers: 2,
    testTimeout: 10_000,
    hookTimeout: 10_000,
    exclude: ["**/node_modules/**", "**/.next/**", ".cache/**", "ref/**", "artifacts/**", "**/.worktrees/**"]
  }
});
