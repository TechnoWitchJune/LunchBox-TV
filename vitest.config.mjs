import { defineConfig } from "vitest/config";

export default defineConfig({
  // Components use the automatic JSX runtime (as @vitejs/plugin-react does
  // for the app), so component tests need no React import.
  esbuild: { jsx: "automatic" },
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    include: ["src/**/*.test.{js,jsx}", "test/**/*.test.{js,jsx}"],
    environment: "node",
  },
});
