import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

// Runs the tests inside workerd (the Workers runtime). No wrangler config is
// loaded, so no real AI, Browser, D1 or Durable Object bindings are created:
// each test passes its own mock env to the Worker's fetch handler.
export default defineConfig({
	plugins: [
		cloudflareTest({
			miniflare: {
				compatibilityDate: "2026-03-24",
			},
		}),
	],
	test: {
		include: ["test/**/*.test.js"],
	},
});
