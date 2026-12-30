import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  // Keep Microlighter's on-demand grammar imports available in dev and builds.
  optimizeDeps: {
    exclude: ["microlighter"],
  },
  build: {
    dynamicImportVarsOptions: {
      include: /microlighter\/dist\/grammar-dependencies\.js$/,
      exclude: [],
    },
  },
  resolve: {
    alias: {
      hayloft: fileURLToPath(new URL("../src/hayloft.ts", import.meta.url)),
    },
  },
});
