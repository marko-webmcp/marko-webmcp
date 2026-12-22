// @vitest-environment node
import { expect, test, vi } from "vitest";
import { registerWebMCPTool } from "../src/index.js";

test("is a no-op on the server", () => {
  expect(typeof document).toBe("undefined");
  const onError = vi.fn();
  const execute = vi.fn();
  const options = { name: "tool", description: "A tool.", execute, onError };

  const tool = registerWebMCPTool(options);
  tool.update({ ...options, name: "renamed" });
  tool.unregister();

  expect(execute).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
