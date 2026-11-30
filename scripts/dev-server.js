import { join, normalize } from "path";

const PORT = Number(process.env.PORT || 4173);
const ROOT = join(import.meta.dir, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function getMime(path) {
  const idx = path.lastIndexOf(".");
  if (idx === -1) return "application/octet-stream";
  return MIME[path.slice(idx).toLowerCase()] || "application/octet-stream";
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/") pathname = "/index.html";

    const safePath = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    const filePath = join(ROOT, safePath);
    const file = Bun.file(filePath);

    if (await file.exists()) {
      return new Response(file, {
        headers: {
          "Content-Type": getMime(filePath),
          "Cache-Control": "no-cache",
        },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`Prime Spiral Explorer running at http://localhost:${server.port}`);
