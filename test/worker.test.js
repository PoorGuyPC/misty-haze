import { describe, expect, it } from "vitest";
import worker from "../src/worker.js";

const TOKEN = "test-token-0123456789abcdef";

// Mock of the MISTY_AGENT Durable Object namespace. Records which session id
// was asked for and what request reached the stub, and answers 200.
function mockEnv(overrides = {}) {
	const calls = [];
	const env = {
		api_token: TOKEN,
		MISTY_AGENT: {
			idFromName(name) {
				return { name };
			},
			get(id) {
				return {
					async fetch(request) {
						const body =
							request.method === "GET" || request.method === "HEAD"
								? null
								: await request.text();
						calls.push({ id: id.name, url: new URL(request.url), method: request.method, body });
						return new Response("forwarded", { status: 200 });
					},
				};
			},
		},
		...overrides,
	};
	return { env, calls };
}

function req(path, { method = "GET", token, auth, body } = {}) {
	const headers = new Headers();
	if (auth !== undefined) headers.set("authorization", auth);
	else if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
	if (body !== undefined) headers.set("content-type", "application/json");
	return new Request(`https://misty.example${path}`, { method, headers, body });
}

const GATED_PATHS = [
	"/stream",
	"/message",
	"/control",
	"/diagnostics",
	"/state",
	"/history",
	"/agent/state",
	"/api/state",
	"/api/chat",
];

