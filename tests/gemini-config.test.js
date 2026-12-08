const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const repoRoot = path.resolve(__dirname, "..");
const config = require(path.join(repoRoot, "gemini-config.js"));

function read(file) {
  return fs.readFileSync(path.join(repoRoot, file), "utf8");
}

function unavailable(status, errorStatus, message) {
  return {
    status,
    data: {
      error: {
        status: errorStatus,
        message
      }
    }
  };
}

test("default model is stable flash-lite and is the recommended first option", () => {
  assert.equal(config.DEFAULT_MODEL, "gemini-2.5-flash-lite");
  assert.equal(config.modelOptions[0].id, config.DEFAULT_MODEL);
  assert.equal(config.modelOptions[0].recommended, true);
  assert.deepEqual(
    config.modelOptions.map((option) => option.id),
    ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-flash-latest"]
  );
});

test("legacy and retired model ids migrate to the stable default", () => {
  for (const legacy of [
    "gemini-3.1-flash-lite",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-1.5-flash",
    "gemini-1.5-flash-8b"
  ]) {
    assert.deepEqual(config.resolveModel(legacy), {
      model: config.DEFAULT_MODEL,
      previousModel: legacy,
      migrated: true,
      reason: "legacy"
    });
  }
});

test("supported model choices are preserved", () => {
  for (const model of config.supportedModelIds) {
    assert.deepEqual(config.resolveModel(model), {
      model,
      previousModel: model,
      migrated: false,
      reason: "supported"
    });
  }
});

test("missing or unknown model values resolve safely", () => {
  assert.deepEqual(config.resolveModel(""), {
    model: config.DEFAULT_MODEL,
    previousModel: "",
    migrated: false,
    reason: "empty"
  });
  assert.deepEqual(config.resolveModel("  gemini-2.5-flash  "), {
    model: "gemini-2.5-flash",
    previousModel: "gemini-2.5-flash",
    migrated: false,
    reason: "supported"
  });
  assert.deepEqual(config.resolveModel("made-up-model"), {
    model: config.DEFAULT_MODEL,
    previousModel: "made-up-model",
    migrated: true,
    reason: "unsupported"
  });
});

test("model-unavailable classification is narrow", () => {
  assert.equal(
    config.isModelUnavailableError(unavailable(404, "NOT_FOUND", "models/gemini-old is not found for API version v1beta")),
    true
  );
  assert.equal(
    config.isModelUnavailableError(unavailable(400, "NOT_FOUND", "Model gemini-old is not found")),
    true
  );
  assert.equal(config.isModelUnavailableError(unavailable(401, "UNAUTHENTICATED", "API key not valid")), false);
  assert.equal(config.isModelUnavailableError(unavailable(400, "INVALID_ARGUMENT", "Invalid JSON payload received")), false);
  assert.equal(config.isModelUnavailableError(unavailable(429, "RESOURCE_EXHAUSTED", "Quota exceeded")), false);
  assert.equal(config.isModelUnavailableError(unavailable(400, "FAILED_PRECONDITION", "inline_data is malformed")), false);
});

test("fallback to default is explicitly bounded", () => {
  assert.equal(config.shouldFallbackToDefault("gemini-2.5-flash", false), true);
  assert.equal(config.shouldFallbackToDefault("gemini-2.5-flash", true), false);
  assert.equal(config.shouldFallbackToDefault(config.DEFAULT_MODEL, false), false);
});

test("index.html loads shared config and builds model selector from it", () => {
  const html = read("index.html");
  assert.match(html, /<script src="gemini-config\.js"><\/script>\s*<script>/);
  assert.match(html, /const GeminiModels = window\.GeminiConfig;/);
  assert.match(html, /const DEFAULT_MODEL = GeminiModels\.DEFAULT_MODEL;/);
  assert.match(html, /GeminiModels\.modelOptions\.map/);
  assert.match(html, /GeminiModels\.resolveModel\(localStorage\.getItem\(LS_MODEL\)\)/);
  assert.doesNotMatch(html, /value="gemini-3\.1-flash-lite"/);
});

test("index.html scan flow keeps 429 retry separate from one bounded model fallback", () => {
  const html = read("index.html");
  assert.match(html, /async function callGemini\(model\)/);
  assert.match(html, /models\/\$\{model\}:generateContent/);
  assert.match(html, /response\.status === 429/);
  assert.match(html, /response = await callGemini\(model\)/);
  assert.match(html, /let fallbackTried = false;/);
  assert.match(html, /GeminiModels\.isModelUnavailableError\(response\)/);
  assert.match(html, /GeminiModels\.shouldFallbackToDefault\(model, fallbackTried\)/);
  assert.match(html, /fallbackTried = true;/);
  assert.match(html, /localStorage\.setItem\(LS_MODEL, model\)/);
});

test("service worker precaches config with the app shell and keeps Gemini network-only", () => {
  const sw = read("sw.js");
  assert.match(sw, /const CACHE = "qty-scanner-v3";/);
  assert.match(sw, /"\.\/gemini-config\.js"/);
  assert.match(sw, /generativelanguage\.googleapis\.com/);
  assert.match(sw, /if \(e\.request\.url\.includes\("generativelanguage\.googleapis\.com"\)\) return;/);
});

test("inline application scripts are valid JavaScript", () => {
  const html = read("index.html");
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)].map((match) => match[1]);
  assert.ok(scripts.length >= 1, "expected at least one inline script");
  scripts.forEach((script, index) => {
    assert.doesNotThrow(() => new vm.Script(script, { filename: `index-inline-${index}.js` }));
  });
});

test("configured JavaScript files pass Node syntax checks", () => {
  for (const file of ["gemini-config.js", "sw.js", "tests/gemini-config.test.js"]) {
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", path.join(repoRoot, file)], { stdio: "pipe" }));
  }
});

test("source files do not contain committed Gemini API keys", () => {
  const secretPattern = /AIza[0-9A-Za-z_-]{35}/;
  const filesToCheck = ["gemini-config.js", "index.html", "sw.js", "README.md", "manifest.json", "tests/gemini-config.test.js"];
  for (const file of filesToCheck) {
    assert.doesNotMatch(read(file), secretPattern, `${file} contains a Gemini-looking API key literal`);
  }
});
