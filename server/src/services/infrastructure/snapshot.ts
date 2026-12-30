import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseSnapshot, type Folder, type Snapshot } from "./contract.js";

const limit = 1024 * 1024;
const magic = Buffer.from("BYMRI1");

export async function readBounded(path: string, max: number) {
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > max) throw new Error("Invalid file");
    const data = Buffer.allocUnsafe(stat.size + 1);
    const { bytesRead } = await file.read(data, 0, data.length, 0);
    if (bytesRead !== stat.size) throw new Error("File changed during read");
    return data.subarray(0, bytesRead);
  } finally {
    await file.close();
  }
}

export async function readKey(path: string) {
  const key = (await readBounded(path, 128)).toString().trim();
  if (!/^[0-9a-f]{64}$/i.test(key)) throw new Error("Invalid infrastructure key");
  return Buffer.from(key, "hex");
}

export function seal(folder: Folder, value: unknown, key: Buffer) {
  const body = Buffer.from(JSON.stringify(value));
  if (body.length > limit) throw new Error("Snapshot size exceeded");
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(`bymr-infrastructure-v1/${folder}`));
  const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
  return Buffer.concat([magic, nonce, cipher.getAuthTag(), ciphertext]);
}

export function unseal<K extends Folder>(folder: K, value: Buffer, key: Buffer): Snapshot<K> {
  const end = magic.length;
  if (value.length <= end + 28 || !value.subarray(0, end).equals(magic)) throw new Error("Invalid snapshot");
  const decipher = createDecipheriv("aes-256-gcm", key, value.subarray(end, end + 12));
  decipher.setAAD(Buffer.from(`bymr-infrastructure-v1/${folder}`));
  decipher.setAuthTag(value.subarray(end + 12, end + 28));
  const body = Buffer.concat([decipher.update(value.subarray(end + 28)), decipher.final()]);
  return parseSnapshot(folder, JSON.parse(body.toString()));
}

export async function writeSnapshot(folder: Folder, value: unknown, key: Buffer, dir: string) {
  const snapshot = parseSnapshot(folder, value);
  const target = join(dir, `${folder}${snapshot.error ? ".error" : ""}.bin`);
  const temp = `${target}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temp, seal(folder, value, key), { mode: 0o640, flag: "wx" });
    await rename(temp, target);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

export const readSnapshot = async <K extends Folder>(folder: K, key: Buffer, dir: string, error = false) =>
  unseal(folder, await readBounded(join(dir, `${folder}${error ? ".error" : ""}.bin`), limit + 34), key);

export const restrictedFolders = new Set<Folder>(["docker", "dockerInventory", "security", "journal", "containerEvents", "backups"]);

export const defaultSeconds: Record<Folder, number> = { host: 60, resources: 15, storage: 60, network: 30,
  services: 60, backups: 900, packages: 86400, docker: 30, dockerInventory: 300, security: 60,
  journal: 60, containerEvents: 60 };

export function sourceSeconds(folder: Folder, env = process.env) {
  const raw = Number(env[`INFRA_INTERVAL_${folder.toUpperCase()}`]);
  return Number.isInteger(raw) && raw >= defaultSeconds[folder] && raw <= 172800 ? raw : defaultSeconds[folder];
}
