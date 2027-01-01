import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("src", import.meta.url))
    }
  },
  define: {
    __YTAF_DEBUG__: "false"
  },
  test: {
    include: ["src/**/*.test.ts"]
  }
});
