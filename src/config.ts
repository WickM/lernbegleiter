/** Alle Einstellungen kommen aus Umgebungsvariablen, siehe .env.beispiel. */
const text = (k: string, d = "") => (process.env[k] ?? "").trim() || d;

export type Config = {
  port: number; dataDir: string; tz: string; password: string; mcpToken: string; approve: boolean;
  llm: { url: string; token: string; model: string; timeoutMs: number; agent?: string } | null;
  workflows?: { url: string; token: string; workspace: string; timeoutMs: number; pollMs: number; topicFlow?: string } | null;
};

export function loadConfig(): Config {
  const url = text("LLM_URL").replace(/\/+$/, "").replace(/\/v1$/, ""); // /v1 hängt ai.ts selbst an
  const wf = text("WINDMILL_URL").replace(/\/+$/, "");
  const c: Config = {
    port: Number(text("PORT", "8080")), dataDir: text("DATEN_ORDNER", "./data"), tz: text("TZ", "Europe/Vienna"),
    password: text("APP_PASSWORT"), mcpToken: text("MCP_TOKEN"), approve: text("AUFGABEN_FREIGEBEN") === "ja",
    llm: url ? { url, token: text("LLM_TOKEN"), model: text("LLM_MODELL", "openclaw/default"), timeoutMs: Number(text("LLM_ZEITLIMIT_SEK", "120")) * 1000, agent: text("LERNAGENT_MODELL") } : null,
    workflows: wf ? { url: wf, token: text("WINDMILL_TOKEN"), workspace: text("WINDMILL_WORKSPACE", "admins"), timeoutMs: Number(text("WINDMILL_ZEITLIMIT_SEK", "900")) * 1000, pollMs: 5000, topicFlow: text("LERNKONZEPT_FLOW") } : null,
  };
  if (c.password.length < 10) throw new Error("APP_PASSWORT fehlt oder ist kürzer als 10 Zeichen.");
  if (c.mcpToken && c.mcpToken.length < 24) throw new Error("MCP_TOKEN muss mindestens 24 Zeichen haben. Leer lassen schaltet MCP ab.");
  if (c.mcpToken && c.mcpToken === c.password) throw new Error("MCP_TOKEN und APP_PASSWORT müssen verschieden sein.");
  if (!Number.isInteger(c.port) || c.port < 1 || c.port > 65535) throw new Error("PORT muss eine Zahl von 1 bis 65535 sein.");
  if (c.llm && !/^https?:\/\/[^/]/.test(c.llm.url)) throw new Error("LLM_URL muss mit http:// oder https:// beginnen.");
  if (c.llm && !(c.llm.timeoutMs >= 1000)) throw new Error("LLM_ZEITLIMIT_SEK muss eine Zahl ab 1 sein.");
  if (c.workflows && !/^https?:\/\/[^/]/.test(c.workflows.url)) throw new Error("WINDMILL_URL muss mit http:// oder https:// beginnen.");
  if (c.workflows && !c.workflows.token) throw new Error("WINDMILL_TOKEN fehlt. Ohne Token kann die App keine Abläufe starten.");
  if (c.workflows && !(c.workflows.timeoutMs >= 10_000)) throw new Error("WINDMILL_ZEITLIMIT_SEK muss eine Zahl ab 10 sein.");
  if (text("LERNAGENT_MODELL") && !c.llm) throw new Error("LERNAGENT_MODELL braucht auch LLM_URL.");
  if (text("LERNKONZEPT_FLOW") && !c.workflows) throw new Error("LERNKONZEPT_FLOW braucht auch WINDMILL_URL.");
  if (c.workflows?.topicFlow && !/^[fu]\/[\w-]+\/[\w-]+$/.test(c.workflows.topicFlow)) throw new Error("LERNKONZEPT_FLOW ist der Pfad des Flows in Windmill, zum Beispiel f/lernbegleiter/lernkonzept_erstellen.");
  try { new Intl.DateTimeFormat("de", { timeZone: c.tz }); } catch { throw new Error(`TZ „${c.tz}“ ist keine Zeitzone. Beispiel: Europe/Vienna.`); }
  return c;
}
