import { createAi } from "./ai.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { backup, openDb } from "./db.ts";
import { createService } from "./service.ts";
import { createWorkflows } from "./workflows.ts";
import { seed } from "./seed.ts";

let cfg;
try { cfg = loadConfig(); } catch (e) { console.error((e as Error).message); process.exit(1); }
const db = openDb(cfg.dataDir);
const service = createService(db, { tz: cfg.tz, approve: cfg.approve, ai: cfg.llm ? createAi(cfg.llm) : null, flows: cfg.workflows ? createWorkflows(cfg.workflows) : null, topicFlow: cfg.workflows?.topicFlow });
if (process.env.BEISPIELDATEN === "ja" && !service.profiles().length) seed(service);

const save = () => { try { backup(db, cfg.dataDir, service.today()); } catch (e) { console.error("Sicherung fehlgeschlagen:", e); } };
save(); setInterval(save, 3_600_000).unref();
void service.resume();

const server = createApp(service, cfg).listen(cfg.port, () => console.log(`Lernbegleiter läuft auf Port ${cfg.port}. KI: ${cfg.llm ? cfg.llm.model : "aus"}. MCP: ${cfg.mcpToken ? "an" : "aus"}. Windmill: ${cfg.workflows ? cfg.workflows.url : "aus"}.`));
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 5000).unref(); });
