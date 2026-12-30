import type { Container, Data, Event, Port } from "./contract.js";
import { cleanName, command, ipAddress, iso, lines, optional, safeText, scope } from "./probe.js";

const jsonField = (field: string) => `{{json ${field}}}`;
const composeFields = ["project", "service", "oneoff"].map((label) =>
  `{{with index .Config "Labels"}}{{json (index . "com.docker.compose.${label}")}}{{else}}null{{end}}`);
const format = [...[".Id", ".Name", ".Config.Image", ".Image"].map(jsonField), ...composeFields,
  jsonField(".State.Status"), '{{with index .State "Health"}}{{json (index . "Status")}}{{else}}null{{end}}',
  ...[".Created", ".State.StartedAt", ".HostConfig.RestartPolicy.Name", ".RestartCount", ".State.ExitCode",
  ".State.OOMKilled", ".HostConfig.Privileged", '(index .HostConfig "CapAdd")', ".HostConfig.NetworkMode", ".HostConfig.PidMode",
  '(index .HostConfig "PortBindings")', '(index .Config "ExposedPorts")', '(index .NetworkSettings "Networks")',
  ".HostConfig.Memory", '(index .NetworkSettings "Ports")'].map(jsonField),
  '{{range index . "Mounts"}}{{if eq .Type "volume"}}{{json .Name}} {{end}}{{end}}'].join("\t");

const jsonLines = (input: string) => lines(input).map((line) => JSON.parse(line) as Record<string, string>);
const validId = (value: string) => /^[a-f0-9]{64}$/.test(value);
const cleanImage = (value: string) => /^[\w./:@-]{1,240}$/.test(value) ? value : "indisponível";

function quantity(input: string | undefined) {
  const match = input?.trim().match(/^([\d.]+)\s*(B|[kKMGT]B|[KMGT]iB|%)$/);
  if (!match) return null;
  const power = "KMGT".indexOf(match[2][0].toUpperCase()) + 1;
  const value = Number(match[1]) * (match[2].includes("i") ? 1024 : 1000) ** power;
  return Number.isFinite(value) ? value : null;
}

function portRows(bindings: Record<string, { HostIp: string; HostPort: string }[]> | null, exposed: Record<string, unknown> | null): Port[] {
  const keys = new Set([...Object.keys(exposed ?? {}), ...Object.keys(bindings ?? {})]);
  return [...keys].flatMap((key): Port[] => {
    const match = key.match(/^(\d+)\/(tcp|udp|sctp)$/);
    if (!match) return [];
    const target = Number(match[1]), protocol = match[2] as Port["protocol"];
    if (target < 1 || target > 65535) return [];
    const published = (bindings?.[key] ?? []).flatMap((binding): Port[] => {
      const address = ipAddress(binding.HostIp || "*");
      const port = Number(binding.HostPort);
      return address && Number.isInteger(port) && port > 0 && port <= 65535
        ? [{ address, port, target, protocol, scope: scope(address), process: null }] : [];
    });
    return published.length ? published : [{ address: "container", port: target, target: null, protocol, scope: "internal", process: null }];
  }).slice(0, 100);
}

let lastContainers: Container[] = [];
let versions: { at: number; engine: string | null; compose: string | null } | undefined;
export async function docker(): Promise<Data<"docker">> {
  const output = await command("docker", ["ps", "--all", "--quiet", "--no-trunc"]);
  const ids = lines(output).filter(validId).slice(0, 250);
  const inspection = ids.length ? await command("docker", ["inspect", "--type", "container", "--format", format, ...ids], 4500, 1024 * 1024) : "";
  const stats = ids.length ? await optional(command("docker", ["stats", "--no-stream", "--no-trunc", "--format", "{{json .}}", ...ids], 7500)) : "";
  if (!versions || Date.now() - versions.at >= 300000) {
    const engine = await optional(command("docker", ["version", "--format", "{{.Server.Version}}"]));
    const compose = await optional(command("docker", ["compose", "version", "--short"]));
    versions = { at: Date.now(), engine, compose };
  }
  const byId = new Map(jsonLines(stats ?? "").map((entry) => [entry.ID, entry]));
  const containers = lines(inspection).flatMap((line): Container[] => {
    const fields = line.split("\t");
    // The CLI can trim the final delimiter when the last container has no volumes.
    const raw = fields.slice(0, 24).map((entry) => JSON.parse(entry));
    const [id, rawName, image, imageId, project, service, oneOff, status, health, created, started, restart, restarts,
      exit, oom, privileged, capabilities, networkMode, pidMode, bindings, exposed, networks, limit, activeBindings] = raw;
    const name = cleanName(rawName?.slice(1));
    if (!name || !validId(id)) return [];
    const state: Container["state"] = ["running", "exited", "created", "restarting", "paused", "dead", "removing"].includes(status) ? status : "unknown";
    const healthState: Container["health"] = ["healthy", "unhealthy", "starting"].includes(health) ? health : "none";
    const isTask = String(oneOff).toLowerCase() === "true" || (restart === "no" && /(?:^|[-_])(init|migration|migrate|seed|setup)(?:$|[-_])/i.test(service ?? ""));
    const current = byId.get(id);
    const [memory, memoryLimit] = (current?.MemUsage ?? "").split("/").map(quantity);
    const [rx, tx] = (current?.NetIO ?? "").split("/").map(quantity);
    const [read, write] = (current?.BlockIO ?? "").split("/").map(quantity);
    return [{ id, name, image: cleanImage(image), imageId: cleanImage(imageId), project: cleanName(project) ?? "avulso",
      service: cleanName(service), state, health: healthState, kind: isTask ? "task" : restart !== "no" ? "service" : "unknown",
      created: iso(created), started: iso(started), restart: cleanName(restart), restarts, exit, oom,
      privileged, extraCapabilities: ((capabilities ?? []) as string[]).flatMap((item) => cleanName(item) ?? []).slice(0, 64),
      hostNetwork: networkMode === "host", hostPid: pidMode === "host", cpu: quantity(current?.CPUPerc),
      memory: memory ?? null, memoryLimit: memoryLimit ?? (limit || null), rx: rx ?? null, tx: tx ?? null,
      read: read ?? null, write: write ?? null, ports: portRows(state === "running" ? activeBindings ?? bindings : bindings, exposed),
      networks: Object.keys(networks ?? {}).flatMap((item) => cleanName(item) ?? []).slice(0, 80),
      volumes: (fields[24]?.match(/"[\w.+:@-]+"/g) ?? []).flatMap((item) => cleanName(item.slice(1, -1)) ?? []).slice(0, 80) }];
  });
  lastContainers = containers;
  return { engine: versions.engine, compose: versions.compose, containers, statsAvailable: stats !== null };
}

