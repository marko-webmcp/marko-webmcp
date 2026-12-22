import { describeIssues, resolveSchemas } from "./schema.js";
import type {
  ModelContext,
  ToolExecuteOptions,
  WebMCPToolDefinition,
  WebMCPToolHandle,
  WebMCPToolOptions,
} from "./types.js";

/**
 * `document.modelContext`, if it can register tools. Undefined on the server, in
 * browsers without WebMCP, and in insecure contexts.
 */
function getModelContext(): ModelContext | undefined {
  if (typeof document === "undefined") return undefined;
  const { modelContext } = document as { modelContext?: Partial<ModelContext> };
  // Checking the method, not just the object: the draft has since moved
  // registration elsewhere while keeping `document.modelContext` for discovery.
  return typeof modelContext?.registerTool === "function"
    ? (modelContext as ModelContext)
    : undefined;
}

/**
 * Registers a tool with `document.modelContext` and keeps it current.
 *
 * The browser is given one stable `execute` that defers to the latest options, so
 * `update()` can swap handlers freely. The tool is only re-registered when
 * something an agent can see (name, description, schemas, ...) actually changes.
 */
export function registerWebMCPTool<TInput extends object = Record<string, unknown>>(
  options: WebMCPToolOptions<TInput>,
): WebMCPToolHandle<TInput> {
  let current = options;
  let registration: { key: string; controller: AbortController } | undefined;
  let disposed = false;

  const execute = async (
    input: Record<string, unknown>,
    // Chrome only passes this argument from version 153.
    executeOptions: ToolExecuteOptions = { signal: new AbortController().signal },
  ): Promise<unknown> => {
    const { validator } = resolveSchemas(current);
    // Without a validator the input is whatever the agent sent, as with the raw API.
    let value = input as TInput;
    if (validator) {
      const result = await validator["~standard"].validate(input);
      if (result.issues) return describeIssues(result.issues);
      value = result.value;
    }
    return current.execute(value, executeOptions);
  };

  const unregister = () => {
    registration?.controller.abort();
    registration = undefined;
  };

  const reportError = (error: unknown) => {
    if (current.onError) current.onError(error);
    else console.error(`[marko-webmcp] Could not register tool "${current.name}".`, error);
  };

  const register = async (
    context: ModelContext,
    definition: Omit<WebMCPToolDefinition, "execute">,
    exposedTo: string[] | undefined,
    { signal }: AbortController,
  ) => {
    const registerOptions = exposedTo ? { signal, exposedTo } : { signal };
    for (let retry = true; ; retry = false) {
      try {
        await context.registerTool({ ...definition, execute }, registerOptions);
        return;
      } catch (error) {
        // Unregistering rejects a registration that is still pending.
        if (signal.aborted) return;
        // When a component replaces another that has the same tool, Marko 6 mounts the new one
        // first, so the name is still taken. It is free by the time the rejection arrives.
        if (retry && error instanceof DOMException && error.name === "InvalidStateError") continue;
        return reportError(error);
      }
    }
  };

  const sync = () => {
    const context = getModelContext();
    if (!context) return;
    if (current.enabled === false) return unregister();

    try {
      if (typeof current.execute !== "function") {
        throw new TypeError(
          "`execute` is not a function. In server-rendered Marko 5, use <webmcp-tool> inside a template with a class: functions from other templates do not reach the browser.",
        );
      }
      const { name, title, description, outputSchema, annotations, exposedTo } = current;
      const { jsonSchema: inputSchema } = resolveSchemas(current);
      // Compared by value, since templates create new object literals on every render.
      const key = JSON.stringify([
        name,
        title,
        description,
        inputSchema,
        outputSchema,
        annotations,
        exposedTo,
      ]);
      if (registration?.key === key) return;

      unregister();
      const controller = new AbortController();
      registration = { key, controller };
      const definition = {
        name,
        description,
        ...(title !== undefined && { title }),
        ...(inputSchema && { inputSchema }),
        ...(outputSchema && { outputSchema }),
        ...(annotations && { annotations }),
      };
      void register(context, definition, exposedTo, controller);
    } catch (error) {
      // A mistake in a tool should cost the page that tool, not a render.
      unregister();
      reportError(error);
    }
  };

  sync();

  return {
    update(nextOptions) {
      if (disposed) return;
      current = nextOptions;
      sync();
    },
    unregister() {
      disposed = true;
      unregister();
    },
  };
}
