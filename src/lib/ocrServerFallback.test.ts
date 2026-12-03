import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildChatCompletionsUrl,
  hasAnyServerFallback,
  resolveServerFallbackTargets,
  toAnthropicContentBlocks,
  toOpenAiContentBlocks,
  validateFallbackJsonOutput,
} from "./ocrServerFallback";

describe("ocrServerFallback", () => {
  it("reports false when no fallback provider env variables exist", () => {
    assert.equal(hasAnyServerFallback({}), false);
    assert.deepEqual(resolveServerFallbackTargets({}), []);
  });

  it("normalizes OpenAI-compatible chat completions URLs cleanly", () => {
    assert.equal(
      buildChatCompletionsUrl("https://api.airouter.in/v1"),
      "https://api.airouter.in/v1/chat/completions",
    );
    assert.equal(
      buildChatCompletionsUrl("https://api.velona.in/v1/"),
      "https://api.velona.in/v1/chat/completions",
    );
    assert.equal(
      buildChatCompletionsUrl("https://openrouter.ai/api/v1/chat/completions"),
      "https://openrouter.ai/api/v1/chat/completions",
    );
  });

  it("orders free Vertex Express ahead of custom INR gateway, OpenRouter, OpenAI, and Anthropic", () => {
    const targets = resolveServerFallbackTargets({
      VERTEX_EXPRESS_API_KEY: "vtx_free_1",
      OCR_FALLBACK_BASE_URL: "https://api.airouter.in/v1",
      OCR_FALLBACK_API_KEY: "gw_key_1",
      OCR_FALLBACK_MODEL: "gpt-4.1-mini,claude-haiku-4-5",
      OPENROUTER_API_KEY: "or_key_1",
      OPENAI_API_KEY: "sk_openai_1",
      ANTHROPIC_API_KEY: "sk_ant_1",
    });

    assert.deepEqual(
      targets.map((t) => `${t.provider}:${t.label}`),
      [
        "vertex_express:vertex-express",
        "openai_compatible:gateway-fallback",
        "openai_compatible:openrouter",
        "openai_compatible:openai",
        "anthropic:anthropic",
      ],
    );
    assert.equal(targets[1].provider, "openai_compatible");
    if (targets[1].provider === "openai_compatible") {
      assert.equal(targets[1].baseUrl, "https://api.airouter.in/v1/chat/completions");
      assert.deepEqual(targets[1].models, ["gpt-4.1-mini", "claude-haiku-4-5"]);
    }
  });

  it("converts Gemini parts using low detail for grouping and high detail for extraction", () => {
    const parts = [
      { text: "Prompt" },
      { inline_data: { mime_type: "image/jpeg", data: "AAAA" } },
    ];
    const groupBlocks = toOpenAiContentBlocks(parts, "grouping");
    assert.deepEqual(groupBlocks, [
      { type: "text", text: "Prompt" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA", detail: "low" } },
    ]);

    const extractBlocks = toOpenAiContentBlocks(parts, "extract");
    assert.deepEqual(extractBlocks, [
      { type: "text", text: "Prompt" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA", detail: "high" } },
    ]);

    const anthropicBlocks = toAnthropicContentBlocks(parts);
    assert.deepEqual(anthropicBlocks, [
      { type: "text", text: "Prompt" },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } },
    ]);
  });

  it("validates extracted JSON strictly before accepting fallback output", () => {
    assert.equal(
      validateFallbackJsonOutput(
        '{"matches_detected":1,"groups":[{"group":"A","players":["P1"],"matches":[]}]}',
        "extract",
        2,
      ).ok,
      true,
    );
    assert.equal(
      validateFallbackJsonOutput('{"oops":true}', "extract", 2).ok,
      false,
    );
    assert.equal(
      validateFallbackJsonOutput(
        '{"matches":[{"top1":"P1 2","indices":[0,1]}]}',
        "grouping",
        2,
      ).ok,
      true,
    );
    assert.equal(
      validateFallbackJsonOutput('{"matches":[{"indices":[0]}]}', "grouping", 2).ok,
      false,
    );
  });
});
