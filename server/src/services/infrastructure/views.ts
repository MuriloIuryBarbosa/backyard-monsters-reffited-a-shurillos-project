import type { Container, Folder, Snapshots } from "./contract.js";
import { categoryLabels, failure, percent, projectSummary, type Alert, type Result, type health } from "./diagnostics.js";

type Cell = string | number | null;
type Status = "ok" | "attention" | "critical" | "unknown";
export type View = { title: string; notes: string[]; cards: { label: string; value: Cell; status: Status; percent?: number }[];
  tables: { title: string; columns: string[]; rows: Cell[][]; rowIds?: (string | null)[] }[] };
type State = { snapshots: Snapshots; results: Result[]; alerts: Alert[]; health: ReturnType<typeof health> };

const labels: Record<string, string> = { active: "Ativo", inactive: "Inativo", failed: "Falha", unknown: "Indisponível", running: "Em execução",
  exited: "Encerrado", created: "Criado", dead: "Falha", restarting: "Reiniciando", paused: "Pausado", removing: "Removendo",
  healthy: "Saudável", unhealthy: "Unhealthy", starting: "Iniciando", none: "Sem health check",
  yes: "Sim", no: "Não", task: "Tarefa", service: "Contínuo", enabled: "Habilitado", disabled: "Desabilitado",
  loopback: "Loopback", internal: "Rede interna", external: "Interface externa", info: "Informação", error: "Erro", warning: "Aviso",
  resolved: "Resolvido", attention: "Atenção", critical: "Crítico", ok: "Normal" };
const status = (value: string | null | undefined) => value ? labels[value] ?? value : null;
const stateMark = (value: string | null | undefined, okay: string) => !value ? "unknown" : value === okay ? "ok" : "attention";
const das = (value: number | null | undefined, suffix = "") => value == null ? null : `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)}${suffix}`;
const pct = (value: number | null | undefined) => das(value, "%");
const bytes = (value?: number | null) => {
  if (value == null || !Number.isFinite(value)) return null;
  const unit = value >= 1024 ** 4 ? 4 : value >= 1024 ** 3 ? 3 : value >= 1024 ** 2 ? 2 : value >= 1024 ? 1 : 0;
  return das(value / 1024 ** unit, ` ${["B", "KiB", "MiB", "GiB", "TiB"][unit]}`);
};
const rate = (value: number | null | undefined) => value == null ? null : `${bytes(value)}/s`;
const age = (seconds: number | null | undefined) => seconds == null ? null : `${Math.floor(seconds / 86400)}d ${Math.floor(seconds / 3600) % 24}h ${Math.floor(seconds / 60) % 60}min`;
const since = (date: string | null | undefined) => date ? age(Math.max(0, (Date.now() - Date.parse(date)) / 1000)) : null;
const cells = (title: string, fields: [string, Cell][]): View["tables"][number] => ({ title, columns: ["Indicador", "Valor"], rows: fields });
const table = (title: string, columns: string[], rows?: Cell[][] | null): View["tables"][number] => ({ title, columns, rows: rows ?? [] });
const view = (title: string, tables: View["tables"] = [], notes: string[] = [], cards: View["cards"] = []): View => ({ title, tables, notes, cards });
const card = (label: string, value: Cell | undefined, status: Status = "ok", percent?: number | null): View["cards"][number] =>
  ({ label, value: value ?? null, status: value == null ? "unknown" : status, percent: percent ?? undefined });
const useMark = (value?: number | null) => value == null ? "unknown" : value >= 90 ? "critical" : value >= 75 ? "attention" : "ok";

export const pages = {
  overview: ["host", "resources", "storage", "network", "docker", "services", "security", "backups"], system: ["host"],
  resources: ["host", "resources"], cpu: ["host", "resources"], memory: ["resources"], storage: ["storage", "dockerInventory"],
  network: ["network", "docker"], docker: ["docker", "dockerInventory", "services"], "docker/projects": ["docker"],
  "docker/containers": ["docker"], services: ["services"], security: ["services", "security", "journal"], backups: ["backups"],
  diagnostics: ["resources", "docker", "security", "storage", "services", "backups"], health: ["host", "resources", "security", "backups", "storage", "services"],
  inventory: ["host", "dockerInventory", "packages", "storage"],
} as const satisfies Record<string, readonly Folder[]>;
export type Page = keyof typeof pages;

