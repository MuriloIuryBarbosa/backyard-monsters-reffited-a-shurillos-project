import { access } from "node:fs/promises";
import type { Data, Event } from "./contract.js";
import { cleanName, command, integer, ipAddress, lines, optional, safeText, words } from "./probe.js";

async function ssh(): Promise<Data<"security">["ssh"]> {
  const config = await optional(command("sshd", ["-T"]));
  if (config === null) return null;
  const values = new Map(lines(config).map((line) => {
    const split = line.indexOf(" ");
    return [line.slice(0, split), line.slice(split + 1)];
  }));
  const allowed = (key: string, valuesAllowed: string[]) => {
    const value = values.get(key);
    return value && valuesAllowed.includes(value) ? value : null;
  };
  const who = await optional(command("who", []));
  return { ports: lines(config).flatMap((line) => {
    const port = line.match(/^port (\d+)$/)?.[1];
    return port ? [Number(port)] : [];
  }).slice(0, 16), rootLogin: allowed("permitrootlogin", ["yes", "no", "prohibit-password", "without-password", "forced-commands-only"]),
  password: allowed("passwordauthentication", ["yes", "no"]), publicKey: allowed("pubkeyauthentication", ["yes", "no"]),
  maxTries: integer(values.get("maxauthtries")), grace: integer(values.get("logingracetime")),
  users: who === null ? null : [...new Set(lines(who).filter((line) => /\(.*\)$/.test(line)).flatMap((line) => cleanName(words(line)[0]) ?? []))].slice(0, 64) };
}

async function firewall(): Promise<Data<"security">["firewall"]> {
  const status = await optional(command("systemctl", ["show", "firewalld.service", "--property=ActiveState", "--value"]));
  if (!status) return null;
  const running = status === "active";
  const [output, nft] = await Promise.all([running ? optional(command("firewall", ["--list-all-zones"])) : null,
    optional(command("nft", ["-j", "list", "chains"]))]);
  const zones = output === null ? null : output.split(/\n\n+/).flatMap((block) => {
    const [title, ...entries] = lines(block);
    const name = cleanName(words(title ?? "")[0]);
    if (!name) return [];
    const field = (key: string) => entries.find((line) => line.trimStart().startsWith(key + ":"))?.trim().slice(key.length + 1).trim() ?? "";
    const names = (value: string) => words(value).flatMap((item) => cleanName(item) ?? []);
    const richAt = entries.findIndex((line) => line.trim() === "rich rules:");
    return [{ name, active: title.includes("(active)"), interfaces: names(field("interfaces")).slice(0, 64),
      services: names(field("services")).slice(0, 128), ports: words(field("ports")).filter((port) => /^[\d-]+\/(tcp|udp|sctp|dccp)$/.test(port)).slice(0, 128),
      target: cleanName(field("target")), richRules: richAt < 0 ? 0 : entries.slice(richAt + 1).filter((line) => line.trimStart().startsWith("rule ")).length }];
  }).slice(0, 250);
  let dockerChains: string[] | null = null;
  if (nft !== null) {
    const output = JSON.parse(nft).nftables as { chain?: { name?: string; table?: string } }[];
    dockerChains = [...new Set(output.flatMap(({ chain }) => {
      const name = cleanName(chain?.name), table = cleanName(chain?.table);
      return name && table && /docker/i.test(`${table}/${name}`) ? [`${table}:${name}`] : [];
    }).filter((value) => cleanName(value)))].slice(0, 250);
  }
  return { state: running ? "running" : "not running", zones, dockerChains };
}

async function fail2ban(): Promise<Data<"security">["fail2ban"]> {
  try { await access("/usr/bin/fail2ban-client"); }
  catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? { installed: false, jails: null } : null;
  }
  const output = await optional(command("fail2ban", ["status"]));
  if (output === null) return { installed: true, jails: null };
  const names = (output.match(/Jail list:\s*(.*)$/m)?.[1] ?? "").split(",").flatMap((item) => cleanName(item.trim()) ?? [])
    .filter((item) => !item.startsWith("-")).slice(0, 12);
  const jails = [];
  for (const name of names) {
    const info = await optional(command("fail2ban", ["status", name], 1200));
    jails.push({ name, failures: integer(info?.match(/Total failed:\s*(\d+)/)?.[1]), banned: integer(info?.match(/Currently banned:\s*(\d+)/)?.[1]),
      addresses: words(info?.match(/Banned IP list:\s*(.*)$/m)?.[1] ?? "").flatMap((item) => ipAddress(item) ?? []).slice(0, 128) });
  }
  return { installed: true, jails };
}

