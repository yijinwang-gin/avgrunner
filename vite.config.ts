import vinext from "vinext";
import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import hostingConfig from "./.openai/hosting.json";

// Public source checkout: the AVG app does not use connector integrations.
// Tool-managed connector preview session/RPC scaffolding is intentionally absent.
export default defineConfig({
  plugins: [vinext(), cloudflare({
    viteEnvironment: {name: "rsc", childEnvironments: ["ssr"]},
    inspectorPort: false,
    config: {
      main: "./worker/index.ts",
      compatibility_flags: ["nodejs_compat"],
      r2_buckets: hostingConfig.r2 ? [{binding:hostingConfig.r2,bucket_name:"avg-product-atlas-local"}] : [],
    },
  })],
});
