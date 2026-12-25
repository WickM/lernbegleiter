/** Alle Einstellungen kommen aus Umgebungsvariablen, siehe .env.beispiel. */
const env = process.env;
const text = (k: string, d = "") => (env[k] ?? "").trim() || d;

export type Config = {
  port: number; dataDir: string; tz: string; password: string; mcpToken: string; approve: boolean;
  llm: { url: string; token: string; model: string; timeoutMs: number } | null;
};

export function loadConfig(): Config {
  const url = text("LLM_URL").replace(/\/+$/, "");
  const c: Config = {
    port: Number(text("PORT", "8080")), dataDir: text("DATEN_ORDNER", "./data"), tz: text("TZ", "Europe/Vienna"),
    password: text("APP_PASSWORT"), mcpToken: text("MCP_TOKEN"), approve: text("AUFGABEN_FREIGEBEN") === "ja",
    llm: url ? { url, token: text("LLM_TOKEN"), model: text("LLM_MODELL", "openclaw/default"), timeoutMs: Number(text("LLM_ZEITLIMIT_SEK", "120")) * 1000 } : null,
  };
  if (c.password.length < 10) throw new Error("APP_PASSWORT fehlt oder ist kürzer als 10 Zeichen.");
  if (c.mcpToken && c.mcpToken.length < 24) throw new Error("MCP_TOKEN muss mindestens 24 Zeichen haben. Leer lassen schaltet MCP ab.");
  if (c.mcpToken && c.mcpToken === c.password) throw new Error("MCP_TOKEN und APP_PASSWORT müssen verschieden sein.");
  return c;
}
