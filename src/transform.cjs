/**
 * Compiler hook: gives Class API templates the Class API version of <webmcp-tool>.
 *
 * Marko 5 can mix both APIs, but not without loss. In a Class template, inline handlers passed
 * to a Tags API child cannot read `state`; in a Tags API template, a Class child receives its
 * input late, or never when streamed. So each template gets the version written in its own API.
 * In Marko 6 every template uses the Tags API.
 */
module.exports = function transform(tag, t) {
  if (tag.hub.file.metadata.marko.api === "tags") return;
  tag.node.tagDef = undefined; // Looked up again for the new name.
  tag.set("name", t.stringLiteral("webmcp-tool-class"));
};
