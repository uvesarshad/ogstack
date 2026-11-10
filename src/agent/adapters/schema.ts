import type { ClaudeToolDef } from "../../providers/claude";

// VAULT_TOOLS schemas are written in the Anthropic shape (name, description,
// input_schema). Each provider wants the same JSON schema in its own envelope.
// Bounds (minLength, maximum, ...) are enforced by validateToolInput before any
// tool runs, so providers that reject them in a schema simply do not get them.

export interface OpenAIToolDef {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

/** OpenAI / Grok / Ollama share the {type:"function"} envelope. */
export function toFunctionTools(tools: ClaudeToolDef[]): OpenAIToolDef[] {
  return tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.input_schema },
  }));
}

const GEMINI_KEEP = new Set(["type", "description", "properties", "required", "enum", "items"]);

function geminiSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(geminiSchema);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    // `properties` is a map of property name -> schema: keep every key in it.
    if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([name, s]) => [name, geminiSchema(s)])
      );
    } else if (GEMINI_KEEP.has(k)) {
      out[k] = geminiSchema(v);
    }
  }
  return out;
}

export interface GeminiToolDef {
  functionDeclarations: Array<{ name: string; description: string; parameters: unknown }>;
}

/** Gemini: one tool entry holding every functionDeclaration, trimmed schema. */
export function toGeminiTools(tools: ClaudeToolDef[]): GeminiToolDef[] {
  if (tools.length === 0) return [];
  return [
    {
      functionDeclarations: tools.map((t) => ({
        name: t.name,
        description: t.description,
        parameters: geminiSchema(t.input_schema),
      })),
    },
  ];
}
