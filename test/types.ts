/** Compile-time checks, run by `npm run typecheck`. */
import type { WebMCP } from "webmcp-types";
import { z } from "zod";
import {
  registerWebMCPTool,
  type ModelContext,
  type ToolAnnotations,
  type ToolExecuteOptions,
  type WebMCPToolDefinition,
} from "../src/index.js";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const assert = <T extends true>(..._: T[]) => {};

// The official types describe the browser. Ours must accept it, and it must accept ours.
declare const official: WebMCP.ModelContext;
official satisfies ModelContext;
declare const definition: WebMCPToolDefinition;
definition satisfies WebMCP.ModelContextTool;
assert<Equal<Required<ToolAnnotations>, Required<WebMCP.ToolAnnotations>>>();
assert<Equal<ToolExecuteOptions["signal"], WebMCP.ToolExecuteCallbackOptions["signal"]>>();

registerWebMCPTool({
  name: "typed",
  description: "Infers its input from the schema.",
  inputSchema: z.object({ id: z.string(), count: z.number().default(1) }),
  execute(input) {
    assert<Equal<typeof input, { id: string; count: number }>>();
  },
});

registerWebMCPTool({
  name: "typed_lazily",
  description: "Infers through a function too.",
  schema: () => z.object({ id: z.string() }),
  execute(input) {
    assert<Equal<typeof input, { id: string }>>();
  },
});

registerWebMCPTool({
  name: "untyped",
  description: "Plain JSON Schema gives untyped input.",
  inputSchema: { type: "object" },
  execute(input) {
    assert<Equal<typeof input, Record<string, unknown>>>();
  },
});

// @ts-expect-error `execute` is required.
registerWebMCPTool({ name: "incomplete", description: "Has no handler." });
