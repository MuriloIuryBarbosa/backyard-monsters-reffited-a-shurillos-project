import { hostname } from "node:os";
import { folders, type Folder } from "./contract.js";
import { backups, host, network, packages, resources, services, storage } from "./host.js";
import { docker, dockerInventory, containerEvents } from "./docker.js";
import { journal, security } from "./security.js";
import { ProbeError } from "./probe.js";
import { readKey, restrictedFolders, sourceSeconds, writeSnapshot } from "./snapshot.js";

const sources = { host, resources, storage, network, services, backups, packages, docker, dockerInventory, security, journal, containerEvents };

export async function collect(group: "host" | "restricted", once = false) {
  if (process.platform !== "linux") throw new Error("Linux is required");
  if (group === "host" && process.getuid?.() === 0) throw new Error("Host collector requires a non-root account");
  const dir = process.env.INFRA_OUTPUT_DIR;
  if (!dir || !process.env.INFRA_KEY_FILE) throw new Error("Missing collector configuration");
  const key = await readKey(process.env.INFRA_KEY_FILE);
  const enabled = folders.filter((folder) => restrictedFolders.has(folder) === (group === "restricted"));
  const next = new Map(enabled.map((folder) => [folder, 0]));
  async function sample(folder: Folder) {
    const at = new Date().toISOString();
    try {
      const data = await sources[folder]();
      await writeSnapshot(folder, { at, data, error: null }, key, dir!);
      if (once) console.log(`${folder}: ok`);
      return true;
    } catch (error) {
      const code = error instanceof ProbeError ? error.code : "collection";
      console.warn(`${folder}: ${code}`);
      await writeSnapshot(folder, { at, data: null, error: code }, key, dir!);
      return false;
    }
  }
  console.log(`BYMR infrastructure collector (${group}) started on ${hostname()}`);
  while (next.size) {
    const [folder, scheduled] = [...next].sort((a, b) => a[1] - b[1])[0];
    await Bun.sleep(Math.max(0, scheduled - performance.now()));
    const success = await sample(folder);
    if (once) next.delete(folder);
    else next.set(folder, performance.now() + Math.min(sourceSeconds(folder), success ? Infinity : 300) * 1000);
  }
}

if (import.meta.main) {
  const group = process.argv[2];
  if (group !== "host" && group !== "restricted") {
    console.error("Usage: bun collector.ts host|restricted [--once]");
    process.exitCode = 2;
  } else await collect(group, process.argv[3] === "--once").catch(() => {
    console.error("Infrastructure collector could not start or write snapshots.");
    process.exitCode = 1;
  });
}