export async function security(): Promise<Data<"security">> {
  const [sshData, firewallData, fail2banData, mode] = await Promise.all([ssh(), firewall(), fail2ban(), optional(command("getenforce", []))]);
  return { ssh: sshData, firewall: firewallData, fail2ban: fail2banData,
    selinux: mode === "Enforcing" || mode === "Permissive" || mode === "Disabled" ? mode : null };
}

export function projectJournal(input: string): Event[] {
  return lines(input).flatMap((line): Event[] => {
    const record = JSON.parse(line) as Record<string, unknown>;
    const trustedUnit = cleanName(record._SYSTEMD_UNIT);
    const comm = cleanName(record._COMM);
    const unit = cleanName(record.UNIT) && trustedUnit === "init.scope" ? cleanName(record.UNIT)!
      : trustedUnit ?? (comm && /^(?:sshd(?:-session|-auth)?|systemd|fail2ban-server|dockerd|kernel)$/.test(comm) ? comm : "journal");
    const micros = String(record.__REALTIME_TIMESTAMP);
    if (!/^\d{13,17}$/.test(micros)) return [];
    const time = new Date(Number(micros) / 1000).toISOString();
    const message = typeof record.MESSAGE === "string" ? record.MESSAGE.slice(0, 1000) : "";
    const priority = Number(record.PRIORITY ?? 6);
    let level: Event["level"] = priority <= 3 ? "error" : priority <= 4 ? "warning" : "info";
    let kind: Event["kind"] = "journal";
    if (/^ssh(d)?(?:[.@-]|$)/.test(trustedUnit ?? "") || /^sshd(?:-session|-auth)?$/.test(comm ?? "")) {
      if (/^(?:failed (?:password|publickey|keyboard-interactive)|authentication failure)/i.test(message)) { kind = "sshFailure"; level = "warning"; }
      if (/^accepted (?:password|publickey|keyboard-interactive)/i.test(message)) kind = "sshSuccess";
    }
    if (/^fail2ban(?:[.@-]|$)/.test(trustedUnit ?? "")) {
      if (/\bBan\b/.test(message)) kind = "ban";
      if (/\bUnban\b/.test(message)) kind = "unban";
    }
    if (/^\s*(?:audit.*)?avc:\s+denied\b/i.test(message) || /\bavc:\s+denied\b/i.test(message)) { kind = "selinux"; level = "warning"; }
    if (record.MESSAGE_ID === "b07a249cd024414a82dd00cd181378ff") kind = "boot";
    if (record.MESSAGE_ID === "be02cf6855d2428ba40df7e9d022f03d") { kind = "serviceFailure"; level = "error"; }
    if (/^Scheduled restart job\b/.test(message)) kind = "restart";
    return [{ time, source: unit, container: null, level, kind }];
  });
}

export async function journal(): Promise<Data<"journal">> {
  const since = new Date(Date.now() - 24 * 3600000).toISOString();
  const args = ["--no-pager", "-o", "json", "--output-fields=__REALTIME_TIMESTAMP,PRIORITY,MESSAGE,MESSAGE_ID,UNIT,_SYSTEMD_UNIT,_COMM"];
  const [all, ssh, selinux] = await Promise.all([command("journalctl", [...args, "--since=-24h", "-n", "300"], 3500),
    optional(command("journalctl", [...args, "--since=-1h", "-n", "1000", "-u", "sshd.service", "-u", "ssh.service"], 3500, 900000)),
    optional(command("ausearch", ["-m", "AVC,USER_AVC", "-ts", "recent", "--raw"], 1800, 250000))]);
  const sshEvents = ssh === null ? null : projectJournal(ssh);
  const auditEvents = (selinux?.match(/type=(?:USER_)?AVC msg=audit\(\d{10}(?:\.\d+)?:\d+\):[^\n]*\bdenied\b/g) ?? []).map((line): Event => ({
    time: new Date(Number(line.match(/audit\((\d{10})/)?.[1]) * 1000).toISOString(), source: "audit", container: null, level: "warning", kind: "selinux" }));
  const entries = [...new Map([...projectJournal(all), ...(sshEvents ?? []), ...auditEvents].map((entry) => [JSON.stringify(entry), entry])).values()]
    .sort((a, b) => b.time.localeCompare(a.time)).slice(0, 2000);
  return { entries, since: safeText(since), sshFailures: sshEvents?.filter((entry) => entry.kind === "sshFailure").length ?? null,
    sshSuccesses: sshEvents?.filter((entry) => entry.kind === "sshSuccess").length ?? null };
}
