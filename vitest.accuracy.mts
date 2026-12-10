import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** `npm run cv:accuracy`: measures the CV reader on test/fixtures/cv (private ones stay local). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["test/cv/**/*.test.ts"], reporters: ["default"] },
});
