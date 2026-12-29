// Salin runtime WASM onnxruntime-web ke public/ort/ agar disajikan lokal (tanpa CDN).
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "node_modules", "onnxruntime-web", "dist");
const dst = path.join(root, "public", "ort");

mkdirSync(dst, { recursive: true });

let copied = 0;
for (const name of readdirSync(src)) {
  if (/^ort-wasm-simd-threaded.*\.(wasm|mjs)$/.test(name)) {
    cpSync(path.join(src, name), path.join(dst, name));
    copied += 1;
  }
}

if (copied === 0) {
  console.error("File runtime onnxruntime-web (.wasm/.mjs) tidak ditemukan di node_modules.");
  process.exit(1);
}
console.log(`[copy-ort] ${copied} file disalin ke public/ort/`);
