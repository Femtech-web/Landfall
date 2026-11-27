import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // Angular's decorators are TypeScript's legacy ones; the other tests are unaffected by the setting.
  esbuild: { tsconfigRaw: { compilerOptions: { experimentalDecorators: true } } },
  // The Angular component imports the package by name, as an app would; tests resolve it to the source.
  resolve: { alias: [{ find: /^@uselandfall\/widget$/, replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)) }] },
});
