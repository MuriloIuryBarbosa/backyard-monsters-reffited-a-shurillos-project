import z from "zod";

export const folders = ["host", "resources", "storage", "network", "services", "backups", "packages",
  "docker", "dockerInventory", "security", "journal", "containerEvents"] as const;
export type Folder = typeof folders[number];

const str = z.string().max(240);
const name = z.string().regex(/^[\w@.][\w@.:+-]{0,159}$/);
const num = z.number().finite();
const counter = num.nonnegative();
const pct = counter.max(100);
const date = z.iso.datetime();
const nullable = <T extends z.ZodType>(schema: T) => schema.nullable();
const list = <T extends z.ZodType>(schema: T, max = 250) => z.array(schema).max(max);
const obj = z.object;
const nullableStr = nullable(str);

export const eventKinds = {
  sshFailure: "Falha de autenticação SSH", sshSuccess: "Autenticação SSH aceita",
  ban: "Bloqueio registrado pelo Fail2ban", unban: "Desbloqueio registrado pelo Fail2ban",
  selinux: "Acesso negado por política SELinux", boot: "Inicialização registrada",
  serviceFailure: "Falha de serviço registrada", restart: "Reinicialização registrada",
  dockerError: "Erro registrado no log do container", dockerWarning: "Aviso registrado no log do container",
  dockerEntry: "Entrada registrada no log do container", journal: "Entrada registrada no journal",
} as const;

const event = obj({ time: date, source: name, container: nullable(name), level: z.enum(["info", "warning", "error"]),
  kind: z.enum(Object.keys(eventKinds) as [keyof typeof eventKinds, ...(keyof typeof eventKinds)[]]) });
const cpu = obj({ name, usage: nullable(pct), wait: nullable(pct), steal: nullable(pct) });
const process = obj({ pid: counter, name, cpu: counter, ram: counter });
const port = obj({ address: str, port: z.number().int().min(1).max(65535), target: nullable(counter),
  protocol: z.enum(["tcp", "udp", "sctp"]), scope: z.enum(["loopback", "internal", "external"]), process: nullable(name) });
const container = obj({ id: z.string().regex(/^[a-f0-9]{12,64}$/), name, image: str, imageId: str, project: name, service: nullable(name),
  state: z.enum(["running", "exited", "created", "restarting", "paused", "dead", "removing", "unknown"]),
  health: z.enum(["healthy", "unhealthy", "starting", "none"]), kind: z.enum(["task", "service", "unknown"]),
  created: nullable(date), started: nullable(date), restart: nullableStr, restarts: counter, exit: z.number().int(), oom: z.boolean(),
  privileged: z.boolean(), extraCapabilities: list(name, 64), hostNetwork: z.boolean(), hostPid: z.boolean(),
  cpu: nullable(counter), memory: nullable(counter), memoryLimit: nullable(counter), rx: nullable(counter), tx: nullable(counter),
  read: nullable(counter), write: nullable(counter), ports: list(port, 100), networks: list(name, 80), volumes: list(name, 80) });

export const schemas = {
  host: obj({ hostname: name, os: nullableStr, kernel: nullableStr, arch: str, virtualization: nullableStr,
    cpuModel: nullableStr, cpus: counter, uptime: counter }),
  resources: obj({ cpu: list(cpu, 129), load: z.tuple([counter, counter, counter]),
    memory: obj({ total: counter, free: counter, available: nullable(counter), cache: counter, buffers: counter,
      swapTotal: counter, swapFree: counter }), processes: nullable(list(process, 20)) }),
  storage: obj({ mounts: list(obj({ device: str, type: name, mount: str, total: counter, free: counter, used: counter,
    inodes: counter, inodesFree: counter }), 100), devices: nullable(list(obj({ name, type: name, size: counter }), 128)),
  directories: nullable(list(obj({ directory: str, bytes: counter }), 16)) }),
  network: obj({ interfaces: list(obj({ name, state: str, addresses: list(str, 64), rx: counter, tx: counter,
    rxRate: nullable(counter), txRate: nullable(counter) }), 100), routes: nullable(list(obj({ destination: str, gateway: nullableStr,
    interface: nullable(name), family: z.enum(["IPv4", "IPv6"]) }))), listeners: nullable(list(port)), connections: nullable(counter) }),
  services: obj({ units: list(obj({ name, load: nullableStr, active: nullableStr, sub: nullableStr, enabled: nullableStr }), 1000),
    timers: nullable(list(obj({ unit: name, activates: nullable(name), last: nullable(date), next: nullable(date) }))) }),
  docker: obj({ engine: nullableStr, compose: nullableStr, containers: list(container), statsAvailable: z.boolean() }),
  dockerInventory: obj({ images: nullable(list(obj({ id: str, ref: str, created: nullable(date), used: z.boolean(), rollback: z.boolean() }), 500)),
    volumes: nullable(list(obj({ name, attached: z.boolean() }), 500)), networks: nullable(list(name)),
    usage: nullable(list(obj({ type: str, total: str, active: str, size: str, reclaimable: str }), 10)) }),
  security: obj({ ssh: nullable(obj({ ports: list(counter, 16), rootLogin: nullableStr, password: nullableStr, publicKey: nullableStr,
    maxTries: nullable(counter), grace: nullable(counter), users: nullable(list(name, 64)) })),
  firewall: nullable(obj({ state: z.enum(["running", "not running"]), zones: nullable(list(obj({ name, active: z.boolean(),
    interfaces: list(name, 64), services: list(name, 128), ports: list(str, 128), target: nullableStr,
    richRules: counter }))), dockerChains: nullable(list(name)) })),
  fail2ban: nullable(obj({ installed: z.boolean(), jails: nullable(list(obj({ name, failures: nullable(counter),
    banned: nullable(counter), addresses: list(str, 128) }), 100)) })),
  selinux: nullable(z.enum(["Enforcing", "Permissive", "Disabled"])) }),
  backups: obj({ files: list(obj({ location: name, file: name, project: nullable(name), type: str, bytes: counter, modified: date,
    intervalHours: nullable(counter), integrityAt: nullable(date), externalAt: nullable(date), restoreAt: nullable(date) }), 250),
    locations: list(obj({ name, project: nullable(name), intervalHours: nullable(counter), available: z.boolean() }), 24) }),
  packages: obj({ packages: list(obj({ name, version: str, arch: name }), 3500), truncated: z.boolean() }),
  journal: obj({ entries: list(event, 2000), since: date, sshFailures: nullable(counter), sshSuccesses: nullable(counter) }),
  containerEvents: obj({ entries: list(event, 1000), since: date, observed: list(name) }),
};

export type Data<K extends Folder> = z.infer<(typeof schemas)[K]>;
export type Event = z.infer<typeof event>;
export type Container = z.infer<typeof container>;
export type Port = z.infer<typeof port>;
export type Snapshot<K extends Folder> = { at: string; data: Data<K> | null; error: string | null };
export type Snapshots = { [K in Folder]?: Snapshot<K> };

export const errors = ["permission", "timeout", "missing", "invalid", "collection"] as const;
export function parseSnapshot<K extends Folder>(folder: K, value: unknown): Snapshot<K> {
  const base = obj({ at: date, data: z.unknown(), error: z.enum(errors).nullable() }).parse(value);
  if (base.error && base.data === null) return { ...base, data: null };
  if (base.error) throw new Error("Invalid error envelope");
  return { ...base, data: schemas[folder].parse(base.data) as Data<K> };
}
