// Before the tests: the Host tree (pack/pack.mjs, once per DSH version) and WebPod's release assets the page serves.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = dirname(dirname(fileURLToPath(import.meta.url)));

export default function setup(): void {
  if (!existsSync(join(WEB, "..", "dist", "dsh-pack", "dsh-tree.json"))) execFileSync("node", [join(WEB, "..", "pack", "pack.mjs")], { stdio: "inherit" });
  execFileSync("node", [join(WEB, "scripts", "fetch-webpod.mjs")], { stdio: "inherit" });
}
