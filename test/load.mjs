// Loads the page's own scripts, which are plain <script> files, and a few short ways to use them.
import fs from "node:fs";
import vm from "node:vm";

for (const f of ["sign-core.js", "unpack-core.js", "plist-core.js", "disk-core.js", "dmg-core.js"]) vm.runInThisContext(fs.readFileSync(new URL("../" + f, import.meta.url), "utf8"), { filename: f });
const { DMGCORE } = globalThis;
export const facts = (b) => DMGCORE.open(new Blob([b]));
// The sentence that an image is refused with, or "" if it isn't.
export const sentence = (b) => facts(b).then(() => "", (e) => e.say || "no sentence: " + e.stack);
// What the page would show for the first app: a state, or "refused".
export async function calm(b) {
  let f;
  try { f = await facts(b); } catch { return "refused"; }
  if (!f.apps.length || f.apps[0].bad) return "refused";
  try { return (await DMGCORE.sign(f, f.apps[0])).state; } catch { return "unchecked"; }
}
