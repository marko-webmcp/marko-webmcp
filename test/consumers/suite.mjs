/** The behaviour every supported Marko version must show, checked on server-rendered pages. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { serve } from "./server.mjs";

/** WEBMCP picks the implementation: a polyfill, or "native" for the browser's own. */
const implementation = process.env.WEBMCP || "w3c";
const native = implementation === "native";
const polyfills = {
  w3c: "@w3c/webmcp-polyfill/dist/polyfill.js",
  "mcp-b": "@mcp-b/global/dist/index.iife.js",
};
const polyfill =
  !native &&
  fileURLToPath(new URL(`../../node_modules/${polyfills[implementation]}`, import.meta.url));

/** Runs in the page before its scripts: records each tool name passed to registerTool(). */
function recordRegistrations() {
  window.registered = [];
  const context = document.modelContext;
  if (!context) return;
  const registerTool = context.registerTool.bind(context);
  context.registerTool = (tool, options) => {
    window.registered.push(tool.name);
    return registerTool(tool, options);
  };
}

async function poll(condition) {
  const deadline = Date.now() + 8000;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${condition}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export function testMarko(pages) {
  // Marko resolves its translator from the working directory, so tests run inside the consumer.
  const root = process.cwd();
  let server;
  let browser;
  before(async () => {
    // One at a time, so `after` can close the server if the browser is missing.
    server = await serve(root);
    browser = await chromium.launch({
      ...(process.env.BROWSER_CHANNEL && { channel: process.env.BROWSER_CHANNEL }),
      args: native ? ["--enable-features=WebMCP"] : [],
    });
  });
  after(() => Promise.all([server?.close(), browser?.close()]));

  async function open(page, { webmcp = true } = {}) {
    const context = await browser.newContext();
    context.setDefaultTimeout(8000);
    const tab = await context.newPage();
    const errors = [];
    tab.on("pageerror", (error) => errors.push(String(error)));
    tab.on("console", (message) => message.type() === "error" && errors.push(message.text()));
    if (webmcp && !native) await tab.addInitScript({ path: polyfill });
    await tab.addInitScript(recordRegistrations);
    await tab.goto(`${server.origin}/${page}`);

    const names = () =>
      tab.evaluate(async () => (await document.modelContext.getTools()).map((t) => t.name).sort());
    return {
      tab,
      errors,
      names,
      registered: () => tab.evaluate(() => window.registered),
      waitFor: (name, present = true) => poll(async () => (await names()).includes(name) === present),
      call: (name, input = {}) =>
        tab.evaluate(
          async ([name, input]) => {
            const tool = (await document.modelContext.getTools()).find((t) => t.name === name);
            if (!tool) return;
            const result = await document.modelContext.executeTool(tool, input);
            try {
              return JSON.parse(result);
            } catch {
              return result; // Chrome returns strings as they are; the polyfill encodes them.
            }
          },
          [name, input],
        ),
      close: () => context.close(),
    };
  }

  const counters = pages.filter((page) => page.includes("counter"));
  for (const name of counters) {
    test(`${name}: server HTML contains no trace of the tag`, async () => {
      const html = await (await fetch(`${server.origin}/${name}`)).text();
      const body = html.slice(html.indexOf("<button"), html.lastIndexOf("</button>"));
      assert.match(body, /count (<!.*?>)?1/);
      assert.doesNotMatch(html, /<webmcp-tool/);
    });

    test(`${name}: hydrates, stays fresh and does not churn`, async () => {
      const page = await open(name);
      await page.waitFor("swapped");
      assert.deepEqual(await page.names(), ["add", "label_first", "multiply", "swapped", "toggled"]);
      assert.equal(await page.call("multiply", { factor: 10 }), 10);

      const before = await page.registered();
      await page.tab.click("#inc");
      await page.tab.click("#inc");
      await page.tab.getByText("count 3").waitFor();
      assert.equal(await page.call("multiply", { factor: 10 }), 30);
      assert.deepEqual(await page.registered(), before, "state changes must not re-register");

      // A tool that changes state is visible to the page and to every other tool.
      assert.equal(await page.call("add", { amount: 4 }), "ok");
      await page.tab.getByText("count 7").waitFor();
      assert.equal(await page.call("multiply", { factor: 10 }), 70);
      assert.deepEqual(await page.registered(), before);
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    test(`${name}: validates with a schema passed through SSR`, async () => {
      const page = await open(name);
      await page.waitFor("add");
      const result = await page.call("add", { amount: "four" });
      assert.match(result.error, /^Invalid input\. amount: /);
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    test(`${name}: follows enabled, metadata and unmounting`, async () => {
      const page = await open(name);
      await page.waitFor("swapped");

      await page.tab.click("#enable");
      await page.waitFor("toggled", false);
      await page.tab.click("#inc");
      await page.tab.click("#enable");
      await page.waitFor("toggled");
      assert.equal(await page.call("toggled"), 2);

      await page.tab.click("#rename");
      await page.waitFor("label_second");
      assert.ok(!(await page.names()).includes("label_first"));
      assert.equal(await page.call("label_second"), "second");

      // Two branches that share a tool name: one must leave before the other arrives.
      await page.tab.click("#mount");
      // A tool replaced between being looked up and being called is not found, so ask again.
      await poll(async () => (await page.call("swapped").catch(() => {})) === "else");
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    test(`${name}: works without WebMCP`, { skip: native }, async () => {
      const page = await open(name, { webmcp: false });
      await page.tab.click("#inc");
      await page.tab.getByText("count 2").waitFor();
      assert.deepEqual(page.errors, []);
      await page.close();
    });
  }

  for (const name of pages.filter((page) => page.includes("streaming"))) {
    test(`${name}: registers tools from late chunks`, async () => {
      const page = await open(name);
      await page.waitFor("late");
      assert.equal(await page.call("early"), 1);
      await page.tab.click("#inc");
      await page.tab.getByText("count 2").waitFor();
      assert.equal(await page.call("late"), "loaded 2");
      assert.deepEqual(await page.registered(), ["early", "late"]);
      assert.deepEqual(page.errors, []);
      await page.close();
    });
  }

  if (pages.includes("stateless")) {
    test("stateless: explains why its handler is missing", async () => {
      const page = await open("stateless");
      await poll(() => page.errors.length > 0);
      assert.match(page.errors[0], /inside a template with a class/);
      assert.deepEqual(await page.names(), []);
      await page.close();
    });
  }
}
