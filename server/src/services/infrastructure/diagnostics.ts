import type { Container, Data, Folder, Snapshots } from "./contract.js";
import { sourceSeconds } from "./snapshot.js";

export const percent = (used: number, total: number) => total > 0 ? 100 * used / total : null;
export const categoryLabels = { performance: "Desempenho", availability: "Disponibilidade", security: "Segurança",
  storage: "Armazenamento", backups: "Backups", stability: "Estabilidade" };
const weights = { performance: 20, availability: 20, security: 25, storage: 10, backups: 15, stability: 10 };
type Category = keyof typeof weights;
type Severity = "attention" | "critical";

export type Result = { id: string; category: Category; title: string; evidence: string; value: number | string | null;
  limit: string | null; impact: string; recommendation: string; severity: Severity | "ok" | "unknown"; exit: boolean; timestamp: string };
export type Alert = Omit<Result, "severity"> & { severity: Severity; since: string; state: "active" | "resolved"; changedAt: string };
type Active = { start: number; level: Severity; end?: number; alert?: Alert; observed: number };

const limits = { cpu: [75, 90], ram: [75, 90], disk: [75, 90], swap: [50, 80], inodes: [75, 90] };
const setting = (name: string, fallback: number, min: number, max: number) => {
  const value = Number(process.env[`INFRA_${name}`]);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
};
export const fresh = (snapshots: Snapshots, folder: Folder, now: number) => {
  const entry = snapshots[folder];
  return !!entry?.data && !entry.error && now - Date.parse(entry.at) <= sourceSeconds(folder) * 3000;
};

export function failure(container: Container) {
  return container.oom || ["dead", "restarting"].includes(container.state) || (container.state === "exited" && container.exit !== 0);
}

export function projectSummary(containers: Container[]) {
  const groups = new Map<string, Container[]>();
  for (const item of containers) {
    const group = groups.get(item.project) ?? [];
    group.push(item);
    groups.set(item.project, group);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([name, members]) => {
    const running = members.filter((item) => item.state === "running");
    const services = members.filter((item) => item.kind !== "task");
    const failed = members.filter(failure).length;
    const unhealthy = members.filter((item) => item.health === "unhealthy").length;
    const count = (key: "cpu" | "memory") => running.length && running.every((item) => item[key] !== null)
      ? running.reduce((sum, item) => sum + item[key]!, 0) : null;
    const sorted = (key: "created" | "started", list: Container[]) => list.flatMap((item) => item[key] ?? []).sort()[0] ?? null;
    const state = failed || unhealthy ? "Degradado" : !services.length && !running.length ? "Tarefas concluídas"
      : !running.length ? "Parado" : services.some((item) => item.state !== "running" || item.health === "starting") ? "Parcial" : "Em execução";
    return { name, members, environment: /(?:prod|production)(?:$|[-_])/i.test(name) ? "Produção"
      : /(?:stag(?:e|ing)|homologa[cç][aã]o|test)(?:$|[-_])/i.test(name) ? "Homologação" : null,
    state, running: running.length, stopped: members.filter((item) => ["exited", "created"].includes(item.state) && !(item.kind === "task" && item.exit === 0 && item.state === "exited")).length,
    failed, unhealthy, cpu: count("cpu"), memory: count("memory"), created: sorted("created", members), started: sorted("started", running),
    networks: [...new Set(members.flatMap((item) => item.networks))], volumes: [...new Set(members.flatMap((item) => item.volumes))] };
  });
}

export function primaryDisk(storage: Data<"storage"> | null) {
  return storage?.mounts.find((item) => item.mount === "/") ?? null;
}

function facts(s: Snapshots, now: number) {
  const get = <K extends Folder>(folder: K) => fresh(s, folder, now) ? s[folder]?.data ?? null : null;
  return { host: get("host"), resources: get("resources"), storage: get("storage"), network: get("network"),
    docker: get("docker"), dockerInventory: get("dockerInventory"), services: get("services"),
    backups: get("backups"), security: get("security"), journal: get("journal") };
}

