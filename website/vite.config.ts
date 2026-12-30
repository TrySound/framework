import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      hayloft: fileURLToPath(new URL("../src/hayloft.ts", import.meta.url)),
    },
  },
});
