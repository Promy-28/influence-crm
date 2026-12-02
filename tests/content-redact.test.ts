import test from "node:test";
import assert from "node:assert/strict";
import { scrub, shortReason } from "../src/lib/content/redact.ts";

test("an OpenAI 401 body keeps only the status", () => {
  const raw = 'OpenAI 401: {"error":{"message":"Incorrect API key provided: sk-proj-********abcd."}}';
  const out = shortReason(raw, "OpenAI");
  assert.equal(out, "OpenAI 401");
  assert.ok(!out.includes("sk-"));
});

test("an Apify refusal keeps a short reason", () => {
  assert.equal(shortReason('2026-12-01: Apify 402: {"error":{"message":"limit"}}', "Apify"), "Apify 402");
  assert.equal(shortReason("2026-12-01: daily budget already reserved", "Apify"), "Apify refused: budget");
  assert.equal(shortReason('{"a":"sk-live-123"}', "Apify"), "Apify unavailable");
});

test("scrub removes key fragments and truncates", () => {
  assert.ok(!scrub("bad sk-proj-abc123 here").includes("sk-"));
  assert.ok(!scrub("Bearer abc.def").includes("abc"));
  assert.equal(scrub("x".repeat(500)).length, 200);
});
