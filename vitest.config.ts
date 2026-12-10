import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "next/font/local": fileURLToPath(new URL("./src/test/next-font-local.ts", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    // See src/test/setup.ts: heavy render tests exceeded 5 s only when the machine was saturated (load average ~28).
    testTimeout: 20_000,
    include: ["src/**/*.test.{ts,tsx}", "tests/leak/**/*.test.ts", "tests/release/**/*.test.ts"],
  },
});