const projectTable = (items: Container[]) => table("Projetos Compose e containers avulsos", ["Projeto", "Ambiente", "Estado", "Ativos", "Parados",
  "Falhas", "Unhealthy", "CPU", "RAM", "Redes", "Volumes", "Criação", "Tempo em execução"], projectSummary(items).map((p) =>
  [p.name, p.environment, p.state, p.running, p.stopped, p.failed, p.unhealthy, pct(p.cpu), bytes(p.memory), p.networks.join(", "),
    p.volumes.join(", "), p.created, since(p.started)]));

function containersTable(items: Container[]) {
  const result = table("Containers", ["Nome", "Projeto", "Imagem", "Estado", "Health check", "Tipo", "CPU", "RAM", "Reinicializações"], items.map((c) =>
    [c.name, c.project, c.image, containerStatus(c), status(c.health), status(c.kind), pct(c.cpu), bytes(c.memory), c.restarts]));
  result.rowIds = items.map((item) => item.id);
  return result;
}

const containerStatus = (c: Container) => c.state === "exited" && c.exit === 0 && c.kind === "task" ? "Tarefa concluída" : status(c.state);
const publishedPorts = (containers: Container[]) => table("Portas do Docker", ["Container", "Estado", "Protocolo", "Bind", "Porta", "Interna", "Vínculo"],
  containers.flatMap((item) => item.ports.map((p) => [item.name, containerStatus(item), p.protocol, p.address, p.port, p.target, status(p.scope)])));

export function containerView(item: Container) {
  const lastSegment = item.image.split("/").at(-1) ?? "";
  const tag = lastSegment.includes("@") ? lastSegment.split("@")[1] : lastSegment.includes(":") ? lastSegment.split(":")[1] : null;
  return view(item.name, [cells("Detalhes do container", [["ID", item.id], ["Imagem", item.image], ["Tag ou digest", tag], ["Projeto", item.project],
    ["Serviço", item.service], ["Tipo", status(item.kind)], ["Estado", containerStatus(item)], ["Health check", status(item.health)],
    ["Criado em", item.created], ["Iniciado em", item.started], ["Tempo em execução", item.state === "running" ? since(item.started) : null],
    ["CPU", pct(item.cpu)], ["RAM", bytes(item.memory)], ["Limite de RAM", bytes(item.memoryLimit)], ["Rede recebida", bytes(item.rx)],
    ["Rede transmitida", bytes(item.tx)], ["Leitura", bytes(item.read)], ["Escrita", bytes(item.write)], ["Política de reinicialização", item.restart],
    ["Reinícios", item.restarts], ["Código de saída", item.exit], ["OOMKilled", item.oom ? "Sim" : "Não"],
    ["Privilegiado", item.privileged ? "Sim" : "Não"], ["Capacidades adicionais", item.extraCapabilities.join(", ") || null],
    ["Redes", item.networks.join(", ") || null], ["Volumes", item.volumes.join(", ") || null]]), publishedPorts([item])],
  ["Os vínculos de porta mostram a configuração local. A acessibilidade pela internet é indeterminada."]);
}

const healthTable = (healthValue: State["health"]) => table("Composição do índice", ["Categoria", "Peso", "Cobertura", "Pontuação"],
  healthValue.categories.map((item) => [item.name, item.weight, pct(item.coverage * 100), das(item.score)]));
const diagnosticTable = (results: Result[]) => table("Diagnósticos", ["Categoria", "Regra", "Estado", "Evidência", "Valor", "Limite", "Impacto", "Recomendação", "Análise"],
  results.map((r) => [categoryLabels[r.category], r.title, status(r.severity), r.evidence, typeof r.value === "number" ? das(r.value) : r.value,
    r.limit, r.impact, r.recommendation, r.timestamp]));
export const alertTable = (alerts: Alert[]) => table("Alertas", ["Título", "Severidade", "Evidência", "Valor", "Risco e impacto", "Recomendação", "Detecção", "Estado", "Atualização"],
  alerts.map((a) => [a.title, status(a.severity), a.evidence, typeof a.value === "number" ? das(a.value) : a.value,
    a.impact, a.recommendation, a.since, status(a.state), a.changedAt]));

