import { defineConfig } from "tsdown";

export default defineConfig({
  platform: "browser",
  outExtensions: () => ({ js: ".mjs", dts: ".d.mts" }),
  deps: {
    alwaysBundle: ["@preact/signals-core"],
    onlyBundle: ["@preact/signals-core"],
    onlyImport: [],
    dts: {
      alwaysBundle: ["@preact/signals-core"],
    },
  },
});
