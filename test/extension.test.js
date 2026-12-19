import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { registerSrezaiExtension } from "../src/index.js";
import { loadSrezaiConfig, resolveSrezaiApiKey, saveSrezaiConfig } from "../src/config.js";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  };
}

function fakePi() {
  const tools = new Map();
  const commands = new Map();
  return {
    tools,
    commands,
    registerTool(tool) {
      tools.set(tool.name, tool);
    },
    registerCommand(name, command) {
      commands.set(name, command);
    },
  };
}

function stubFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    return handler(url, body);
  };
  return { calls, fetchImpl };
}

const signal = () => new AbortController().signal;

test("registers web_search and fetch_content and the setup command", () => {
  const pi = fakePi();
  registerSrezaiExtension(pi, { configPath: "/tmp/nonexistent-srezai-test.json", env: {}, fetchImpl: async () => jsonResponse({}) });
  assert.ok(pi.tools.has("web_search"));
  assert.ok(pi.tools.has("fetch_content"));
  assert.ok(pi.commands.has("srezai-setup"));
});

test("web_search calls the srezAI search endpoint and formats citeable results", async () => {
  const { calls, fetchImpl } = stubFetch(() =>
    jsonResponse({
      query: "hello",
      results: [
        { url: "https://example.com/a", title: "Example A", content: "Snippet A", publishedDate: "2026-12-01" },
        { url: "https://example.com/b", title: "Example B", content: "Snippet B" },
      ],
      meta: { tookMs: 42 },
    }),
  );
  const pi = fakePi();
  registerSrezaiExtension(pi, { configPath: "/tmp/nonexistent-srezai-test.json", env: { SREZAI_API_KEY: "test-key" }, fetchImpl });
  const tool = pi.tools.get("web_search");

  const updates = [];
  const result = await tool.execute("call-1", { query: "hello", num: 2 }, signal(), (update) => updates.push(update));

  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/api\/v1\/search$/u);
  assert.deepEqual(calls[0].body, { query: "hello", num: 2 });
  assert.equal(calls[0].headers.Authorization, "Bearer test-key");
  assert.match(result.content[0].text, /srezAI search results for: hello/u);
  assert.match(result.content[0].text, /https:\/\/example\.com\/a/u);
  assert.match(result.content[0].text, /Published: 2026-12-01/u);
  assert.equal(result.details.resultCount, 2);
  assert.equal(result.details.phase, "complete");
  assert.equal(updates[0].details.phase, "running");
});

test("fetch_content reads pages as Markdown and reports per-URL failures", async () => {
  const { calls, fetchImpl } = stubFetch((_url, body) => {
    if (body.url.endsWith("/ok")) {
      return jsonResponse({
        url: body.url,
        title: "OK page",
        markdown: "# OK\n\nHello \u001b[31mworld\u001b[0m",
        truncated: false,
        meta: {},
      });
    }
    return jsonResponse({ detail: "bad key" }, 401);
  });
  const pi = fakePi();
  registerSrezaiExtension(pi, { configPath: "/tmp/nonexistent-srezai-test.json", env: { SREZAI_API_KEY: "test-key" }, fetchImpl });
  const tool = pi.tools.get("fetch_content");

  const result = await tool.execute(
    "call-2",
    { urls: ["https://example.com/ok", "https://example.com/denied"], max_chars: 10_000 },
    signal(),
  );

  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.maxChars, 10_000);
  assert.match(result.content[0].text, /BEGIN UNTRUSTED PAGE CONTENT/u);
  assert.match(result.content[0].text, /Hello world/u);
  assert.match(result.content[0].text, /Failed URLs/u);
  assert.match(result.content[0].text, /HTTP 401/u);
  assert.equal(result.details.resultCount, 1);
  assert.equal(result.details.phase, "complete");
  assert.equal(JSON.stringify(result).includes("test-key"), false);
});

test("web_search fails with an actionable error when no key is configured", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-srezai-"));
  try {
    const pi = fakePi();
    registerSrezaiExtension(pi, { configPath: join(dir, "srezai.json"), env: {}, fetchImpl: async () => jsonResponse({}) });
    await assert.rejects(
      () => pi.tools.get("web_search").execute("call", { query: "hello" }, signal()),
      /not configured.*\/srezai-setup/u,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("config round-trip keeps the key in a private file and env wins", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pi-srezai-"));
  try {
    const path = join(dir, "srezai.json");
    await saveSrezaiConfig(path, "file-key");
    assert.deepEqual(await loadSrezaiConfig(path), { apiKey: "file-key" });
    assert.equal(await resolveSrezaiApiKey({ configPath: path, env: {} }), "file-key");
    assert.equal(await resolveSrezaiApiKey({ configPath: path, env: { SREZAI_API_KEY: "env-key" } }), "env-key");
    const { stat } = await import("node:fs/promises");
    assert.equal((await stat(path)).mode & 0o777, 0o600);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
