import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/** Prüft die Dateien des Home-Assistant-Add-ons gegeneinander. Den fertigen Container prüft test/container.sh. */
const read = (f: string) => readFileSync(new URL("../" + f, import.meta.url), "utf8");
const config = read("lernbegleiter/config.yaml");
/** Die eingerückten Zeilen unter einem Schlüssel, ohne YAML-Bibliothek. */
const block = (key: string) => Object.fromEntries([...(config.match(new RegExp(`^${key}:\\n((?:  .*\\n)+)`, "m"))?.[1] ?? "").matchAll(/^  (\w+): *(.*)$/gm)].map((m) => [m[1]!, m[2]!]));
const options = block("options"), schema = block("schema");

test("Add-on: Optionen, Schema und Startskript passen zusammen", () => {
  assert.ok(Object.keys(schema).length > 5);
  for (const k of Object.keys(options)) assert.ok(k in schema, `${k} fehlt im Schema`);
  for (const [k, type] of Object.entries(schema)) {
    // Home Assistant prüft auch Vorgaben: Ein leerer Text ist zum Beispiel keine gültige url.
    assert.equal(k in options, !type.endsWith("?"), `${k}: optionale Felder haben keine Vorgabe, alle anderen schon`);
    assert.match(read("lernbegleiter/run.sh"), new RegExp(`(get|yn) ${k}\\)`), `${k} wird im Startskript nicht gelesen`);
  }
});

test("Add-on: Version ist überall dieselbe", () => {
  const v = /^version: "(.+)"$/m.exec(config)?.[1];
  assert.equal(JSON.parse(read("package.json")).version, v); assert.equal(/^## (.+)$/m.exec(read("lernbegleiter/CHANGELOG.md"))?.[1], v);
});