export function metrics(s: Snapshots, now: number): Record<string, number> {
  const { host, resources, storage, network, docker, journal } = facts(s, now);
  const primary = primaryDisk(storage);
  const memory = resources?.memory;
  const cpu = resources?.cpu[0];
  const net = network?.interfaces.filter((item) => item.name !== "lo");
  const netRate = (key: "rxRate" | "txRate") => net?.length && net.every((row) => row[key] !== null)
    ? net.reduce((sum, row) => sum + row[key]!, 0) : null;
  const values: Record<string, number | null | undefined> = { "host.cpu": cpu?.usage, "host.iowait": cpu?.wait, "host.steal": cpu?.steal,
    "host.load1": resources?.load[0], "host.load5": resources?.load[1], "host.load15": resources?.load[2],
    "host.ram": memory?.available != null ? percent(memory.total - memory.available, memory.total) : null,
    "host.swap": memory ? percent(memory.swapTotal - memory.swapFree, memory.swapTotal) : null,
    "host.disk": primary ? percent(primary.used, primary.used + primary.free) : null,
    "host.diskBytes": primary?.used, "host.inodes": primary ? percent(primary.inodes - primary.inodesFree, primary.inodes) : null,
    "host.rx": netRate("rxRate"), "host.tx": netRate("txRate"), "host.collector": Number(!!host),
    "security.sshFailures": journal?.sshFailures, "security.sshSuccesses": journal?.sshSuccesses };
  for (const project of projectSummary(docker?.containers ?? [])) {
    if (project.members.some((item) => item.kind !== "task")) values[`project.${project.name}.running`] = project.state === "Em execução" ? 100 : 0;
    for (const item of project.members) {
      values[`container.${item.id}.cpu`] = item.cpu;
      values[`container.${item.id}.ram`] = item.memory;
      values[`container.${item.id}.restarts`] = item.restarts;
    }
  }
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value != null && Number.isFinite(value))) as Record<string, number>;
}

