import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** `npm run etalon`: the SPEC D2 measurement on the etalon's real ads (test/etalon). */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { testTimeout: 120_000, include: ["test/etalon/*.test.ts"] },
});
