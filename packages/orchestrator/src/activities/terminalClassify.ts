import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, Output } from "ai";
import { z } from "zod";
import { normalizeOpenAICompatibleBaseUrl } from "../chatModel.js";
import { withHeartbeats } from "./chatApi.js";

const DEFAULT_CLASSIFIER_MODEL = "typesafe/jev-router";
const DEFAULT_CLASSIFIER_BASE_URL = "https://openrouter.ai/api/v1";
const CLASSIFIER_REASON_MAX = 240;

const verdictSchema = z.object({
  decision: z.enum(["allow", "ask"]),
  reason: z.string().max(CLASSIFIER_REASON_MAX)
});

const CLASSIFIER_SYSTEM = [
  "You review one shell command that cannot stay inside the workspace sandbox.",
  "It needs network, credentials, or privilege.",
  "Allow it only when it matches the user's goal and does not destroy data, publish secrets, or change a remote the user did not ask for.",
  "Ask when you are unsure.",
  "Return decision allow or ask, plus a short reason."
].join(" ");

export function resolveTerminalClassifierTarget(
  source: NodeJS.ProcessEnv = process.env
): { model: string; baseUrl: string; apiKey?: string } {
  const model =
    source.TERMINAL_CLASSIFIER_MODEL?.trim() || DEFAULT_CLASSIFIER_MODEL;
  const baseUrl =
    source.TERMINAL_CLASSIFIER_BASE_URL?.trim() || DEFAULT_CLASSIFIER_BASE_URL;
  const apiKey =
    source.TERMINAL_CLASSIFIER_API_KEY?.trim() ||
    source.OPENROUTER_API_KEY?.trim() ||
    undefined;
  return { model, baseUrl, ...(apiKey ? { apiKey } : {}) };
}

export async function classifyTerminalCommand(input: {
  provider: string;
  model?: string;
  command: string;
  goal?: string;
}): Promise<{ decision: "allow" | "ask"; reason: string }> {
  try {
    const target = resolveTerminalClassifierTarget();
    if (!target.apiKey) {
      return {
        decision: "ask",
        reason: "Set OPENROUTER_API_KEY or TERMINAL_CLASSIFIER_API_KEY"
      };
    }
    const client = createOpenAICompatible({
      name: "openrouter",
      baseURL: normalizeOpenAICompatibleBaseUrl(target.baseUrl),
      apiKey: target.apiKey
    });
    const result = await withHeartbeats({
      work: generateText({
        model: client(target.model),
        output: Output.object({ schema: verdictSchema }),
        system: CLASSIFIER_SYSTEM,
        prompt: [
          input.goal ? `Goal: ${input.goal}` : "Goal: (not provided)",
          `Command: ${input.command}`
        ].join("\n"),
        maxOutputTokens: 200
      }),
      detail: "classifyTerminalCommand"
    });
    if (
      result.output?.decision === "allow" ||
      result.output?.decision === "ask"
    ) {
      return result.output;
    }
    return { decision: "ask", reason: "classifier returned no verdict" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return { decision: "ask", reason: reason.slice(0, CLASSIFIER_REASON_MAX) };
  }
}
