import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveTerminalClassifierTarget } from "./terminalClassify.js";

describe("terminal classifier target", () => {
  it("defaults to OpenRouter typesafe/jev-router", () => {
    const target = resolveTerminalClassifierTarget({});
    assert.equal(target.model, "typesafe/jev-router");
    assert.equal(target.baseUrl, "https://openrouter.ai/api/v1");
    assert.equal(target.apiKey, undefined);
  });

  it("lets TERMINAL_CLASSIFIER_MODEL replace the model", () => {
    const target = resolveTerminalClassifierTarget({
      TERMINAL_CLASSIFIER_MODEL: "other/model",
      OPENROUTER_API_KEY: "sk-or"
    });
    assert.equal(target.model, "other/model");
    assert.equal(target.apiKey, "sk-or");
  });

  it("prefers TERMINAL_CLASSIFIER_API_KEY over OPENROUTER_API_KEY", () => {
    const target = resolveTerminalClassifierTarget({
      TERMINAL_CLASSIFIER_API_KEY: "specific",
      OPENROUTER_API_KEY: "shared",
      TERMINAL_CLASSIFIER_BASE_URL: "https://proxy.example/v1"
    });
    assert.equal(target.apiKey, "specific");
    assert.equal(target.baseUrl, "https://proxy.example/v1");
  });
});
