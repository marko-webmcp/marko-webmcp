/** Streams a consumer's pages through Vite, as its own dev server would. */
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function serve(root) {
  const require = createRequire(path.join(root, "package.json"));
  const load = (name) => import(pathToFileURL(require.resolve(name)).href);
  const [{ createServer }, marko] = await Promise.all([load("vite"), load("@marko/vite")]);
  const http = createHttpServer();
  const vite = await createServer({
    root,
    configFile: false,
    cacheDir: `node_modules/.vite-${process.pid}`,
    appType: "custom",
    logLevel: "error",
    plugins: [(marko.default?.default ?? marko.default)()],
    server: { middlewareMode: true, hmr: { server: http }, watch: null },
    // The package under test changes without its version changing, which Vite's cache would miss.
    optimizeDeps: { include: ["zod"], force: true },
  });
  http.on("request", (req, res) => {
    if (req.url === "/favicon.ico") return res.writeHead(204).end();
    vite.middlewares(req, res, async () => {
      try {
        // Imported from a module, not loaded directly, so that Marko adds the browser assets.
        const pages = await vite.ssrLoadModule("/src/pages.js");
        const template = pages[new URL(req.url, "http://localhost").pathname.slice(1)];
        if (!template) return res.writeHead(404).end();
        res.setHeader("content-type", "text/html; charset=utf-8");
        (template.stream ?? template.render).call(template, {}).pipe(res);
      } catch (error) {
        console.error(error);
        res.writeHead(500).end(String(error?.stack));
      }
    });
  });
  await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${http.address().port}`,
    async close() {
      await vite.close();
      http.closeAllConnections();
      http.close();
    },
  };
}
