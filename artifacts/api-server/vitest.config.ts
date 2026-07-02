import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    // Access-control tests seed and read shared rows in the real database, so
    // run test files serially to avoid cross-file interference.
    fileParallelism: false,
    env: {
      DEMO_MODE: "false",
      NODE_ENV: "test",
    },
  },
});
