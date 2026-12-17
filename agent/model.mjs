import { createAzure } from "@ai-sdk/azure";
import { createOpenAI } from "@ai-sdk/openai";
import { chatgpt } from "eve/models/openai";

const openAIOnlyFields = [
  "prompt_cache_key",
  "prompt_cache_options",
  "prompt_cache_retention",
  "safety_identifier",
];

/** Tool-call ids to the signature Gemini requires on the next request. */
const thoughtSignatures = new Map();

/** Gemini's OpenAI-compatible API rejects fields Eve adds for OpenAI. */
async function geminiFetch(input, init) {
  const response = await fetch(input, prepareGeminiRequest(init));
  if (!response.ok || !response.body) return response;
  const text = await response.text();
  return new Response(repairGeminiBody(text), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function prepareGeminiRequest(init) {
  if (typeof init?.body !== "string") return init;
  let payload;
  try {
    payload = JSON.parse(init.body);
  } catch {
    return init;
  }
  if (!payload || typeof payload !== "object") return init;
  for (const field of openAIOnlyFields) delete payload[field];
  for (const message of payload.messages ?? []) {
    for (const call of message.tool_calls ?? []) {
      const signature =
        thoughtSignatures.get(call.id) ?? "skip_thought_signature_validator";
      call.extra_content = { google: { thought_signature: signature } };
    }
  }
  return { ...init, body: JSON.stringify(payload) };
}

function repairGeminiBody(text) {
  if (!text.includes("data:")) return repairGeminiJson(text);
  return text
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => {
      const match = /^data:\s?(.*)$/.exec(line);
      if (!match || !match[1] || match[1] === "[DONE]") return line;
      return `data: ${repairGeminiJson(match[1])}`;
    })
    .join("\n");
}

function repairGeminiJson(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return text;
  }
  for (const choice of payload?.choices ?? []) {
    const calls = choice.delta?.tool_calls ?? choice.message?.tool_calls;
    if (!Array.isArray(calls)) continue;
    calls.forEach((call, index) => {
      if (typeof call.index !== "number") call.index = index;
      const signature = call.extra_content?.google?.thought_signature;
      if (call.id && signature) thoughtSignatures.set(call.id, signature);
      delete call.extra_content;
    });
  }
  return JSON.stringify(payload);
}

/** @param {import("./model-config.mjs").ModelConfig} config */
export function createModelSelection(config) {
  switch (config.provider) {
    case "chatgpt":
      return {
        model: chatgpt("gpt-6-luna-fast"),
        reasoning: /** @type {"high"} */ ("high"),
      };
    case "openai":
      return { model: createOpenAI({ apiKey: config.apiKey })(config.model) };
    case "gemini":
      return {
        model: createOpenAI({
          apiKey: config.apiKey,
          baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/",
          fetch: geminiFetch,
        }).chat("gemini-3.5-flash-lite"),
        modelContextWindowTokens: 1_048_576,
      };
    case "azure": {
      const azure = createAzure({
        baseURL: config.baseURL,
        apiKey: config.apiKey,
      });
      return {
        modelContextWindowTokens: config.contextWindow,
        model:
          config.api === "chat"
            ? azure.chat(config.deployment)
            : azure(config.deployment),
      };
    }
    default:
      throw new Error(`Unsupported model provider: ${config.provider}`);
  }
}
