import { join } from "node:path";
import z from "zod";
import type { PostgresEM } from "../../types/PostgresEM.js";
import { logger } from "../../utils/logger.js";
import { folders, type Folder, type Snapshot, type Snapshots } from "./contract.js";
import { AlertTracker, diagnose, fresh, health, metrics, type Alert, type Result } from "./diagnostics.js";
import { readKey, readSnapshot, restrictedFolders } from "./snapshot.js";
import { InfrastructureStore } from "./store.js";
import { alertTable, containerView, pages, pageView, type Page } from "./views.js";

const definitions: Record<Folder, string> = { host: "Linux", resources: "/proc e ps", storage: "mountinfo, statfs, lsblk e du",
  network: "/proc/net/dev, ip e ss", services: "systemd", backups: "Fontes configuradas", packages: "RPM", docker: "Docker Engine",
  dockerInventory: "Inventário Docker", security: "sshd, Firewalld, Fail2ban e SELinux", journal: "Journal e audit",
  containerEvents: "Logs estruturados de containers" };
export const slug = z.string().regex(/^[\w@.][\w@.:+-]{0,159}$/);
export const containerId = z.string().regex(/^[a-f0-9]{64}$/);
const seriesName = z.string().max(192).regex(/^(?:host\.(?:cpu|ram|swap|disk|diskBytes|inodes|load1|load5|load15|rx|tx|iowait|steal|collector|health)|security\.(?:sshFailures|sshSuccesses|alerts)|container\.[a-f0-9]{64}\.(?:cpu|ram|restarts)|project\.[\w@.:+-]{1,160}\.running)$/);
const historyQuery = z.object({ period: z.enum(["15m", "1h", "24h", "7d", "30d"]).default("1h"),
  from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), series: z.string().max(1200).optional() });
const logsQuery = z.object({ from: z.iso.datetime().optional(), to: z.iso.datetime().optional(), source: slug.optional(),
  container: slug.optional(), level: z.enum(["info", "warning", "error"]).optional(), search: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).max(200).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25) });
const windowHours = { "15m": 0.25, "1h": 1, "24h": 24, "7d": 168, "30d": 720 };

function period(from: string | undefined, to: string | undefined, hours: number, maxHours: number) {
  const end = to ? Date.parse(to) : Date.now();
  const start = from ? Date.parse(from) : end - hours * 3600000;
  if (start >= end || end - start > maxHours * 3600000 || end > Date.now() + 60000) {
    throw new z.ZodError([{ code: "custom", path: ["from"], message: "Invalid time range" }]);
  }
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
}

class Monitor {
  private store?: InfrastructureStore;
  private running = false;
  private dir = "";
  private keyPath = "";
  private nextTrim = 0;
  private tracker = new AlertTracker();
  private hydrated = false;
  private diskDayAgo?: number;
  private nextBaseline = 0;
  private previousRestarts = new Map<string, { value: number; since: number; count: number }>();
  private lastEventSource = new Map<Folder, string>();
  private pendingAlerts = new Map<string, Alert>();
  private lastSample = 0;
  private readFailure = new Map<Folder, string>();
  private persistenceAvailable = false;
  private snapshots: Snapshots = {};
  private results: Result[] = [];
  private active: Alert[] = [];
  private score = health([], []);

  start(em: PostgresEM) {
    if (this.running) return;
    this.dir = process.env.INFRA_SNAPSHOT_DIR ?? "";
    this.keyPath = process.env.INFRA_KEY_FILE ?? "";
    if (!this.dir || !this.keyPath) return;
    this.running = true;
    this.store = new InfrastructureStore(em.getConnection());
    const schedule = async () => {
      await this.poll().catch(() => logger.warn("Infrastructure polling failed"));
      setTimeout(schedule, 5000).unref();
    };
    void schedule();
  }

  private async read<K extends Folder>(folder: K, key: Buffer, now: number) {
    const path = join(this.dir, restrictedFolders.has(folder) ? "restricted" : "host");
    const read = (error: boolean) => readSnapshot(folder, key, path, error).catch((reason: NodeJS.ErrnoException) => {
      if (reason.code !== "ENOENT") this.readFailure.set(folder, reason.code === "EACCES" ? "permission" : "invalid");
      return undefined;
    });
    const [snapshot, error] = await Promise.all([read(false), read(true)]);
    const previous: Snapshot<K> | undefined = this.snapshots[folder];
    const valid = snapshot?.data && Date.parse(snapshot.at) <= now + 30000 && (!previous || snapshot.at >= previous.at) ? snapshot : undefined;
    const latest = valid ?? previous;
    const failed = error?.error && Date.parse(error.at) <= now + 30000 && (!latest || error.at > latest.at) ? error.error : null;
    if (valid && !failed) this.readFailure.delete(folder);
    if (failed && !latest) this.readFailure.set(folder, failed);
    if (latest) Object.assign(this.snapshots, { [folder]: { ...latest, error: failed ?? this.readFailure.get(folder) ?? null } });
  }

