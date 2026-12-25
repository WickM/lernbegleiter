import { fileURLToPath } from "node:url";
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
  app.use("/api", (_q, s, next) => { s.set("Cache-Control", "no-store"); next(); }, apiRouter(service, cfg));
  if (cfg.mcpToken) app.use("/mcp", mcpRouter(service, cfg.mcpToken));
  app.use(express.static(fileURLToPath(new URL("../web", import.meta.url))));
  app.use(errorHandler);
  return app;
}
