import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

/** Jeder Eintrag hebt die Version um eins. Bestehende Einträge nie ändern, nur neue anhängen. */
const MIGRATIONS = [`
CREATE TABLE profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, level TEXT NOT NULL, goal TEXT NOT NULL, minutes INTEGER NOT NULL, rules TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE concepts (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, title TEXT NOT NULL, path TEXT NOT NULL, body TEXT NOT NULL, source TEXT NOT NULL,
  tags TEXT NOT NULL, prereq TEXT NOT NULL, mastery REAL NOT NULL DEFAULT 0, ef REAL NOT NULL DEFAULT 2.5, reps INTEGER NOT NULL DEFAULT 0, interval INTEGER NOT NULL DEFAULT 0,
  due TEXT, last_seen TEXT, created TEXT NOT NULL, UNIQUE (profile, title));
CREATE INDEX concepts_due ON concepts (profile, due);
CREATE TABLE tasks (id TEXT PRIMARY KEY, cid TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE, t TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, origin TEXT NOT NULL, created TEXT NOT NULL, UNIQUE (cid, data));
CREATE TABLE runs (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, mode TEXT NOT NULL, tasks TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE answers (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, run TEXT, cid TEXT NOT NULL, task TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL,
  score REAL NOT NULL, graded_by TEXT NOT NULL, comment TEXT NOT NULL, before REAL NOT NULL, after REAL NOT NULL, day TEXT NOT NULL, created TEXT NOT NULL);
CREATE INDEX answers_concept ON answers (cid, created);
CREATE INDEX answers_run ON answers (run);
CREATE TABLE events (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, title TEXT NOT NULL, kind TEXT NOT NULL, day TEXT NOT NULL, path TEXT NOT NULL, cids TEXT NOT NULL, note TEXT NOT NULL, done INTEGER NOT NULL);
CREATE TABLE plans (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, eventId TEXT REFERENCES events(id) ON DELETE CASCADE, path TEXT NOT NULL, cids TEXT NOT NULL, end TEXT NOT NULL,
  minutes INTEGER NOT NULL, days TEXT NOT NULL, items TEXT NOT NULL, missing INTEGER NOT NULL);
CREATE TABLE jobs (id TEXT PRIMARY KEY, cid TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE, status TEXT NOT NULL, added INTEGER NOT NULL DEFAULT 0, message TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
`, `
ALTER TABLE profiles ADD COLUMN age TEXT NOT NULL DEFAULT '';
ALTER TABLE concepts ADD COLUMN type TEXT NOT NULL DEFAULT 'concept';
ALTER TABLE concepts ADD COLUMN sourceId TEXT;
ALTER TABLE concepts ADD COLUMN pages TEXT NOT NULL DEFAULT '[]';
ALTER TABLE answers ADD COLUMN state TEXT NOT NULL DEFAULT '';
CREATE TABLE errors (id TEXT PRIMARY KEY, cid TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE, text TEXT NOT NULL, day TEXT NOT NULL, answer TEXT, UNIQUE (cid, text, day));
CREATE TABLE chats (cid TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE, data TEXT NOT NULL);
CREATE TABLE sources (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, status TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL, path TEXT NOT NULL DEFAULT '', proposals TEXT NOT NULL DEFAULT '[]', pages TEXT NOT NULL DEFAULT '[]', hint TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
CREATE TABLE images (source TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, n INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (source, n));
`, `
CREATE TABLE assistant (profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, data TEXT NOT NULL);
`, `
CREATE INDEX answers_task ON answers (task, created);
CREATE INDEX answers_day ON answers (profile, day);
`, `
CREATE TABLE reviews (task TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE, cid TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE, card TEXT NOT NULL, due TEXT NOT NULL, first TEXT NOT NULL);
CREATE INDEX reviews_due ON reviews (cid, due);
CREATE INDEX reviews_first ON reviews (first);
ALTER TABLE answers ADD COLUMN card TEXT;
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`, `
ALTER TABLE profiles ADD COLUMN school TEXT NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN grade INTEGER NOT NULL DEFAULT 0;
`, `
ALTER TABLE concepts ADD COLUMN tier TEXT NOT NULL DEFAULT '';
CREATE TABLE lessons (cid TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE, status TEXT NOT NULL, data TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
`, `
CREATE TABLE topics (id TEXT PRIMARY KEY, profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, status TEXT NOT NULL, thema TEXT NOT NULL, fach TEXT NOT NULL DEFAULT '', ziel TEXT NOT NULL DEFAULT '', vorwissen TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL, path TEXT NOT NULL DEFAULT '', concepts TEXT NOT NULL DEFAULT '[]', sources TEXT NOT NULL DEFAULT '[]', message TEXT NOT NULL DEFAULT '', created TEXT NOT NULL);
CREATE INDEX topics_profile ON topics (profile, created);
`];

export function openDb(dir: string) {
  if (dir !== ":memory:") mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ":memory:" ? dir : join(dir, "lernbegleiter.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const v = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (v > MIGRATIONS.length) throw new Error("Die Datenbank stammt aus einer neueren Version des Lernbegleiters.");
  for (let i = v; i < MIGRATIONS.length; i++) tx(db, () => db.exec(MIGRATIONS[i]! + `PRAGMA user_version = ${i + 1};`));
  return db;
}

export function tx<T>(db: DatabaseSync, f: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try { const r = f(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
}

/** Eine vollständige Kopie pro Tag, die letzten 14 bleiben. */
export function backup(db: DatabaseSync, dir: string, day: string) {
  const to = join(dir, "sicherungen"); mkdirSync(to, { recursive: true });
  const mine = () => readdirSync(to).filter((f) => /^lernbegleiter-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  if (!mine().includes(`lernbegleiter-${day}.db`)) { // erst fertig schreiben, dann benennen: Eine abgebrochene Kopie zählt nie als Sicherung
    const part = join(to, "unfertig.db"); rmSync(part, { force: true });
    db.prepare("VACUUM INTO ?").run(part); renameSync(part, join(to, `lernbegleiter-${day}.db`));
  }
  mine().slice(0, -14).forEach((f) => rmSync(join(to, f)));
}
