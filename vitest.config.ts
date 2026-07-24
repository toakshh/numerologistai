import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    // Frontend (TypeScript) tests only. The backend has its own node:test suite.
    include: ["test/**/*.test.ts", "lib/**/*.test.ts", "components/**/*.test.ts"],
    exclude: ["backend/**", "node_modules/**", "android/**", ".next/**"],
  },
});
