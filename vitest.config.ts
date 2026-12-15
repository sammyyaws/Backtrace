import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Tests of the direct-provider path expect no backend probe; source.test.ts switches modes itself.
  test: { include: ["src/**/*.test.ts"], env: { NEXT_PUBLIC_MARKET_SOURCE: "direct" } },
});
