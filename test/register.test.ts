import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { registerWebMCPTool, type WebMCPToolOptions } from "../src/index.js";
import { installModelContext, uninstallModelContext } from "./fake-model-context.js";

const options = (overrides: Partial<WebMCPToolOptions> = {}): WebMCPToolOptions => ({
  name: "search_items",
  description: "Searches items.",
  inputSchema: { type: "object", properties: { query: { type: "string" } } },
  execute: () => "result",
  ...overrides,
});

let context: ReturnType<typeof installModelContext>;
beforeEach(() => {
  context = installModelContext();
});
afterEach(uninstallModelContext);

describe("lifecycle", () => {
  test("registers once and aborts its signal on unregister", () => {
    const tool = registerWebMCPTool(options());
    expect(context.registerTool).toHaveBeenCalledTimes(1);
    expect(context.signals[0]?.aborted).toBe(false);

    tool.unregister();
    expect(context.signals[0]?.aborted).toBe(true);
    expect(context.tools.size).toBe(0);
  });

  test("stays unregistered when updated after unregister", () => {
    const tool = registerWebMCPTool(options());
    tool.unregister();
    tool.update(options({ name: "other" }));
    expect(context.tools.size).toBe(0);
  });

  test("passes the definition through without undefined members", () => {
    const annotations = { readOnlyHint: true };
    const outputSchema = { type: "string" };
    registerWebMCPTool(options({ title: "Search", annotations, outputSchema, exposedTo: ["https://a.test"] }));
    registerWebMCPTool({ name: "bare", description: "Bare.", execute: () => null });

    const [[full, fullOptions], [bare, bareOptions]] = context.registerTool.mock.calls as [
      Parameters<typeof context.registerTool>,
      Parameters<typeof context.registerTool>,
    ];
    expect(full).toEqual({
      name: "search_items",
      title: "Search",
      description: "Searches items.",
      inputSchema: options().inputSchema,
      outputSchema,
      annotations,
      execute: expect.any(Function),
    });
    expect(fullOptions?.exposedTo).toEqual(["https://a.test"]);
    expect(Object.keys(bare).sort()).toEqual(["description", "execute", "name"]);
    expect(Object.keys(bareOptions ?? {})).toEqual(["signal"]);
  });
});

describe("updates", () => {
  test("runs the latest handler without registering again", async () => {
    let count = 1;
    const render = () => {
      const snapshot = count;
      return options({ execute: () => snapshot });
    };
    const tool = registerWebMCPTool(render());
    expect(await context.call("search_items")).toBe(1);

    count = 2;
    tool.update(render());
    expect(await context.call("search_items")).toBe(2);
    expect(context.registerTool).toHaveBeenCalledTimes(1);
    expect(context.signals[0]?.aborted).toBe(false);
  });

  test.each<[string, Partial<WebMCPToolOptions>]>([
    ["name", { name: "find_items" }],
    ["title", { title: "Find" }],
    ["description", { description: "Finds items." }],
    ["inputSchema", { inputSchema: { type: "object", required: ["query"] } }],
    ["outputSchema", { outputSchema: { type: "string" } }],
    ["annotations", { annotations: { readOnlyHint: true } }],
    ["exposedTo", { exposedTo: ["https://a.test"] }],
  ])("replaces the registration when %s changes", (_, change) => {
    const onError = vi.fn();
    const tool = registerWebMCPTool(options({ onError }));
    tool.update(options({ onError, ...change }));

    expect(context.registerTool).toHaveBeenCalledTimes(2);
    expect(context.signals.map((signal) => signal.aborted)).toEqual([true, false]);
    expect([...context.tools.keys()]).toEqual([change.name ?? "search_items"]);
    expect(context.registerTool.mock.lastCall?.[0]).toMatchObject(
      "exposedTo" in change ? {} : change,
    );
    expect(onError).not.toHaveBeenCalled();
  });

  test("follows enabled", async () => {
    const tool = registerWebMCPTool(options({ enabled: false }));
    expect(context.registerTool).not.toHaveBeenCalled();

    tool.update(options({ enabled: true }));
    expect(context.tools.size).toBe(1);

    tool.update(options({ enabled: false }));
    expect(context.signals[0]?.aborted).toBe(true);
    expect(context.tools.size).toBe(0);

    tool.update(options({ enabled: true, execute: () => "again" }));
    expect(await context.call("search_items")).toBe("again");
    expect(context.registerTool).toHaveBeenCalledTimes(2);
  });
});

test("takes over a name from a tool unregistered in the same tick", async () => {
  const onError = vi.fn();
  const old = registerWebMCPTool(options({ execute: () => "old" }));
  registerWebMCPTool(options({ execute: () => "new", onError }));
  old.unregister();
  await vi.waitFor(async () => expect(await context.call("search_items")).toBe("new"));
  expect(onError).not.toHaveBeenCalled();
});

describe("without WebMCP", () => {
  test("does nothing when document.modelContext is missing", () => {
    uninstallModelContext();
    const tool = registerWebMCPTool(options());
    expect(() => {
      tool.update(options({ name: "other" }));
      tool.unregister();
    }).not.toThrow();
  });

  test("does nothing when document.modelContext cannot register tools", () => {
    Object.defineProperty(document, "modelContext", { value: { getTools() {} }, configurable: true });
    expect(() => registerWebMCPTool(options()).unregister()).not.toThrow();
  });

  test("registers on the next update once a polyfill has loaded", () => {
    uninstallModelContext();
    const tool = registerWebMCPTool(options());
    context = installModelContext();
    tool.update(options());
    expect(context.tools.size).toBe(1);
  });
});

describe("errors", () => {
  test("reports a rejected registration instead of leaving it unhandled", async () => {
    const onError = vi.fn();
    registerWebMCPTool(options());
    registerWebMCPTool(options({ onError }));
    await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(onError.mock.lastCall?.[0]).toMatchObject({ name: "InvalidStateError" });
  });

  test("logs by default", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    registerWebMCPTool(options());
    registerWebMCPTool(options());
    await vi.waitFor(() => expect(log).toHaveBeenCalledTimes(1));
    expect(log.mock.lastCall?.[0]).toContain("search_items");
  });

  test("does not offer agents a tool without a handler", () => {
    const onError = vi.fn();
    registerWebMCPTool({ ...options({ onError }), execute: undefined as never });
    expect(context.registerTool).not.toHaveBeenCalled();
    expect(onError.mock.lastCall?.[0].message).toContain("inside a template with a class");
  });

  test("does not report unregistering while registration is pending", async () => {
    const onError = vi.fn();
    registerWebMCPTool(options({ onError })).unregister();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(onError).not.toHaveBeenCalled();
  });
});

test("gives execute a signal in browsers that do not pass one", async () => {
  const execute = vi.fn();
  registerWebMCPTool(options({ execute }));
  const native = context.tools.get("search_items")?.execute as (input: object) => Promise<unknown>;
  await native({});
  expect(execute.mock.lastCall?.[1].signal).toBeInstanceOf(AbortSignal);
});
