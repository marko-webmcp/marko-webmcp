import { vi } from "vitest";
import type { ModelContext, RegisterToolOptions, WebMCPToolDefinition } from "../src/index.js";

/** Follows the draft's registration rules: names are unique, and aborting frees a name at once. */
export function installModelContext() {
  const tools = new Map<string, WebMCPToolDefinition>();
  const signals: AbortSignal[] = [];

  const registerTool = vi.fn(async (tool: WebMCPToolDefinition, options?: RegisterToolOptions) => {
    if (tools.has(tool.name)) {
      throw new DOMException(`Duplicate tool ${tool.name}`, "InvalidStateError");
    }
    const signal = options?.signal;
    signal?.throwIfAborted();
    if (signal) signals.push(signal);
    tools.set(tool.name, tool);
    await new Promise<void>((resolve, reject) => {
      signal?.addEventListener("abort", () => {
        tools.delete(tool.name);
        reject(signal.reason);
      });
      setTimeout(resolve);
    });
  });

  const modelContext: ModelContext = { registerTool };
  Object.defineProperty(document, "modelContext", { value: modelContext, configurable: true });

  const call = (name: string, input: Record<string, unknown> = {}) => {
    const tool = tools.get(name);
    if (!tool) throw new DOMException(`No tool ${name}`, "NotFoundError");
    return tool.execute(input, { signal: new AbortController().signal });
  };

  return { registerTool, tools, signals, call };
}

export function uninstallModelContext() {
  Reflect.deleteProperty(document, "modelContext");
}