describe("token check (authorized)", () => {
	it("fails closed when the api_token secret is missing", async () => {
		const { env, calls } = mockEnv({ api_token: undefined });
		const res = await worker.fetch(req("/state", { token: TOKEN }), env);
		expect(res.status).toBe(401);
		expect(await res.json()).toEqual({ error: "Unauthorized" });
		expect(calls).toHaveLength(0);
	});

	it("fails closed when the api_token secret is empty", async () => {
		const { env, calls } = mockEnv({ api_token: "" });
		const res = await worker.fetch(req("/state", { auth: "Bearer " }), env);
		expect(res.status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("fails closed when the api_token secret is not a string", async () => {
		const { env, calls } = mockEnv({ api_token: 12345 });
		const res = await worker.fetch(req("/state", { token: "12345" }), env);
		expect(res.status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("rejects a request with no Authorization header", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/state"), env);
		expect(res.status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("rejects a token of the wrong length", async () => {
		const { env, calls } = mockEnv();
		for (const token of [TOKEN.slice(0, -1), TOKEN + "x", "x"]) {
			const res = await worker.fetch(req("/state", { token }), env);
			expect(res.status).toBe(401);
		}
		expect(calls).toHaveLength(0);
	});

	it("rejects a wrong token of the right length", async () => {
		const { env, calls } = mockEnv();
		const wrong = TOKEN.slice(0, -1) + (TOKEN.endsWith("f") ? "e" : "f");
		expect(wrong).toHaveLength(TOKEN.length);
		const res = await worker.fetch(req("/state", { token: wrong }), env);
		expect(res.status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("rejects the right token without the Bearer scheme", async () => {
		const { env, calls } = mockEnv();
		for (const auth of [
			TOKEN,
			`Basic ${TOKEN}`,
			`Bearer${TOKEN}`,
			`Bearer ${TOKEN} extra`,
			`Bearer ${TOKEN},Bearer ${TOKEN}`,
			`Token ${TOKEN}`,
		]) {
			const res = await worker.fetch(req("/state", { auth }), env);
			expect(res.status, auth).toBe(401);
		}
		expect(calls).toHaveLength(0);
	});

	it("treats the Bearer scheme name case-insensitively (RFC 9110 11.1)", async () => {
		const { env, calls } = mockEnv();
		for (const auth of [`bearer ${TOKEN}`, `BEARER ${TOKEN}`, `Bearer  ${TOKEN}`]) {
			const res = await worker.fetch(req("/state", { auth }), env);
			expect(res.status, auth).toBe(200);
		}
		expect(calls).toHaveLength(3);
	});

	it("does not accept a token that only differs in case", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/state", { token: TOKEN.toUpperCase() }), env);
		expect(res.status).toBe(401);
		expect(calls).toHaveLength(0);
	});

	it("accepts the right token and forwards to the agent", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/state", { token: TOKEN }), env);
		expect(res.status).toBe(200);
		expect(await res.text()).toBe("forwarded");
		expect(calls).toHaveLength(1);
		expect(calls[0].url.pathname).toBe("/state");
	});
});

describe("router", () => {
	for (const path of GATED_PATHS) {
		it(`${path} -> 401 without a token`, async () => {
			const { env, calls } = mockEnv();
			for (const method of ["GET", "POST"]) {
				const res = await worker.fetch(
					req(path, { method, body: method === "POST" ? "{}" : undefined }),
					env,
				);
				expect(res.status).toBe(401);
				expect(res.headers.get("access-control-allow-origin")).toBe("*");
			}
			expect(calls).toHaveLength(0);
		});
	}

	it("OPTIONS -> 204 with CORS headers, no token needed", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/api/chat", { method: "OPTIONS" }), env);
		expect(res.status).toBe(204);
		expect(res.headers.get("access-control-allow-origin")).toBe("*");
		expect(res.headers.get("access-control-allow-headers")).toContain("authorization");
		expect(res.headers.get("access-control-allow-methods")).toContain("POST");
		expect(calls).toHaveLength(0);
	});

	it("/ -> plain-text banner, no token needed", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/"), env);
		expect(res.status).toBe(200);
		expect(res.headers.get("content-type")).toContain("text/plain");
		expect(await res.text()).toMatch(/^Misty Haze \d+\.\d+\.\d+ agentic AI online$/);
		expect(calls).toHaveLength(0);
	});

	it("unknown paths get the banner and never reach the agent", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(req("/chat", { method: "POST", body: "{}" }), env);
		expect(res.status).toBe(200);
		expect(await res.text()).toMatch(/agentic AI online/);
		expect(calls).toHaveLength(0);
	});

	// Odd spellings of a gated path must either be gated or get the banner;
	// none may reach the agent without a token.
	it("path tricks never reach the agent without a token", async () => {
		const { env, calls } = mockEnv();
		for (const path of [
			"/api/../state",
			"/api/%2e%2e/state",
			"/x/../history",
			"//api/state",
			"/api%2Fstate",
			"/API/state",
			"/State",
			"/state/",
			"/api",
			"/agent",
			"/telemetry",
			"/chat",
		]) {
			const res = await worker.fetch(req(path, { method: "POST", body: "{}" }), env);
			expect([200, 401], path).toContain(res.status);
			if (res.status === 200) expect(await res.text(), path).toMatch(/agentic AI online/);
		}
		expect(calls).toHaveLength(0);
	});

	it("strips /agent and /api prefixes before forwarding", async () => {
		const { env, calls } = mockEnv();
		await worker.fetch(req("/agent/history", { token: TOKEN }), env);
		await worker.fetch(req("/api/telemetry", { token: TOKEN }), env);
		expect(calls.map((c) => c.url.pathname)).toEqual(["/history", "/telemetry"]);
	});

	it("uses the session query param for the Durable Object id", async () => {
		const { env, calls } = mockEnv();
		await worker.fetch(req("/state?session=abc", { token: TOKEN }), env);
		await worker.fetch(req("/state", { token: TOKEN }), env);
		expect(calls.map((c) => c.id)).toEqual(["session:abc", "session:default"]);
		expect(calls[0].url.searchParams.get("session")).toBe("abc");
	});

	it("forwards the method and body of a POST", async () => {
		const { env, calls } = mockEnv();
		const payload = JSON.stringify({ content: "hi" });
		await worker.fetch(req("/message", { method: "POST", token: TOKEN, body: payload }), env);
		expect(calls[0].method).toBe("POST");
		expect(calls[0].body).toBe(payload);
	});

	// Current behaviour only. Work item 3 (compat route for the clients) will
	// change what /api/chat does; update this test then.
	it("/api/chat with a token is forwarded to the agent as /chat (no compat route yet)", async () => {
		const { env, calls } = mockEnv();
		const res = await worker.fetch(
			req("/api/chat", { method: "POST", token: TOKEN, body: '{"messages":[]}' }),
			env,
		);
		expect(res.status).toBe(200);
		expect(calls[0].url.pathname).toBe("/chat");
	});
});