export function diagnose(snapshots: Snapshots, values: Record<string, number>, now: number, diskDayAgo?: number) {
  const f = facts(snapshots, now);
  const results: Result[] = [];
  const timestamp = new Date(now).toISOString();
  function check(id: string, category: Category, title: string, evidence: string, value: Result["value"],
    impact: string, recommendation: string, severity: Result["severity"], limit: string | null = null, exit = severity === "ok") {
    results.push({ id, category, title, evidence, value, limit, impact, recommendation, severity, exit, timestamp });
  }
  function flag(id: string, category: Category, title: string, evidence: string, value: Result["value"], problem: boolean | null,
    impact: string, recommendation: string, level: Severity = "attention") {
    check(id, category, title, evidence, value, impact, recommendation, problem === null ? "unknown" : problem ? level : "ok");
  }
  function pressure(key: keyof typeof limits, category: Category, title: string, evidence: string, recommendation: string, value?: number) {
    const warning = setting(`${key.toUpperCase()}_WARNING`, limits[key][0], 1, 99);
    const critical = setting(`${key.toUpperCase()}_CRITICAL`, Math.max(limits[key][1], warning + 1), warning + 1, 100);
    const severity = value === undefined ? "unknown" : value >= critical ? "critical" : value >= warning ? "attention" : "ok";
    check(key, category, title, evidence, value ?? null, "A utilização sustentada pode reduzir a capacidade de atendimento.",
      recommendation, severity, `${warning}% / ${critical}%`, value !== undefined && value < warning - 5);
  }
  pressure("cpu", "performance", "Uso sustentado de CPU", "/proc/stat", "Revise os processos com maior CPU e o histórico de carga.", values["host.cpu"]);
  pressure("ram", "performance", "Pressão de memória", "MemAvailable em /proc/meminfo", "Revise os processos com maior RSS.", values["host.ram"]);
  pressure("swap", "performance", "Utilização de swap", "/proc/meminfo", "Correlacione o uso de swap com memória disponível e I/O.",
    f.resources?.memory.swapTotal === 0 ? 0 : values["host.swap"]);
  const maxMount = (value: (mount: Data<"storage">["mounts"][number]) => number | null) => {
    const data = f.storage?.mounts.flatMap((mount) => value(mount) ?? []) ?? [];
    return data.length ? Math.max(...data) : undefined;
  };
  pressure("disk", "storage", "Ocupação do sistema de arquivos", "Maior ocupação entre montagens locais", "Confira o crescimento por montagem.",
    maxMount((mount) => percent(mount.used, mount.used + mount.free)));
  pressure("inodes", "storage", "Utilização de inodes", "Maior ocupação de inodes", "Identifique diretórios com muitos arquivos.",
    maxMount((mount) => percent(mount.inodes - mount.inodesFree, mount.inodes)));
  const growth = diskDayAgo != null && values["host.disk"] != null ? Math.max(0, values["host.disk"] - diskDayAgo) : null;
  const growthLimit = setting("DISK_GROWTH_POINTS", 10, 1, 100);
  check("growth", "storage", "Crescimento do disco raiz", "Variação de ocupação da montagem / em cerca de 24 horas", growth,
    "O aumento reduz a margem para dados e backups.", "Compare o crescimento dos diretórios e do Docker.",
    growth === null ? "unknown" : growth >= growthLimit ? "attention" : "ok", `${growthLimit} pontos percentuais`);
  const stale = !f.host;
  flag("collector", "availability", "Comunicação com o coletor", "Última coleta de identificação do host", snapshots.host?.at ?? null,
    snapshots.host ? stale : null, "O painel perde a visibilidade do estado atual da VPS.", "Verifique o serviço de coleta e o acesso aos snapshots.", "critical");
  const ssh = f.security?.ssh;
  const sshUnit = f.services?.units.find((unit) => unit.name === "sshd.service" && unit.active) ?? f.services?.units.find((unit) => unit.name === "ssh.service" && unit.active);
  flag("sshd", "availability", "Disponibilidade do SSH", "Estado da unidade systemd", sshUnit?.active ?? null,
    sshUnit?.active ? sshUnit.active !== "active" : null, "A administração pode ficar inacessível.", "Confira a unidade SSH e os eventos recentes.", "critical");
  const dockerd = f.services?.units.find((unit) => unit.name === "docker.service" && unit.active)?.active;
  flag("dockerd", "availability", "Disponibilidade do Docker", "Estado da unidade systemd", dockerd ?? null,
    dockerd ? dockerd !== "active" : null, "Os serviços em containers podem ficar indisponíveis.", "Confira a unidade Docker e o journal.", "critical");
  flag("ssh-root", "security", "Login SSH como root", "PermitRootLogin global reportado por sshd -T", ssh?.rootLogin ?? null,
    ssh?.rootLogin ? ssh.rootLogin !== "no" : null, "Uma autenticação aceita pode conceder privilégios administrativos diretos.",
    "Revise a política de acesso administrativo e os blocos Match.", ssh?.rootLogin === "yes" ? "critical" : "attention");
  flag("ssh-password", "security", "Autenticação SSH por senha", "PasswordAuthentication global", ssh?.password ?? null,
    ssh?.password ? ssh.password === "yes" : null, "Senhas podem ser alvo de tentativas repetidas.", "Revise a política de autenticação e as exceções.");
  const fw = f.security?.firewall;
  flag("firewall", "security", "Estado do Firewalld", "Estado da unidade Firewalld", fw?.state ?? null,
    fw ? fw.state !== "running" : null, "O host pode depender de outros controles de filtragem.", "Confirme a política de filtragem efetiva e as regras do provedor.");
  const f2b = f.security?.fail2ban;
  flag("fail2ban", "security", "Disponibilidade do Fail2ban", "Cliente local e jails consultáveis", f2b ? f2b.jails?.length ?? "indisponível" : null,
    f2b ? !f2b.installed || f2b.jails === null || !f2b.jails.length : null, "Tentativas repetidas podem receber menos contenção local.", "Confirme a política de mitigação adotada para o host.");
  const selinux = f.security?.selinux;
  flag("selinux", "security", "Política do SELinux", "Modo reportado pelo host", selinux ?? null, selinux ? selinux !== "Enforcing" : null,
    "Violações de política podem deixar de ser bloqueadas.", "Verifique o modo e os eventos de política.");
  const sshLimit = setting("SSH_FAILURES_WARNING", 25, 1, 1000);
  const sshFailures = f.journal?.sshFailures ?? null;
  check("ssh-failures", "security", "Falhas de autenticação SSH", "Falhas classificadas no journal na última hora", sshFailures,
    "Volume elevado de tentativas de autenticação.", "Correlacione a origem e o horário com registros autorizados.",
    sshFailures === null ? "unknown" : sshFailures >= sshLimit ? "attention" : "ok", `${sshLimit} por hora`);
  const docker = f.docker?.containers;
  const names = (items: Container[] | undefined) => items?.slice(0, 8).map((item) => item.name).join(", ") || null;
  const database = docker?.filter((item) => item.state === "running" && item.ports.some((port) => port.scope === "external" &&
    port.target !== null && [5432, 3306, 6379, 27017, 1433, 9200].includes(port.target)));
  flag("database-bind", "security", "Porta de dados vinculada externamente", "Bindings de containers ativos", names(database), database ? !!database.length : null,
    "O serviço aceita conexões nessa interface, sujeito aos controles de rede.", "Conferir o bind e as regras de filtragem do Docker e do provedor.", "critical");
  const elevated = docker?.filter((item) => item.state === "running" && (item.privileged || item.hostPid || item.hostNetwork || item.extraCapabilities.includes("SYS_ADMIN")));
  flag("privileged", "security", "Containers com permissões elevadas", "Modo privilegiado, namespaces do host ou SYS_ADMIN", names(elevated),
    elevated ? !!elevated.length : null, "Aumenta a superfície de acesso ao host.", "Confira se os privilégios observados são necessários.");
  for (const [id, title, matches, severity] of [
    ["containers-failed", "Containers com falha", docker?.filter(failure), "critical"],
    ["containers-unhealthy", "Containers unhealthy", docker?.filter((item) => item.health === "unhealthy"), "critical"],
    ["containers-oom", "Containers encerrados por OOM", docker?.filter((item) => item.oom), "critical"],
  ] as const) flag(id, "stability", title, "Estado e health check do Docker", names(matches), matches ? !!matches.length : null,
    "Pode haver interrupção do serviço associado.", "Abra o projeto e confira o estado e os eventos recentes.", severity);
  const units = f.services?.units.filter((unit) => unit.active === "failed");
  flag("units-failed", "stability", "Serviços systemd com falha", "Unidades atualmente em failed", units?.slice(0, 8).map((unit) => unit.name).join(", ") || null,
    units ? !!units.length : null, "Pode comprometer serviços dependentes.", "Confira os eventos da unidade e a última execução.", "critical");
  const locations = f.backups?.locations.filter((location) => location.available);
  const scheduled = locations?.flatMap((location) => location.intervalHours === null ? [] : [{ ...location, intervalHours: location.intervalHours }]);
  const late = scheduled?.filter((location) => !f.backups!.files.some((file) => file.location === location.name &&
    now - Date.parse(file.modified) < location.intervalHours * 3600000)) ?? [];
  const latest = locations?.flatMap((location) => f.backups!.files.filter((file) => file.location === location.name)
    .sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 1)) ?? [];
  flag("backup-age", "backups", "Frequência dos backups", "Idade do arquivo mais recente por fonte", late.map((item) => item.name).join(", ") || null,
    scheduled?.length ? !!late.length : null, "O ponto de recuperação pode estar além do prazo configurado.", "Confira a execução do backup da fonte indicada.", "critical");
  for (const [field, title, impact] of [["externalAt", "Cópia externa dos backups", "Uma falha do host pode afetar a cópia disponível."],
    ["integrityAt", "Integridade dos backups", "O arquivo pode ter defeitos que prejudiquem a recuperação."],
    ["restoreAt", "Teste de restauração", "O tempo e o procedimento de recuperação permanecem sem verificação."]] as const) {
    const evidence = latest.filter((file) => file[field]);
    flag(field, "backups", title, "Evidência vinculada à versão atual do arquivo", latest.length ? `${evidence.length}/${latest.length}` : null,
      latest.length ? evidence.length !== latest.length : null, impact, "Registre a evidência do processo de backups para cada fonte.");
  }
  const unused = f.dockerInventory?.images?.filter((image) => !image.used && !image.rollback).length ?? null;
  const imageLimit = setting("UNUSED_IMAGES_WARNING", 15, 1, 500);
  check("docker-images", "storage", "Imagens sem associação", "Imagens sem containers associados e sem tag de rollback", unused,
    "O inventário pode ocupar espaço necessário para novas imagens.", "Revise quais imagens precisam permanecer disponíveis.",
    unused === null ? "unknown" : unused >= imageLimit ? "attention" : "ok", `${imageLimit} imagens`);
  return results;
}

