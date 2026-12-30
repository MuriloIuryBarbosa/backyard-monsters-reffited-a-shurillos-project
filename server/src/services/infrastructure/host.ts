import { arch, cpus, hostname, release, uptime } from "node:os";
import { lstat, readdir, statfs } from "node:fs/promises";
import { basename, isAbsolute, join } from "node:path";
import z from "zod";
import type { Data, Port } from "./contract.js";
import { cleanName, command, integer, ipAddress, iso, lines, optional, read, safeText, scope, words } from "./probe.js";
import { readBounded } from "./snapshot.js";

export async function host(): Promise<Data<"host">> {
  const [os, virtualization] = await Promise.all([optional(read("/etc/os-release")), optional(command("virt", []))]);
  const cores = cpus();
  return { hostname: cleanName(hostname()) ?? "host", os: os?.match(/^PRETTY_NAME="?([^"\n]+)"?$/m)?.[1] ?? null,
    kernel: release(), arch: arch(), virtualization, cpuModel: cores[0]?.model.trim() ?? null, cpus: cores.length, uptime: uptime() };
}

let cpuPrevious = new Map<string, number[]>();
export async function resources(): Promise<Data<"resources">> {
  const [cpuFile, memFile, loadFile, processes] = await Promise.all([read("/proc/stat"), read("/proc/meminfo"), read("/proc/loadavg"),
    optional(command("ps", ["-eo", "pid=,pcpu=,rss=,comm="]))]);
  const now = new Map<string, number[]>();
  const cpu = lines(cpuFile).filter((line) => /^cpu\d*\s/.test(line)).slice(0, 129).map((line) => {
    const [name, ...columns] = words(line);
    const counters = columns.slice(0, 8).map(Number);
    now.set(name, counters);
    const previous = cpuPrevious.get(name);
    const delta = counters.map((counter, i) => counter - (previous?.[i] ?? counter));
    const total = delta.reduce((sum, value) => sum + value, 0);
    if (!previous || delta.some((value) => value < 0) || !total) return { name, usage: null, wait: null, steal: null };
    return { name, usage: 100 * (total - delta[3] - delta[4]) / total, wait: 100 * delta[4] / total, steal: 100 * delta[7] / total };
  });
  cpuPrevious = now;
  const mem = Object.fromEntries([...memFile.matchAll(/^(\w+):\s+(\d+) kB/gm)].map((match) => [match[1], Number(match[2]) * 1024]));
  const processRows = processes === null ? null : lines(processes).flatMap((line) => {
    const [pid, cpu, rss, commandName] = words(line);
    const name = cleanName(commandName);
    return name && integer(pid) !== null && Number.isFinite(Number(cpu)) && integer(rss) !== null
      ? [{ pid: Number(pid), name, cpu: Number(cpu), ram: Number(rss) * 1024 }] : [];
  });
  const top = processRows?.toSorted((a, b) => b.cpu - a.cpu).slice(0, 10)
    .concat(processRows.toSorted((a, b) => b.ram - a.ram).slice(0, 10));
  return { cpu, load: words(loadFile).slice(0, 3).map(Number) as Data<"resources">["load"],
    memory: { total: mem.MemTotal, free: mem.MemFree, available: mem.MemAvailable ?? null,
      cache: mem.Cached + (mem.SReclaimable ?? 0), buffers: mem.Buffers, swapTotal: mem.SwapTotal, swapFree: mem.SwapFree },
    processes: top ? [...new Map(top.map((row) => [row.pid, row])).values()] : null };
}

let directoryCache: { at: number; rows: Data<"storage">["directories"] } | undefined;
async function directories() {
  if (directoryCache && Date.now() - directoryCache.at < 900000) return directoryCache.rows;
  const paths = (process.env.INFRA_DU_PATHS ?? "").split(",").filter((path) => path.startsWith("/") && path !== "/").slice(0, 6);
  if (!paths.length) return null;
  const rows = [];
  for (const path of paths) {
    const data = await optional(command("du", ["-s", "-x", "-B1", "--", path], 1800, 4096));
    const bytes = integer(data?.split("\t")[0]);
    if (bytes !== null) rows.push({ directory: safeText(path), bytes });
  }
  directoryCache = { at: Date.now(), rows: rows.length ? rows : null };
  return directoryCache.rows;
}

