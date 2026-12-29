import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { cloudflare } from "@cloudflare/vite-plugin";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const ortDir = path.resolve(rootDir, "public/ort");

// Header yang sama dengan public/_headers (Cloudflare Pages) agar crossOriginIsolated aktif di dev/preview.
const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

const ortContentTypes = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
};

// Di dev, Vite mengubah import(/*webpackIgnore*/e) milik onnxruntime-web menjadi
// __vite__injectQuery(e, 'import') -> request "/ort/....mjs?import". Request itu
// dilewatkan oleh servePublicMiddleware Vite lalu gagal di loadAndTransform.
// Middleware ini menyajikan /ort/* langsung dari public/ort sebelum middleware Vite.
function serveOrtRuntime() {
  return {
    name: "ngeblur:serve-ort-runtime",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || (req.method !== "GET" && req.method !== "HEAD")) {
          return next();
        }
        // Buang query string (?import, ?t=...) dan hash.
        const rawPath = req.url.split(/[?#]/, 1)[0];
        if (!rawPath.startsWith("/ort/")) return next();

        let relPath;
        try {
          relPath = decodeURIComponent(rawPath.slice("/ort/".length));
        } catch {
          res.statusCode = 400;
          res.end("Bad Request");
          return;
        }
        if (!relPath || relPath.includes("\0")) {
          res.statusCode = 404;
          res.end("Not Found");
          return;
        }

        const filePath = path.resolve(ortDir, relPath);
        // Cegah path traversal: file harus tetap di dalam public/ort.
        if (filePath === ortDir || !filePath.startsWith(ortDir + path.sep)) {
          res.statusCode = 403;
          res.end("Forbidden");
          return;
        }

        let stat;
        try {
          stat = statSync(filePath);
        } catch {
          return next();
        }
        if (!stat.isFile()) return next();

        const ext = path.extname(filePath).toLowerCase();
        res.statusCode = 200;
        res.setHeader(
          "Content-Type",
          ortContentTypes[ext] || "application/octet-stream"
        );
        res.setHeader("Content-Length", stat.size);
        res.setHeader("Cross-Origin-Opener-Policy", isolationHeaders["Cross-Origin-Opener-Policy"]);
        res.setHeader("Cross-Origin-Embedder-Policy", isolationHeaders["Cross-Origin-Embedder-Policy"]);
        res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
        res.setHeader("Cache-Control", "no-cache");

        if (req.method === "HEAD") {
          res.end();
          return;
        }
        const stream = createReadStream(filePath);
        stream.on("error", () => {
          if (!res.headersSent) res.statusCode = 500;
          res.end();
        });
        stream.pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveOrtRuntime(), cloudflare()],
  build: {
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    headers: isolationHeaders,
  },
  preview: {
    port: 4173,
    strictPort: true,
    headers: isolationHeaders,
  },
  worker: {
    format: "es",
  },
  optimizeDeps: {
    exclude: ["onnxruntime-web"],
  },
  resolve: {
    // Pakai build "extern wasm" agar runtime dimuat dari /ort/ (public/ort),
    // bukan diduplikasi Vite ke dist/assets sebagai aset ber-hash.
    conditions: ["onnxruntime-web-use-extern-wasm"],
  },
});