export function pageView(page: Page, state: State): View {
  const { snapshots: s, results, health, alerts } = state;
  const host = s.host?.data;
  const res = s.resources?.data;
  const mem = res?.memory;
  const store = s.storage?.data;
  const network = s.network?.data;
  const docker = s.docker?.data;
  const inventory = s.dockerInventory?.data;
  const services = s.services?.data;
  const secure = s.security?.data;
  const backups = s.backups?.data;
  const ssh = secure?.ssh;
  const firewall = secure?.firewall;
  const sshUnit = services?.units.find((unit) => unit.name === "sshd.service" && unit.active) ?? services?.units.find((unit) => unit.name === "ssh.service" && unit.active);
  const dockerUnit = services?.units.find((unit) => unit.name === "docker.service");
  const containers = docker?.containers ?? [];
  const failed = services?.units.filter((unit) => unit.active === "failed");
  const ram = mem?.available != null ? percent(mem.total - mem.available, mem.total) : null;
  const swap = mem ? percent(mem.swapTotal - mem.swapFree, mem.swapTotal) : null;
  const disk = store?.mounts.find((mount) => mount.mount === "/");
  const diskPct = disk ? percent(disk.used, disk.used + disk.free) : null;
  const cpu = res?.cpu[0]?.usage;
  const net = network?.interfaces.filter((row) => row.name !== "lo");
  const sum = (key: "rxRate" | "txRate") => net?.length && net.every((item) => item[key] !== null) ? net.reduce((total, item) => total + item[key]!, 0) : null;
  const backup = backups?.files.toSorted((a, b) => b.modified.localeCompare(a.modified))[0];
  const system = cells("Identificação do host", [["Hostname", host?.hostname ?? null], ["Sistema operacional", host?.os ?? null], ["Kernel", host?.kernel ?? null],
    ["Arquitetura", host?.arch ?? null], ["Virtualização", host?.virtualization ?? null], ["Processador", host?.cpuModel ?? null], ["vCPUs", host?.cpus ?? null], ["Uptime", age(host?.uptime)]]);
  const resourceCards = [card("CPU", pct(cpu), useMark(cpu), cpu), card("RAM efetiva", pct(ram), useMark(ram), ram),
    card("Memória disponível", bytes(mem?.available)), card("Swap", mem?.swapTotal === 0 ? "Ausente" : pct(swap),
      swap != null && swap >= 80 ? "critical" : swap != null && swap >= 50 ? "attention" : "ok", swap),
    card("Ocupação de /", pct(diskPct), useMark(diskPct), diskPct), card("Livre em /", bytes(disk?.free)),
    card("Recepção de rede", rate(sum("rxRate"))), card("Transmissão de rede", rate(sum("txRate")))];
  const failedTable = table("Serviços com falha atual", ["Serviço", "Estado", "Subestado"], failed?.map((unit) => [unit.name, status(unit.active), status(unit.sub)]));
  const indexCard = card("Índice de saúde", health.score != null ? `${health.score}/100 · ${health.rating}` : null,
    health.score == null ? "unknown" : health.score >= 75 ? "ok" : health.score >= 60 ? "attention" : "critical", health.score);
  const indexNote = `Cobertura do índice: ${health.coverage}%${health.partial ? " · avaliação parcial" : ""}.`;
  const dbUsage = table("Espaço do Docker", ["Tipo", "Total", "Ativos", "Tamanho", "Potencialmente recuperável"],
    inventory?.usage?.map((row) => [row.type, row.total, row.active, row.size, row.reclaimable]));
  const mountsTable = table("Sistemas de arquivos locais", ["Dispositivo", "Sistema de arquivos", "Montagem", "Total", "Usado", "Disponível", "Ocupação", "Inodes usados"],
    store?.mounts.map((row) => [row.device, row.type, row.mount, bytes(row.total), bytes(row.used), bytes(row.free),
      pct(percent(row.used, row.used + row.free)), pct(percent(row.inodes - row.inodesFree, row.inodes))]));
  function details() {
    return [table("Uso por CPU", ["CPU", "Uso", "I/O wait", "Steal"], res?.cpu.map((row) => [row.name, pct(row.usage), pct(row.wait), pct(row.steal)])),
      cells("Médias de carga", [["1 minuto", das(res?.load[0])], ["5 minutos", das(res?.load[1])], ["15 minutos", das(res?.load[2])]]),
      table("Processos por CPU ou RAM", ["PID", "Processo", "CPU (média do processo)", "RSS"],
        res?.processes?.map((row) => [row.pid, row.name, pct(row.cpu), bytes(row.ram)]))];
  }
  const memory = cells("RAM e swap", [["Total", bytes(mem?.total)], ["Utilizada efetiva", mem?.available != null ? bytes(mem.total - mem.available) : null],
    ["Livre", bytes(mem?.free)], ["Disponível", bytes(mem?.available)], ["Cache", bytes(mem?.cache)], ["Buffers", bytes(mem?.buffers)],
    ["Uso efetivo", pct(ram)], ["Swap total", bytes(mem?.swapTotal)], ["Swap livre", bytes(mem?.swapFree)], ["Uso de swap", pct(swap)]]);
  switch (page) {
    case "overview": {
      const counts = projectSummary(containers);
      return view(host?.hostname ? `Infraestrutura · ${host.hostname}` : "Infraestrutura", [projectTable(containers), alertTable(alerts),
        diagnosticTable(results.filter((item) => item.severity === "critical" || item.severity === "attention").slice(0, 8)), failedTable],
      [indexNote, "A disponibilidade observada acompanha a coleta no host e os serviços monitorados."],
      [indexCard, card("Uptime", age(host?.uptime)), ...resourceCards, card("Containers ativos", docker ? counts.reduce((n, p) => n + p.running, 0) : null),
        card("Containers parados", docker ? counts.reduce((n, p) => n + p.stopped, 0) : null), card("Containers com falha", docker ? containers.filter(failure).length : null),
        card("Containers unhealthy", docker ? containers.filter((item) => item.health === "unhealthy").length : null), card("Serviços com falha", failed?.length),
        card("Alertas ativos", results.length ? alerts.length : null), card("Firewalld", firewall?.state === "running" ? "Ativo" : firewall ? "Inativo" : null, stateMark(firewall?.state, "running")),
        card("SSH", status(sshUnit?.active), stateMark(sshUnit?.active, "active")), card("SELinux", secure?.selinux, stateMark(secure?.selinux, "Enforcing")),
        card("Backup mais recente", backup?.modified)]);
    }
    case "system": return view("Sistema", [system]);
    case "resources": return view("Recursos", [system, ...details(), memory], [], resourceCards);
    case "cpu": return view("CPU", [system, ...details()], [], resourceCards.slice(0, 1));
    case "memory": return view("Memória RAM", [memory, table("Processos por memória", ["PID", "Processo", "RSS"],
      res?.processes?.toSorted((a, b) => b.ram - a.ram).map((row) => [row.pid, row.name, bytes(row.ram)]))]);
    case "storage": return view("Armazenamento", [mountsTable, table("Dispositivos e partições", ["Nome", "Tipo", "Tamanho"],
      store?.devices?.map((row) => [row.name, row.type, bytes(row.size)])), table("Diretórios monitorados", ["Diretório", "Tamanho"],
      store?.directories?.map((row) => [row.directory, bytes(row.bytes)])), dbUsage]);
    case "network": return view("Rede e portas", [table("Interfaces", ["Interface", "Estado", "Endereços", "Recebido", "Transmitido", "Recepção/s", "Transmissão/s"],
      network?.interfaces.map((row) => [row.name, row.state, row.addresses.join(", ") || null, bytes(row.rx), bytes(row.tx), rate(row.rxRate), rate(row.txRate)])),
    table("Rotas observadas", ["Família", "Destino", "Gateway", "Interface"], network?.routes?.map((row) => [row.family, row.destination, row.gateway, row.interface])),
  table("Portas locais em escuta", ["Protocolo", "Endereço", "Porta", "Vínculo", "Processo"], network?.listeners?.map((row) =>
      [row.protocol, row.address, row.port, status(row.scope), row.process])), publishedPorts(containers)],
    ["Os bindings locais mostram a interface de escuta. A acessibilidade pela internet depende do firewall, do provedor e das rotas."],
    [card("Conexões TCP estabelecidas", network?.connections)]);
    case "docker": return view("Docker", [projectTable(containers), containersTable(containers), dbUsage], [],
      [card("Docker Engine", docker?.engine), card("Docker Compose", docker?.compose), card("Serviço Docker", status(dockerUnit?.active), stateMark(dockerUnit?.active, "active")),
        card("Containers", docker?.containers.length), card("Imagens listadas", inventory?.images?.length),
        card("Volumes listados", inventory?.volumes?.length), card("Redes listadas", inventory?.networks?.length)]);
    case "docker/projects": return view("Projetos", [projectTable(containers)]);
    case "docker/containers": return view("Containers", [containersTable(containers)]);
    case "services": return view("Serviços do sistema", [failedTable, table("Unidades systemd", ["Serviço", "Carregamento", "Estado atual", "Subestado", "Inicialização"],
      services?.units.map((unit) => [unit.name, unit.load, status(unit.active), status(unit.sub), status(unit.enabled)])),
    table("Timers", ["Unidade", "Ativa", "Última execução", "Próxima execução"], services?.timers?.map((timer) => [timer.unit, timer.activates, timer.last, timer.next]))]);
    case "security": return view("Segurança", [cells("SSH", [["Serviço", status(sshUnit?.active)], ["Portas", ssh?.ports.join(", ") || null],
      ["Login de root", ssh?.rootLogin ?? null], ["Senha", status(ssh?.password)], ["Chave pública", status(ssh?.publicKey)], ["Máximo de tentativas", ssh?.maxTries ?? null],
      ["LoginGraceTime (segundos)", ssh?.grace ?? null], ["Usuários remotos com sessão registrada", ssh?.users?.join(", ") || null],
      ["Falhas observadas na última hora", s.journal?.data?.sshFailures ?? null], ["Sucessos observados na última hora", s.journal?.data?.sshSuccesses ?? null]]),
    table("Firewalld", ["Zona", "Ativa", "Interfaces", "Serviços", "Portas", "Alvo", "Regras rich"], firewall?.zones?.map((row) =>
      [row.name, row.active ? "Sim" : "Não", row.interfaces.join(", "), row.services.join(", "), row.ports.join(", "), row.target, row.richRules])),
    table("Cadeias de filtragem Docker observadas", ["Tabela e cadeia"], firewall?.dockerChains?.map((chain) => [chain])),
    table("Jails do Fail2ban", ["Jail", "Falhas totais", "Banidos agora", "Endereços"], secure?.fail2ban?.jails?.map((row) =>
      [row.name, row.failures, row.banned, row.addresses.join(", ")])), diagnosticTable(results.filter((item) => item.category === "security"))],
    ["O SSH mostra a configuração global efetiva. Blocos Match podem aplicar condições diferentes por conexão.",
      "As falhas SSH indicam tentativas de autenticação malsucedidas."], [card("SELinux", secure?.selinux, stateMark(secure?.selinux, "Enforcing")),
      card("Firewalld", firewall?.state === "running" ? "Ativo" : firewall ? "Inativo" : null, stateMark(firewall?.state, "running")),
      card("Fail2ban", secure?.fail2ban ? secure.fail2ban.installed ? secure.fail2ban.jails ? "Consultável" : "Instalado · status indisponível" : "Ausente" : null)]);
    case "backups": return view("Backups", [table("Fontes configuradas", ["Local", "Projeto", "Intervalo esperado (h)", "Acesso"], backups?.locations.map((row) =>
      [row.name, row.project, row.intervalHours, row.available ? "Disponível" : "Indisponível"])),
    table("Backups localizados", ["Local", "Projeto", "Arquivo", "Tipo", "Tamanho", "Data", "Integridade", "Cópia externa", "Restauração testada"], backups?.files.map((row) =>
      [row.location, row.project, row.file, row.type, bytes(row.bytes), row.modified, row.integrityAt, row.externalAt, row.restoreAt]))],
    ["Cada evidência é associada ao tamanho e à data do arquivo observado."]);
    case "diagnostics": return view("Diagnóstico", [diagnosticTable(results), healthTable(health)], [indexNote], [indexCard]);
    case "health": return view("Índice de saúde", [healthTable(health)], [indexNote], [indexCard]);
    case "inventory": return view("Inventário", [system, mountsTable, dbUsage,
      table("Imagens Docker", ["Imagem", "ID", "Criada", "Associada a container", "Tag de rollback"], inventory?.images?.map((image) =>
        [image.ref, image.id, image.created, image.used ? "Sim" : "Não", image.rollback ? "Sim" : "Não"])),
      table("Volumes Docker", ["Volume", "Associação atual"], inventory?.volumes?.map((volume) => [volume.name, volume.attached ? "Sim" : "Sem associação"])),
      table("Redes Docker", ["Rede"], inventory?.networks?.map((name) => [name])),
      table("Pacotes RPM", ["Pacote", "Versão", "Arquitetura"], s.packages?.data?.packages.map((row) => [row.name, row.version, row.arch]))],
    ["A tag de rollback segue o prefixo rollback. Volumes sem associação podem armazenar dados necessários.",
      ...(s.packages?.data?.truncated ? ["O inventário de pacotes atingiu o limite de coleta."] : [])]);
  }
}
