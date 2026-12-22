# marko-webmcp

Expose [WebMCP](https://webmachinelearning.github.io/webmcp/) tools from [Marko](https://markojs.com) components, so AI agents in the browser can use your page through functions you choose instead of guessing at its DOM.

```marko
<let/count=1>
<button onClick() { count++ }>${count}</button>

<webmcp-tool
  name="get_count"
  description="Gets the current count."
  execute() { return count }
/>
```

- **Always current.** Agents call your latest handler, with your latest state.
- **No registry churn.** A state change never re-registers a tool. Only a change that agents can see does.
- **Safe to server render.** Nothing runs on the server, including in streamed pages.
- **Marko 6 and Marko 5**, with the same tag. No runtime dependencies.
- **Does nothing** where WebMCP is unavailable.

WebMCP is a W3C Community Group draft and is still changing. See [Compatibility](#compatibility).

## Install

```sh
npm install marko-webmcp
```

Marko finds the `<webmcp-tool>` tag by itself; there is nothing to import.

`document.modelContext` has to come from somewhere:

- **Chrome 152 or later**, through the [origin trial](https://developer.chrome.com/origintrials/#/register_trial/4163014905550602241), or for local work by starting Chrome with `--enable-features=WebMCP`.
- **A polyfill** in other browsers: [`@w3c/webmcp-polyfill`](https://github.com/w3c-oss/webmcp-polyfill), or [`@mcp-b/global`](https://docs.mcp-b.ai/packages/global/reference) to also connect MCP clients. Neither replaces native support.

In Marko 6, load the polyfill from the page that uses it:

```marko
client import "@w3c/webmcp-polyfill/auto";
```

In Marko 5, serve the polyfill's `dist/polyfill.js` and load it in `<head>`, before your page's scripts. Either way it must run before your components mount. WebMCP only exists on HTTPS and localhost.

## Use

### Marko 6

```marko
import { cartInput } from "./schemas";

<let/cart=[]>

<webmcp-tool
  name="add_to_cart"
  description="Adds an item to the cart."
  enabled=!input.readOnly
  schema=() => cartInput
  execute({ id, quantity }) {
    cart = cart.concat({ id, quantity });
    return { added: id };
  }
/>
```

### Marko 5

```marko
class {
  onCreate() {
    this.state = { cart: [] };
  }
  add({ id, quantity }) {
    this.state.cart = this.state.cart.concat({ id, quantity });
    return { added: id };
  }
}

<webmcp-tool
  name="add_to_cart"
  description="Adds an item to the cart."
  inputSchema={
    type: "object",
    properties: { id: { type: "string" }, quantity: { type: "integer" } },
    required: ["id", "quantity"]
  }
  execute=(input => component.add(input))
/>
```

Use the tag in a template that has a `class`, or inside one that does. Marko 5 does not send functions from server-only templates to the browser, so a tool there would have no handler. The package logs an error rather than registering it.

Tags API templates in a Marko 5 app work as they do in Marko 6.

### Without the tag

```ts
import { registerWebMCPTool } from "marko-webmcp";

const tool = registerWebMCPTool({ name, description, execute });
tool.update({ name, description, execute: nextExecute });
tool.unregister();
```

This is what the tag calls when it mounts, updates and is destroyed. On the server it does nothing.

## Options

The tag's attributes and the options of `registerWebMCPTool()` are the same.

| Option | Type | |
| --- | --- | --- |
| `name` | `string` | Required. 1 to 128 letters, digits, `_`, `-` or `.`, unique in the page. |
| `description` | `string` | Required. What the tool does, and when to use it. |
| `execute` | `(input, { signal }) => unknown` | Required. Returns a JSON-serializable value or a promise of one. `signal` aborts if the call is cancelled. |
| `inputSchema` | JSON Schema or Standard Schema, or a function returning one | What the tool accepts. |
| `schema` | Standard Schema, or a function returning one | Validates input. Use it with `inputSchema` to write the JSON Schema by hand. |
| `outputSchema` | JSON Schema | What the tool returns. Chrome 159 and later. |
| `enabled` | `boolean` | `false` unregisters the tool. Defaults to `true`. |
| `title` | `string` | A label for user interfaces. |
| `annotations` | `{ readOnlyHint, untrustedContentHint, consequentialHint, debugging }` | Hints for agents, all optional booleans. |
| `exposedTo` | `string[]` | Other origins that may use the tool. |
| `onError` | `(error) => void` | Called when the tool cannot be registered. Defaults to `console.error`. |

All types are exported, including `MarkoWebMCPToolInput`, `WebMCPToolOptions`, `WebMCPToolDefinition` and `ModelContext`.

## Schemas

**JSON Schema** is shown to agents but not enforced, by browsers or by this package. Check the input yourself.

**[Standard Schema](https://standardschema.dev)** objects, such as those from Zod 4.2 or later, are shown to agents as JSON Schema and enforced. `execute` gets the parsed, typed value. If the library cannot convert its schemas to JSON Schema, pass that separately as `inputSchema`.

In Marko 6, pass these as a function:

```marko
<webmcp-tool schema=() => cartInput .../>
```

Marko 6 serializes attributes when it server renders. It can do that for a function written in a template, but not for a schema object, and fails with `Unable to serialize`.

### Errors

Agents never see the message of an error thrown by `execute`, only that the call failed. Return problems they could fix as values:

```js
if (!item) return { error: `There is no item "${id}".` };
```

Invalid input is reported to the agent this way for you, without calling `execute`:

```json
{
  "error": "Invalid input. quantity: Too small: expected number to be >=1",
  "issues": [{ "path": "quantity", "message": "Too small: expected number to be >=1" }]
}
```

If you set an `outputSchema`, make it allow such a result too.

## How it stays current without churn

A tool registered with `document.modelContext.registerTool()` keeps the handler it was given. That leaves components two bad options: register once and answer from old state, or register again on every change, which makes the tool disappear and reappear and fails any call an agent makes with the tool it had already looked up.

This package registers a stable function that calls whichever handler is newest. An update replaces that handler and leaves the registration alone. If the name, title, description, schemas, annotations or `exposedTo` change, agents have to be told, so the old registration is aborted and a new one made. These are compared by value, so writing a schema inline does not cause it.

The WebMCP group recommends the same approach in [their guidance](https://github.com/webmachinelearning/webmcp#keeping-agent-facing-parts-of-a-tool-definition-updated).

## Compatibility

Every release is tested as an installed package, in server-rendered apps in Chrome, against each combination of:

| | |
| --- | --- |
| Marko | 6.6 and 5.44, the latter with both the Class API and the Tags API |
| WebMCP | Chrome's own, `@w3c/webmcp-polyfill` 0.2 and `@mcp-b/global` 7 |

The package uses `document.modelContext.registerTool(tool, { signal })`, as implemented in Chrome and both polyfills. In December 2026 the draft moved registration to `window.toolManager`, with a different tool format that is [still being discussed](https://github.com/webmachinelearning/webmcp/issues/392). No browser has shipped that. When one does, supporting it is a change to this package and not to your components.

Calling tools yourself with `executeTool(tool, inputObject)` needs Chrome 155 or later. Before that it took a JSON string.

## Example

[`examples/basic`](examples/basic) is a small store with three tools and a panel for calling them as an agent would.

```sh
cd examples/basic
npm install
npm run dev
```

## Development

```sh
npm install
npm run typecheck
npm test
npm run build
npm run test:consumers   # packs the package and tests it in Marko 5 and 6 apps
```

`test:consumers` uses Playwright's Chromium. Set `BROWSER_CHANNEL=chrome` to use an installed Chrome, and `WEBMCP` to `w3c` (the default), `mcp-b` or `native` to choose the implementation.

## License

[MIT](LICENSE)
