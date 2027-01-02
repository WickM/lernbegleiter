import { z } from "zod";
import type { Config } from "./config.ts";

/** Startet feste KI-Abläufe in Windmill und wartet auf das Ergebnis.
 *  Die App vertraut dem Ergebnis nicht: Wer aufruft, prüft es danach selbst (Schema, Regeln, Bezug). */
export type Workflows = ReturnType<typeof createWorkflows>;

const Done = z.object({ completed: z.boolean(), success: z.boolean().nullish(), result: z.unknown().nullish() }); // Windmill schickt während des Laufs null

export function createWorkflows(cfg: Omit<NonNullable<Config["workflows"]>, "paths">, fetcher: typeof fetch = fetch, sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms))) {
  const base = `${cfg.url}/api/w/${encodeURIComponent(cfg.workspace)}`;
  const headers = { "content-type": "application/json", authorization: `Bearer ${cfg.token}` };
  return {
    async run(flow: string, args: object): Promise<unknown> {
      const start = await fetcher(`${base}/jobs/run/f/${flow}`, { method: "POST", headers, body: JSON.stringify(args), signal: AbortSignal.timeout(30_000) });
      if (!start.ok) throw new Error(`Windmill startet den Ablauf nicht (Status ${start.status}).`);
      const id = (await start.text()).trim().replace(/^"|"$/g, "");
      if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("Windmill hat keine Auftragsnummer geliefert.");
      const until = Date.now() + cfg.timeoutMs;
      while (Date.now() < until) {
        await sleep(cfg.pollMs);
        const r = await fetcher(`${base}/jobs_u/completed/get_result_maybe/${id}`, { headers, signal: AbortSignal.timeout(30_000) });
        if (!r.ok) continue; // kurzer Ausfall: weiter warten
        const d = Done.parse(await r.json());
        if (!d.completed) continue;
        if (!d.success) throw new Error("Der Ablauf in Windmill ist fehlgeschlagen. Details im Windmill-Protokoll.");
        return d.result;
      }
      throw new Error("Der Ablauf in Windmill hat zu lange gedauert.");
    },
  };
}
