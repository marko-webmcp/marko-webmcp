export { default as counter } from "./pages/counter.marko";
// Marko 5 apps can also contain Tags API templates.
export { default as "tags-counter" } from "./tags/tags-counter-page.marko";
export { default as "tags-streaming" } from "./tags/tags-streaming-page.marko";
// Server-only template: Marko 5 cannot send its functions to the browser.
export { default as stateless } from "./pages/stateless.marko";
