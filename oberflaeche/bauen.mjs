/* Baut die Oberfläche nach web/. Aufruf: npm run web */
import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await mkdir(here("../web"), { recursive: true });
await cp(here("statisch"), here("../web"), { recursive: true });
// Schriften und Zeichentabellen, die manche PDF nicht selbst mitbringen.
for (const d of ["standard_fonts", "cmaps"]) await cp(here("../node_modules/pdfjs-dist/" + d), here("../web/pdf/" + d), { recursive: true });
await build({
  entryPoints: { app: here("main.jsx"), "pdf.worker": here("../node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs") }, splitting: true, chunkNames: "teile/[name]-[hash]", outdir: here("../web"), bundle: true, minify: true, format: "esm", target: ["es2022", "safari16"],
  loader: { ".woff2": "file" }, assetNames: "schrift/[name]-[hash]", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "linked", logLevel: "info",
});
