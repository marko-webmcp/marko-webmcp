/**
 * Structural types for the parts of WebMCP this package touches. They mirror
 * `webmcp-types` (checked in `test/types.ts`) without requiring it, and without
 * declaring globals that could clash with it.
 */

/** Options the browser passes to a tool's `execute` callback. */
export interface ToolExecuteOptions {
  /** Aborted when the agent or user cancels this execution. */
  signal: AbortSignal;
}

export interface ToolAnnotations {
  /** The tool only reads data. */
  readOnlyHint?: boolean;
  /** The result may contain content from untrusted sources. */
  untrustedContentHint?: boolean;
  /** The tool has significant or irreversible real-world effects. */
  consequentialHint?: boolean;
  /** The tool is meant for developer tooling, not end users. */
  debugging?: boolean;
}

/** A tool as `document.modelContext.registerTool()` accepts it. */
export interface WebMCPToolDefinition {
  name: string;
  title?: string;
  description: string;
  inputSchema?: object;
  outputSchema?: object;
  annotations?: ToolAnnotations;
  execute: (input: Record<string, unknown>, options: ToolExecuteOptions) => unknown;
}

export interface RegisterToolOptions {
  /** Aborting this signal unregisters the tool. */
  signal?: AbortSignal;
  /** Other origins allowed to discover and call the tool. */
  exposedTo?: string[];
}

/** The part of `document.modelContext` this package calls. */
export interface ModelContext {
  registerTool(tool: WebMCPToolDefinition, options?: RegisterToolOptions): Promise<void>;
}

/** A JSON Schema document. */
export type JSONSchema = { readonly [keyword: string]: unknown };

export interface StandardSchemaIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

export type StandardSchemaResult<TOutput> =
  | { readonly value: TOutput; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardSchemaIssue> };

/** The subset of https://standardschema.dev used here. Zod, Valibot and ArkType implement it. */
export interface StandardSchema<TOutput = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => StandardSchemaResult<TOutput> | Promise<StandardSchemaResult<TOutput>>;
    readonly types?: { readonly input: unknown; readonly output: TOutput } | undefined;
  };
}

/**
 * A value, or a function returning it. Marko 6 has to serialize attributes when it
 * server renders, which it can do for functions in a template but not for schema objects.
 */
export type Lazy<T> = T | (() => T);

export interface WebMCPToolOptions<TInput extends object = Record<string, unknown>> {
  /** 1 to 128 ASCII letters, digits, `_`, `-` or `.`; unique within the document. */
  name: string;
  /** Label for user interfaces. */
  title?: string;
  /** What the tool does and when an agent should use it. */
  description: string;
  /**
   * What the tool accepts: plain JSON Schema (advertised, not enforced), or a
   * Standard Schema such as a Zod object (advertised and enforced). Server-rendered
   * Marko 6 templates must pass a Standard Schema as a function: `() => schema`.
   */
  inputSchema?: Lazy<JSONSchema | StandardSchema<TInput>>;
  /**
   * A Standard Schema that validates input before `execute`. On its own it is the
   * same as passing it as `inputSchema`; pass both to advertise hand-written JSON Schema.
   */
  schema?: Lazy<StandardSchema<TInput>>;
  /** JSON Schema for the result. Include an `{ error }` branch if input is validated. */
  outputSchema?: JSONSchema;
  annotations?: ToolAnnotations;
  /** Other origins allowed to discover and call the tool. */
  exposedTo?: string[];
  /** Set to `false` to keep the tool unregistered. Defaults to `true`. */
  enabled?: boolean;
  /**
   * Runs when an agent calls the tool. Always the latest one supplied.
   * Return expected failures as values: agents never see a thrown error's message.
   */
  execute: (input: TInput, options: ToolExecuteOptions) => unknown;
  /** Called when the tool cannot be registered. Defaults to `console.error`. */
  onError?: (error: unknown) => void;
}

/** Input of the `<webmcp-tool>` tag. */
export type MarkoWebMCPToolInput<TInput extends object = Record<string, unknown>> =
  WebMCPToolOptions<TInput>;

export interface WebMCPToolHandle<TInput extends object = Record<string, unknown>> {
  /** Replaces all options. Re-registers only if what agents can see has changed. */
  update(options: WebMCPToolOptions<TInput>): void;
  /** Removes the tool for good. Executions already running are not cancelled. */
  unregister(): void;
}

/** What an agent receives, as the tool's result, when its input fails validation. */
export interface InvalidInputResult {
  error: string;
  issues: Array<{ path: string; message: string }>;
}