export class AlertTracker {
  private readonly states = new Map<string, Active>();

  restore(alerts: Alert[]) {
    for (const alert of alerts) this.states.set(alert.id, { start: Date.parse(alert.since), level: alert.severity, alert, observed: Date.parse(alert.changedAt) });
  }

  update(results: Result[], now: number) {
    const raised: Alert[] = [];
    const resolved: Alert[] = [];
    const hold = setting("ALERT_PERSIST_SECONDS", 180, 30, 3600) * 1000;
    const changedAt = new Date(now).toISOString();
    for (const result of results) {
      const previous = this.states.get(result.id);
      if (result.severity === "unknown") {
        if (previous?.alert) { previous.end = undefined; previous.observed = now; }
        else this.states.delete(result.id);
        continue;
      }
      if (result.severity === "ok") {
        if (!previous?.alert) this.states.delete(result.id);
        else if (result.exit) {
          previous.end ??= now;
          if (now - previous.end >= hold) {
            resolved.push({ ...previous.alert, state: "resolved", changedAt });
            this.states.delete(result.id);
          }
        } else previous.end = undefined;
        continue;
      }
      const gap = previous && now - previous.observed > 90000;
      const level = result.severity;
      const state = previous && !gap && previous.level === level ? previous : { start: now, level, alert: previous?.alert, observed: now };
      state.observed = now;
      state.end = undefined;
      if (now - state.start >= hold && (!state.alert || state.alert.severity !== level)) {
        state.alert = { ...result, severity: level, since: state.alert?.since ?? new Date(state.start).toISOString(), state: "active", changedAt };
        raised.push(state.alert);
      }
      this.states.set(result.id, state);
    }
    return { active: [...this.states.values()].flatMap((item) => item.alert ?? []), changes: [...raised, ...resolved] };
  }
}

