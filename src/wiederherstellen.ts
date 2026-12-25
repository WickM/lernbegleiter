import { existsSync } from "node:fs";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

/** Spielt eine Tagessicherung ein: node src/wiederherstellen.ts JJJJ-MM-TT. Vorher den Server stoppen. */
const day = process.argv[2] ?? "", dir = process.env.DATEN_ORDNER ?? "./data";
const from = join(dir, "sicherungen", `lernbegleiter-${day}.db`);
if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !existsSync(from)) { console.error(`Keine Sicherung für „${day}“ gefunden.`); process.exit(1); }
const db = new DatabaseSync(from, { readOnly: true });
await backup(db, join(dir, "lernbegleiter.db"));
db.close(); console.log(`Stand vom ${day} ist eingespielt.`);