export async function storage(): Promise<Data<"storage">> {
  const [mountFile, blocks, diskDirectories] = await Promise.all([read("/proc/self/mountinfo"),
    optional(command("lsblk", ["-J", "-b", "-l", "-o", "NAME,TYPE,SIZE"])), directories()]);
  const mounts: Data<"storage">["mounts"] = [];
  const devicesSeen = new Set<string>();
  const allowed = new Set(["xfs", "ext2", "ext3", "ext4", "btrfs", "f2fs", "zfs", "vfat", "exfat", "ntfs", "ntfs3"]);
  const pathValue = (value: string) => value.replace(/\\([0-7]{3})/g, (_, code) => String.fromCharCode(parseInt(code, 8)));
  for (const line of lines(mountFile)) {
    const [before, after] = line.split(" - ");
    if (!after) continue;
    const [, , deviceId, , target] = words(before);
    const [type, source] = words(after);
    const deviceKey = type === "zfs" ? source : deviceId;
    if (!allowed.has(type) || devicesSeen.has(deviceKey)) continue;
    const mount = pathValue(target);
    const stat = await optional(statfs(mount));
    if (!stat || !stat.blocks) continue;
    devicesSeen.add(deviceKey);
    mounts.push({ device: safeText(pathValue(source)), type, mount: safeText(mount), total: stat.blocks * stat.bsize,
      free: stat.bavail * stat.bsize, used: (stat.blocks - stat.bfree) * stat.bsize, inodes: stat.files, inodesFree: stat.ffree });
    if (mounts.length === 100) break;
  }
  const devices = blocks === null ? null : (JSON.parse(blocks).blockdevices as Record<string, unknown>[]).slice(0, 128)
    .flatMap((entry) => {
      const name = cleanName(entry.name), type = cleanName(entry.type), size = integer(entry.size);
      return name && type && size !== null ? [{ name, type, size }] : [];
    });
  return { mounts, devices, directories: diskDirectories };
}

