/* Baut die Oberfläche nach web/. Aufruf: npm run web */
import { cp, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await mkdir(here("../web"), { recursive: true });
await cp(here("statisch"), here("../web"), { recursive: true });
await build({
  entryPoints: { app: here("main.jsx") }, outdir: here("../web"), bundle: true, minify: true, format: "esm", target: ["es2022", "safari16"],
  loader: { ".woff2": "file" }, assetNames: "schrift/[name]-[hash]", define: { "process.env.NODE_ENV": '"production"' }, legalComments: "linked", logLevel: "info",
});
