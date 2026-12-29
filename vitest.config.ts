import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@engine": path.resolve("backend/engine/index.js"), "@": path.resolve(".") } },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
