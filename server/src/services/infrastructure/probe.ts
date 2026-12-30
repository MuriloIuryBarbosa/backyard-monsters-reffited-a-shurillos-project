import { readFile } from "node:fs/promises";
import { isIP } from "node:net";
import type { Port } from "./contract.js";

const executables = { docker: "/usr/bin/docker", ip: "/usr/sbin/ip", ss: "/usr/sbin/ss", systemctl: "/usr/bin/systemctl",
  journalctl: "/usr/bin/journalctl", rpm: "/usr/bin/rpm", lsblk: "/usr/bin/lsblk", ps: "/usr/bin/ps",
  du: "/usr/bin/du", sshd: "/usr/sbin/sshd", getenforce: "/usr/sbin/getenforce", firewall: "/usr/bin/firewall-cmd",
  fail2ban: "/usr/bin/fail2ban-client", nft: "/usr/sbin/nft", who: "/usr/bin/who", virt: "/usr/bin/systemd-detect-virt",
  ausearch: "/usr/sbin/ausearch" } as const;

export class ProbeError extends Error {
  constructor(readonly code: "permission" | "timeout" | "missing" | "invalid" | "collection") { super(code); }
}

export async function command(program: keyof typeof executables, args: string[], budget = 3000, max = 512 * 1024, both = false) {
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn([executables[program], ...args], { stdin: "ignore", stdout: "pipe", stderr: both ? "pipe" : "ignore",
      env: { PATH: "/usr/sbin:/usr/bin", LC_ALL: "C", HOME: "/nonexistent", DOCKER_HOST: "unix:///var/run/docker.sock" } });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new ProbeError(code === "ENOENT" ? "missing" : code === "EACCES" ? "permission" : "collection");
  }
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill(9); }, budget);
  let size = 0;
  async function drain(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max) { child.kill(9); throw new ProbeError("invalid"); }
        chunks.push(value);
      }
      return Buffer.concat(chunks).toString("utf8").trimEnd();
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  try {
    const output = await Promise.all([drain(child.stdout as ReadableStream<Uint8Array>),
      both ? drain(child.stderr as ReadableStream<Uint8Array>) : ""]);
    const exit = await child.exited;
    if (timedOut) throw new ProbeError("timeout");
    if (exit !== 0) throw new ProbeError("collection");
    return output.filter(Boolean).join("\n");
  } finally {
    clearTimeout(timer);
    await child.exited;
  }
}

export const read = (path: string) => readFile(path, "utf8");
export const optional = async <T>(promise: Promise<T>): Promise<T | null> => promise.catch(() => null);
export const lines = (input: string) => input.split("\n").filter((line) => line.trim());
export const words = (input: string) => input.trim().split(/\s+/).filter(Boolean);
export const cleanName = (value: unknown) => typeof value === "string" && /^[\w@.][\w@.:+-]{0,159}$/.test(value) ? value : null;
export const safeText = (value: unknown) => String(value ?? "").replace(/[\p{C}]/gu, "").slice(0, 240);
export const integer = (value: unknown) => /^\d{1,15}$/.test(String(value)) ? Number(value) : null;
export const iso = (value: unknown) => {
  if (typeof value !== "string" || !/^20\d{2}-/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

export function scope(address: string): Port["scope"] {
  const ip = address.toLowerCase().split("%")[0];
  const mapped = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (mapped === "::1" || mapped.startsWith("127.")) return "loopback";
  if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(mapped)
    || /^(f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(mapped)) return "internal";
  return "external";
}

export function ipAddress(raw: string) {
  const address = raw.replace(/^[[]|[\]]$/g, "");
  return address === "*" || isIP(address.split("%")[0]) ? address : null;
}