  private async poll() {
    const store = this.store!;
    const key = await readKey(this.keyPath).catch(() => null);
    const now = Date.now();
    if (key) await Promise.all(folders.map((folder) => this.read(folder, key, now)));
    else for (const folder of folders) {
      this.readFailure.set(folder, "invalid");
      if (this.snapshots[folder]) this.snapshots[folder]!.error = "invalid";
    }
    const bucket = Math.floor(now / 15000) * 15000;
    if (bucket <= this.lastSample) return;
    this.lastSample = bucket;
    if (!this.hydrated) {
      try {
        this.tracker.restore(await store.alerts(true));
        this.hydrated = true;
      } catch { this.persistenceAvailable = false; }
    }
    if (now >= this.nextBaseline) {
      this.nextBaseline = now + 3600000;
      try { this.diskDayAgo = await store.diskYesterday(now); }
      catch { this.nextBaseline = now + 60000; }
    }
    const values = metrics(this.snapshots, now);
    this.results = this.snapshots.host || this.snapshots.resources || this.snapshots.docker ? diagnose(this.snapshots, values, now, this.diskDayAgo) : [];
    this.observeRestarts(now);
    const { active, changes } = this.tracker.update(this.results, now);
    this.active = active;
    this.score = health(this.results, active);
    if (this.score.score !== null) values["host.health"] = this.score.score;
    if (this.results.length) values["security.alerts"] = active.length;
    for (const alert of changes) this.pendingAlerts.set(`${alert.id}/${alert.since}`, alert);
    try {
      await store.saveMetrics(new Date(bucket).toISOString(), values);
      for (const folder of ["journal", "containerEvents"] as const) {
        const snapshot = this.snapshots[folder];
        if (snapshot?.data && snapshot.at !== this.lastEventSource.get(folder) && fresh(this.snapshots, folder, now)) {
          await store.saveEvents(snapshot.data.entries);
          this.lastEventSource.set(folder, snapshot.at);
        }
      }
      for (const [key, item] of this.pendingAlerts) { await store.saveAlert(item); this.pendingAlerts.delete(key); }
      if (now >= this.nextTrim) { await store.trim(); this.nextTrim = now + 3600000; }
      this.persistenceAvailable = true;
    } catch {
      this.persistenceAvailable = false;
      logger.warn("Infrastructure observations could not be persisted");
    }
  }

  private observeRestarts(now: number) {
    const containers = fresh(this.snapshots, "docker", now) ? this.snapshots.docker?.data?.containers : undefined;
    let changes = 0;
    if (containers) {
      const seen = new Map<string, { value: number; since: number; count: number }>();
      for (const item of containers) {
        const old = this.previousRestarts.get(item.id);
        const window = old && now - old.since < 600000;
        const count = (window ? old.count : 0) + (old ? Math.max(0, item.restarts - old.value) : 0);
        seen.set(item.id, { value: item.restarts, since: window ? old.since : now, count });
        changes = Math.max(changes, count);
      }
      const observed = this.previousRestarts.size > 0 || !containers.length;
      this.previousRestarts = seen;
      this.results.push({ id: "restarts", category: "stability", title: "Reinicializações recorrentes", evidence: "Maior variação por container em 10 minutos",
        value: observed ? changes : null, limit: "3 por container", impact: "O serviço pode interromper conexões repetidamente.",
        recommendation: "Consulte o estado de saída e os eventos do container.", severity: !observed ? "unknown" : changes >= 3 ? "attention" : "ok",
        exit: changes < 3, timestamp: new Date(now).toISOString() });
    }
  }

  private envelope<T>(data: T, used: readonly Folder[], extraErrors: string[] = []) {
    const now = Date.now();
    const sources = used.map((folder) => {
      const snapshot = this.snapshots[folder];
      const code = snapshot?.error ?? this.readFailure.get(folder) ?? null;
      return { id: folder, name: definitions[folder], collectedAt: snapshot?.at ?? null,
        status: fresh(this.snapshots, folder, now) ? "current" : snapshot?.data ? "stale" : "unavailable", error: code };
    });
    const usable = sources.some((source) => source.collectedAt !== null);
    const current = sources.some((source) => source.status === "current");
    const successful = this.running && (used.length ? usable : extraErrors.length === 0);
    return { status: !successful ? "unavailable" : !current && used.length ? "stale"
      : sources.some((source) => source.status !== "current") || extraErrors.length ? "partial" : "ok",
    collectedAt: sources.flatMap((source) => source.collectedAt ?? []).sort().at(-1) ?? null,
    collectorAt: this.snapshots.host?.at ?? null, collectorStatus: fresh(this.snapshots, "host", now) ? "current"
      : this.snapshots.host ? "stale" : "unavailable", updated: current, sources,
    errors: [...sources.flatMap((source) => source.error ? [`${source.id}:${source.error}`] : []), ...extraErrors],
    unavailable: sources.filter((source) => source.status === "unavailable").map((source) => source.id), data };
  }