let lastNet = { at: 0, counters: new Map<string, number[]>() };
export async function network(): Promise<Data<"network">> {
  const [counters, addr, v4, v6, listening, established] = await Promise.all([read("/proc/net/dev"),
    optional(command("ip", ["-j", "address", "show"])), optional(command("ip", ["-4", "-j", "route", "show"])),
    optional(command("ip", ["-6", "-j", "route", "show"])), optional(command("ss", ["-H", "-lntup"])),
    optional(command("ss", ["-H", "-tn", "state", "established"]))]);
  const addresses: { ifname: string; operstate: string; addr_info?: { local: string; prefixlen: number }[] }[] = addr ? JSON.parse(addr) : [];
  const time = performance.now();
  const now = new Map<string, number[]>();
  const interfaces = [];
  for (const line of lines(counters).slice(2, 102)) {
    const [key, data] = line.split(":");
    const name = cleanName(key.trim());
    if (!name || !data) continue;
    const parts = words(data).map(Number);
    const rx = parts[0], tx = parts[8];
    const previous = lastNet.counters.get(name);
    const seconds = (time - lastNet.at) / 1000;
    const link = addresses.find((item) => item.ifname === name);
    const state = link?.operstate ?? (await optional(read(`/sys/class/net/${name}/operstate`)))?.trim();
    now.set(name, [rx, tx]);
    interfaces.push({ name, state: safeText(state || "indisponível"), rx, tx,
      addresses: (link?.addr_info ?? []).slice(0, 64).flatMap((item) => ipAddress(item.local) ? [`${item.local}/${item.prefixlen}`] : []),
      rxRate: previous && seconds > 0 && rx >= previous[0] ? (rx - previous[0]) / seconds : null,
      txRate: previous && seconds > 0 && tx >= previous[1] ? (tx - previous[1]) / seconds : null });
  }
  lastNet = { at: time, counters: now };
  const routes: Data<"network">["routes"] = v4 === null && v6 === null ? null : (["IPv4", "IPv6"] as const).flatMap((family) => {
    const input = family === "IPv4" ? v4 : v6;
    const items: { dst?: string; gateway?: string; dev?: string }[] = input ? JSON.parse(input) : [];
    return items.map((item) => ({ family, destination: safeText(item.dst ?? "default"), gateway: ipAddress(item.gateway ?? ""), interface: cleanName(item.dev) }));
  }).slice(0, 250);
  return { interfaces, routes, listeners: listening === null ? null : lines(listening).flatMap((line): Port[] => {
    const [protocol, , , , local] = words(line);
    if ((protocol !== "tcp" && protocol !== "udp") || !local) return [];
    const split = local.lastIndexOf(":");
    const address = ipAddress(local.slice(0, split));
    const port = integer(local.slice(split + 1));
    if (!address || port === null || port < 1 || port > 65535) return [];
    return [{ protocol, address, port, target: null, scope: scope(address), process: cleanName(line.match(/users:\(\("([^"]+)"/)?.[1]) }];
  }).slice(0, 250), connections: established === null ? null : lines(established).length };
}

export async function services(): Promise<Data<"services">> {
  const args = ["--no-pager", "--no-legend", "--plain"];
  const [current, files, timers] = await Promise.all([optional(command("systemctl", ["list-units", "--all", "--type=service", ...args])),
    optional(command("systemctl", ["list-unit-files", "--type=service", ...args])),
    optional(command("systemctl", ["show", "--no-pager", "-p", "Id,Triggers,LastTriggerUSec,NextElapseUSecRealtime", "--", "*.timer"]))]);
  if (current === null && files === null) throw new Error("systemd unavailable");
  const units = new Map<string, Data<"services">["units"][number]>();
  for (const line of lines(files ?? "")) {
    const [raw, enabled] = words(line);
    const name = cleanName(raw);
    if (name?.endsWith(".service")) units.set(name, { name, load: null, active: null, sub: null, enabled: safeText(enabled) });
  }
  for (const line of lines(current ?? "")) {
    const [raw, load, active, sub] = words(line);
    const name = cleanName(raw);
    if (name?.endsWith(".service")) units.set(name, { name, load, active, sub, enabled: units.get(name)?.enabled ?? null });
  }
  const stamp = (value: string | undefined) => {
    if (!value) return null;
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : iso(value);
  };
  const rows = timers === null ? null : timers.split(/\n\s*\n/).slice(0, 250).flatMap((block) => {
    const fields = Object.fromEntries(lines(block).map((line) => {
      const split = line.indexOf("=");
      return [line.slice(0, split), line.slice(split + 1)];
    }));
    const unit = cleanName(fields.Id);
    return unit ? [{ unit, activates: cleanName(words(fields.Triggers ?? "")[0]), last: stamp(fields.LastTriggerUSec), next: stamp(fields.NextElapseUSecRealtime) }] : [];
  });
  return { units: [...units.values()].slice(0, 1000), timers: rows };
}

const backupName = z.string().refine((value) => cleanName(value) !== null);
const backupConfig = z.object({ locations: z.array(z.object({ name: backupName, path: z.string().refine(isAbsolute),
  project: backupName.nullable().default(null), intervalHours: z.number().int().min(1).max(8760).nullable().default(null) })).max(24),
  evidence: z.array(z.object({ location: backupName, file: backupName, modified: z.iso.datetime(), bytes: z.number().int().nonnegative(),
    integrityAt: z.iso.datetime().nullable().default(null), externalAt: z.iso.datetime().nullable().default(null),
    restoreAt: z.iso.datetime().nullable().default(null) })).max(250).default([]) });

export async function backups(): Promise<Data<"backups">> {
  const config = process.env.INFRA_BACKUP_CONFIG;
  if (!config) return { files: [], locations: [] };
  const settings = backupConfig.parse(JSON.parse((await readBounded(config, 65536)).toString()));
  const result: Data<"backups"> = { files: [], locations: [] };
  for (const { name, path, project, intervalHours } of settings.locations) {
    const directory = await optional(readdir(path, { withFileTypes: true }));
    result.locations.push({ name, project, intervalHours, available: directory !== null });
    if (!directory) continue;
    const files = [];
    for (const entry of directory.slice(0, 500)) {
      const file = cleanName(basename(entry.name));
      const type = file?.match(/\.(?:tar\.(?:gz|zst|xz|bz2)|sql\.(?:gz|zst)|dump(?:\.gz)?|bak|zip|sql|zst|tgz|tar|gz|xz)$/i)?.[0].slice(1);
      if (!file || !type || !entry.isFile()) continue;
      const stat = await optional(lstat(join(path, entry.name)));
      if (!stat?.isFile()) continue;
      const modified = stat.mtime.toISOString();
      const evidence = settings.evidence.find((item) => item.location === name && item.file === file &&
        item.modified === modified && item.bytes === stat.size);
      const verified = (value: string | null | undefined) => value && Date.parse(value) <= Date.now() && value >= modified ? value : null;
      files.push({ location: name, file, project, intervalHours, bytes: stat.size, modified, type,
        integrityAt: verified(evidence?.integrityAt), externalAt: verified(evidence?.externalAt), restoreAt: verified(evidence?.restoreAt) });
    }
    result.files.push(...files.sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 10));
  }
  return result;
}

export async function packages(): Promise<Data<"packages">> {
  const output = await command("rpm", ["-qa", "--qf", "%{NAME}\t%{VERSION}-%{RELEASE}\t%{ARCH}\n"], 12000);
  const rows = lines(output).flatMap((line) => {
    const [n, version, a] = line.split("\t");
    const name = cleanName(n), arch = cleanName(a);
    return name && arch ? [{ name, version: safeText(version), arch }] : [];
  });
  return { packages: rows.slice(0, 3500), truncated: rows.length > 3500 };
}
