import { fileURLToPath } from "node:url";
import compression from "compression";
import express from "express";
import { apiRouter, errorHandler } from "./api.ts";
import type { Config } from "./config.ts";
import { mcpRouter } from "./mcp.ts";
import type { Service } from "./service.ts";

export function createApp(service: Service, cfg: Config) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback, linklocal, uniquelocal"); // erkennt HTTPS hinter Tailscale oder einem Reverse Proxy
  app.use((_q, s, next) => { s.set({ "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" }); next(); });
  app.use(compression());
  // Protokoll: jede Änderung und jeder Fehler, ohne Inhalte. So lässt sich nachvollziehen, ob ein Klick in der App den Server erreicht hat.
  app.use(["/api", "/mcp"], (q, s, next) => {
    const t = Date.now();
    s.on("finish", () => { if (q.method !== "GET" || s.statusCode >= 400) console.log(`${q.method} ${q.originalUrl.split("?")[0]} ${s.statusCode} ${Date.now() - t}ms${s.locals.fehler ? ` – ${s.locals.fehler}` : ""}`); });
    s.on("close", () => { if (!s.writableFinished) console.warn(`${q.method} ${q.originalUrl.split("?")[0]} abgebrochen nach ${Date.now() - t}ms`); });
    next();
  });
  app.use("/api", (_q, s, next) => { s.set("Cache-Control", "no-store"); next(); }, apiRouter(service, cfg));
  if (cfg.mcpToken) app.use("/mcp", mcpRouter(service, cfg.mcpToken));
  app.use(express.static(fileURLToPath(new URL("../web", import.meta.url)), {
    // Schriften tragen einen Hash im Namen und ändern sich nie. Alles andere fragt der Browser nach.
    setHeaders: (s, file) => { if (/[\\/]schrift[\\/]/.test(file)) s.setHeader("Cache-Control", "public, max-age=31536000, immutable"); },
  }));
  app.use(errorHandler);
  return app;
}
