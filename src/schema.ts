import type {
  InvalidInputResult,
  JSONSchema,
  Lazy,
  StandardSchema,
  StandardSchemaIssue,
  WebMCPToolOptions,
} from "./types.js";

/** Optional ways a Standard Schema can describe itself as JSON Schema. */
interface JSONSchemaSource {
  /** Zod 4 */
  toJSONSchema?: (options: { io: "input" }) => JSONSchema;
  "~standard": {
    /** https://standardschema.dev/json-schema */
    jsonSchema?: { input: (options: { target: "draft-2020-12" }) => JSONSchema };
  };
}

type InputSchema<TInput extends object> = JSONSchema | StandardSchema<TInput>;

function isStandardSchema<TInput extends object>(
  schema: Lazy<InputSchema<TInput>>,
): schema is StandardSchema<TInput> {
  return "~standard" in schema;
}

function resolve<TInput extends object>(
  schema: Lazy<InputSchema<TInput>> | undefined,
): InputSchema<TInput> | undefined {
  // Some Standard Schemas are functions themselves (ArkType), so those are ruled out first.
  return typeof schema === "function" && !isStandardSchema(schema) ? schema() : schema;
}

export interface ResolvedSchemas<TInput extends object> {
  /** Advertised to agents. */
  jsonSchema: JSONSchema | undefined;
  /** Applied to input before `execute`. */
  validator: StandardSchema<TInput> | undefined;
}

export function resolveSchemas<TInput extends object>(
  options: WebMCPToolOptions<TInput>,
): ResolvedSchemas<TInput> {
  const inputSchema = resolve(options.inputSchema);
  const schema = resolve<TInput>(options.schema) as StandardSchema<TInput> | undefined;
  if (inputSchema && !isStandardSchema(inputSchema)) {
    return { jsonSchema: inputSchema, validator: schema };
  }
  const validator = schema ?? inputSchema;
  return { jsonSchema: validator && toJSONSchema(validator, options.name), validator };
}

function toJSONSchema(schema: StandardSchema, toolName: string): JSONSchema {
  const source = schema as JSONSchemaSource;
  const jsonSchema =
    source["~standard"].jsonSchema?.input({ target: "draft-2020-12" }) ??
    source.toJSONSchema?.({ io: "input" });
  if (!jsonSchema) {
    throw new TypeError(
      `[marko-webmcp] The schema of tool "${toolName}" cannot be converted to JSON Schema. Pass JSON Schema as "inputSchema" and keep the validator in "schema".`,
    );
  }
  return jsonSchema;
}

export function describeIssues(issues: ReadonlyArray<StandardSchemaIssue>): InvalidInputResult {
  const details = issues.map(({ message, path = [] }) => ({
    path: path
      .map((segment) => String(typeof segment === "object" ? segment.key : segment))
      .join("."),
    message,
  }));
  const summary = details.map(({ path, message }) => (path ? `${path}: ${message}` : message));
  return { error: `Invalid input. ${summary.join("; ")}`, issues: details };
}
