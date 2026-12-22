import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { registerWebMCPTool, type StandardSchema } from "../src/index.js";
import { installModelContext, uninstallModelContext } from "./fake-model-context.js";

const base = { name: "add", description: "Adds an item." };

let context: ReturnType<typeof installModelContext>;
beforeEach(() => {
  context = installModelContext();
});
afterEach(uninstallModelContext);

test.each(["inputSchema", "schema"] as const)("accepts a Zod schema as %s", async (key) => {
  const schema = z.object({ quantity: z.number().int().default(1) });
  const execute = vi.fn((input: { quantity: number }) => input.quantity);
  registerWebMCPTool({ ...base, [key]: schema, execute });

  expect(context.tools.get("add")?.inputSchema).toMatchObject({
    type: "object",
    properties: { quantity: { type: "integer", default: 1 } },
  });
  // `quantity` has a default, so agents may leave it out.
  expect(context.tools.get("add")?.inputSchema).not.toHaveProperty("required");
  expect(await context.call("add", {})).toBe(1);
});

test.each(["inputSchema", "schema"] as const)("accepts a function returning %s", async (key) => {
  const schema = z.object({ id: z.string() });
  const tool = registerWebMCPTool({ ...base, [key]: () => schema, execute: () => "ran" });
  expect(context.tools.get("add")?.inputSchema).toMatchObject({ required: ["id"] });
  expect(await context.call("add", {})).toHaveProperty("error");

  tool.update({ ...base, [key]: () => schema, execute: () => "ran" });
  expect(context.registerTool).toHaveBeenCalledTimes(1);
});

test("accepts a Standard Schema that is itself a function", async () => {
  const schema = Object.assign(() => "not a thunk", {
    toJSONSchema: () => ({ type: "object" }),
    "~standard": {
      version: 1 as const,
      vendor: "test",
      validate: () => ({ issues: [{ message: "no" }] }),
    },
  });
  registerWebMCPTool({ ...base, inputSchema: schema, execute: () => "ran" });
  expect(await context.call("add")).toEqual({
    error: "Invalid input. no",
    issues: [{ path: "", message: "no" }],
  });
});

test("returns validation errors to the agent without running the handler", async () => {
  const execute = vi.fn();
  registerWebMCPTool({
    ...base,
    inputSchema: z.object({ item: z.object({ quantity: z.number() }) }),
    execute,
  });

  const result = await context.call("add", { item: { quantity: "two" } });
  expect(result).toEqual({
    error: expect.stringMatching(/^Invalid input\. item\.quantity: /),
    issues: [{ path: "item.quantity", message: expect.any(String) }],
  });
  expect(execute).not.toHaveBeenCalled();
});

test("advertises inputSchema and validates with schema when given both", async () => {
  const inputSchema = { type: "object", description: "by hand" };
  registerWebMCPTool({ ...base, inputSchema, schema: z.object({ id: z.string() }), execute: () => "ran" });
  expect(context.tools.get("add")?.inputSchema).toEqual(inputSchema);
  expect(await context.call("add", {})).toHaveProperty("error");
  expect(await context.call("add", { id: "a" })).toBe("ran");
});

test("does not enforce plain JSON Schema", async () => {
  registerWebMCPTool({
    ...base,
    inputSchema: { type: "object", required: ["id"] },
    execute: (input) => input,
  });
  expect(await context.call("add", {})).toEqual({});
});

test("runs the handler that is current when async validation finishes", async () => {
  let finish = () => {};
  const schema: StandardSchema<object> = {
    "~standard": {
      version: 1,
      vendor: "test",
      validate: (value) =>
        new Promise((resolve) => {
          finish = () => resolve({ value: value as object });
        }),
    },
  };
  const options = { ...base, inputSchema: { type: "object" }, schema };
  const tool = registerWebMCPTool({ ...options, execute: () => "old" });
  const result = context.call("add");
  tool.update({ ...options, execute: () => "new" });
  finish();
  expect(await result).toBe("new");
});

test("reports a schema that cannot describe itself, and recovers", () => {
  const onError = vi.fn();
  const schema: StandardSchema<object> = {
    "~standard": { version: 1, vendor: "test", validate: (value) => ({ value: value as object }) },
  };
  const tool = registerWebMCPTool({ ...base, schema, execute: () => "ran", onError });
  expect(context.tools.size).toBe(0);
  expect(onError.mock.lastCall?.[0].message).toContain('Pass JSON Schema as "inputSchema"');

  tool.update({ ...base, schema, inputSchema: { type: "object" }, execute: () => "ran" });
  expect(context.tools.size).toBe(1);
});