  page(page: Page) {
    const result = pageView(page, { snapshots: this.snapshots, results: this.results, alerts: this.active, health: this.score });
    const used: readonly Folder[] = pages[page];
    const s = this.snapshots;
    const measures = {
      resources: { cpu: s.resources?.data?.cpu[0]?.usage, availableMemory: s.resources?.data?.memory.available,
        processes: s.resources?.data?.processes },
      storage: { devices: s.storage?.data?.devices, directories: s.storage?.data?.directories },
      network: { routes: s.network?.data?.routes, listeners: s.network?.data?.listeners, connections: s.network?.data?.connections },
      docker: { usage: s.docker?.data?.statsAvailable || null, compose: s.docker?.data?.compose },
      dockerInventory: { images: s.dockerInventory?.data?.images, volumes: s.dockerInventory?.data?.volumes, usage: s.dockerInventory?.data?.usage },
      security: { ssh: s.security?.data?.ssh, firewall: s.security?.data?.firewall, fail2ban: s.security?.data?.fail2ban, selinux: s.security?.data?.selinux },
      services: { timers: s.services?.data?.timers }, backups: { locations: s.backups?.data?.locations.length || null },
    } as const;
    const missing = Object.entries(measures).flatMap(([folder, values]) => used.includes(folder as Folder) && s[folder as Folder]?.data
      ? Object.entries(values).flatMap(([metric, value]) => value == null ? [`${folder}.${metric}`] : []) : []);
    const response = this.envelope(result, used);
    return { ...response, status: response.status === "ok" && missing.length ? "partial" : response.status,
      unavailable: [...response.unavailable, ...missing] };
  }

  container(id: string) {
    const item = this.snapshots.docker?.data?.containers.find((container) => container.id === id);
    return item ? this.envelope(containerView(item), ["docker"]) : null;
  }

  async alerts() {
    const previous = this.store && this.persistenceAvailable ? await this.store.alerts().catch(() => null) : null;
    const current = new Map(this.active.map((alert) => [`${alert.id}/${alert.since}`, alert]));
    for (const alert of previous ?? []) if (!current.has(`${alert.id}/${alert.since}`)) current.set(`${alert.id}/${alert.since}`, alert);
    const table = alertTable([...current.values()].sort((a, b) => b.changedAt.localeCompare(a.changedAt)));
    return this.envelope({ title: "Alertas", cards: [], notes: [], tables: [table] }, [], previous === null ? ["history:unavailable"] : []);
  }

  async history(input: unknown) {
    const query = historyQuery.parse(input);
    const times = period(query.from, query.to, windowHours[query.period], 720);
    const series = z.array(seriesName).min(1).max(8).parse([...new Set(query.series?.split(",") ?? ["host.cpu", "host.ram", "host.disk", "host.swap"])]);
    const result = this.store && this.persistenceAvailable ? await this.store.history({ ...times, series }).catch(() => null) : null;
    return this.envelope({ ...times, series, ...(result ?? { points: [], seconds: 15 }) }, [], result === null ? ["history:unavailable"] : []);
  }

  async logs(input: unknown, id?: string) {
    const query = logsQuery.parse(input);
    const times = period(query.from, query.to, 24, 168);
    if (id) {
      const item = this.snapshots.docker?.data?.containers.find((container) => container.id === id);
      if (!item) return null;
      query.container = item.name;
    }
    const used = query.container ? ["containerEvents"] as const : ["journal", "containerEvents"] as const;
    const result = this.store && this.persistenceAvailable ? await this.store.logs({ ...query, ...times }).catch(() => null) : null;
    const extra = result === null ? ["logs:unavailable"] : [];
    if (query.container && !this.snapshots.containerEvents?.data?.observed.includes(query.container)) extra.push("container:unavailable");
    return this.envelope({ ...times, ...(result ?? { rows: [], page: query.page, hasMore: false }) }, used, extra);
  }
}

export const infrastructure = new Monitor();

export function infrastructureAccess(user: { server_role: string; can_manage_roles: boolean; banned?: boolean; archived_at?: unknown }) {
  return user.server_role === "moderator" && user.can_manage_roles && !user.banned && !user.archived_at;
}