export function health(results: Result[], active: Alert[]) {
  const categories = (Object.keys(weights) as Category[]).map((key) => {
    const weight = setting(`WEIGHT_${key.toUpperCase()}`, weights[key], 1, 100);
    const checks = results.filter((result) => result.category === key);
    const known = checks.filter((result) => result.severity !== "unknown");
    const points = known.map((result) => {
      const severity = active.find((alert) => alert.id === result.id)?.severity ?? result.severity;
      return severity === "critical" ? 0 : severity === "attention" ? 50 : 100;
    });
    return { key, name: categoryLabels[key], weight, coverage: checks.length ? known.length / checks.length : 0,
      score: points.length ? points.reduce<number>((sum, value) => sum + value, 0) / points.length : null };
  });
  const covered = categories.reduce((sum, item) => sum + item.weight * item.coverage, 0);
  const coverage = 100 * covered / categories.reduce((sum, item) => sum + item.weight, 0);
  const score = coverage >= 50 ? Math.round(categories.reduce((sum, item) => sum + (item.score ?? 0) * item.weight * item.coverage, 0) / covered) : null;
  const rating = score === null ? "Indisponível" : score >= 90 ? "Excelente" : score >= 75 ? "Saudável" : score >= 60 ? "Atenção" : score >= 40 ? "Risco elevado" : "Crítico";
  return { score, rating, coverage: Math.round(coverage), partial: coverage < 100, categories };
}
