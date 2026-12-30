// Builds dist/capgauge.html: one file OBS can open from disk. Browsers refuse to
// load modules from file://, so the modules are joined into one script.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const parts = [];
for (const file of ["engine", "chat", "render", "sound", "obs", "powerups", "setup"]) {
  const source = await readFile(`${root}widget/${file}.js`, "utf8");
  parts.push(source.replace(/^import .*$/gm, "").replace(/^export /gm, ""));
}
const shell = await readFile(`${root}widget/standalone.html`, "utf8");
await mkdir(`${root}dist`, { recursive: true });
await writeFile(`${root}dist/capgauge.html`, shell.replace("/*SCRIPT*/", () => parts.join("\n")));
console.log("built dist/capgauge.html");