export async function dockerInventory(): Promise<Data<"dockerInventory">> {
  const params = ["--format", "{{json .}}"];
  const images = await optional(command("docker", ["image", "ls", "--no-trunc", ...params]));
  const volumes = await optional(command("docker", ["volume", "ls", ...params]));
  const networks = await optional(command("docker", ["network", "ls", ...params]));
  const usage = await optional(command("docker", ["system", "df", ...params], 6000));
  const imageRows = images === null ? null : jsonLines(images).slice(0, 500).map((image) => ({ id: cleanImage(image.ID),
    ref: cleanImage(`${image.Repository}:${image.Tag}`),
    created: iso(image.CreatedAt?.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2}).*$/, "$1T$2$3:$4")),
    used: lastContainers.some((container) => container.imageId === image.ID), rollback: /^rollback(?:[-_.]|$)/i.test(image.Tag) }));
  return { images: imageRows, volumes: volumes === null ? null : jsonLines(volumes).slice(0, 500).flatMap(({ Name }) => {
    const name = cleanName(Name);
    return name ? [{ name, attached: lastContainers.some((item) => item.volumes.includes(name)) }] : [];
  }), networks: networks === null ? null : jsonLines(networks).flatMap(({ Name }) => cleanName(Name) ?? []).slice(0, 250),
  usage: usage === null ? null : jsonLines(usage).slice(0, 10).map((row) => ({ type: safeText(row.Type), total: safeText(row.TotalCount),
    active: safeText(row.Active), size: safeText(row.Size), reclaimable: safeText(row.Reclaimable) })) };
}

let offset = 0;
const eventCache = new Map<string, Event[]>();
export async function containerEvents(): Promise<Data<"containerEvents">> {
  const since = new Date(Date.now() - 60 * 60000).toISOString();
  const names = new Set(lastContainers.map((item) => item.name));
  for (const name of eventCache.keys()) if (!names.has(name)) eventCache.delete(name);
  const batch = lastContainers.slice(offset, offset + 8);
  offset = offset + 8 < lastContainers.length ? offset + 8 : 0;
  for (const item of batch) {
    const output = await optional(command("docker", ["logs", "--since", since, "--tail", "20", "--timestamps", item.id], 1200, 65536, true));
    if (output === null) { eventCache.delete(item.name); continue; }
    eventCache.set(item.name, lines(output).flatMap((line): Event[] => {
      const split = line.indexOf(" ");
      const time = iso(line.slice(0, split));
      if (!time) return [];
      const message = line.slice(split + 1, split + 500);
      const level = /\b(?:error|fatal|panic|critical)\b/i.test(message) ? "error" : /\bwarn(?:ing)?\b/i.test(message) ? "warning" : "info";
      const kind = level === "error" ? "dockerError" : level === "warning" ? "dockerWarning" : "dockerEntry";
      return [{ time, source: "docker", container: item.name, level, kind }];
    }));
  }
  return { entries: [...eventCache.values()].flat().filter((entry) => entry.time >= since)
    .sort((a, b) => b.time.localeCompare(a.time)).slice(0, 1000), since, observed: [...eventCache.keys()] };
}
