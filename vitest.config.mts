import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // The ESCO index takes a second or two to build in each worker under a full parallel run.
  test: { testTimeout: 30_000, include: ["src/**/*.test.ts", "src/**/*.test.tsx", "test/cv/baseline.test.ts", "test/cv/universal.test.ts", "test/cv/flow.test.ts"] },
});
