import type { PostgresEM } from "../../types/PostgresEM.js";
import { eventKinds, type Event } from "./contract.js";
import type { Alert } from "./diagnostics.js";

export type HistoryQuery = { from: string; to: string; series: string[] };
export type LogQuery = { from: string; to: string; source?: string; container?: string; level?: string; search?: string; page: number; pageSize: number };

export class InfrastructureStore {
  constructor(private readonly connection: Pick<ReturnType<PostgresEM["getConnection"]>, "execute">) {}

  async saveMetrics(time: string, values: Record<string, number>) {
    await this.connection.execute(`
      WITH inserted AS (
        INSERT INTO bym.infra_sample (observed_at, series, value)
        SELECT ?::timestamptz, key, value::double precision FROM jsonb_each_text(?::jsonb)
        ON CONFLICT DO NOTHING RETURNING observed_at, series, value
      )
      INSERT INTO bym.infra_hourly AS hourly (observed_at, series, minimum, maximum, total, samples)
      SELECT date_bin('1 hour', observed_at, '2000-01-01T00:00:00Z'::timestamptz), series, value, value, value, 1 FROM inserted
      ON CONFLICT (observed_at, series) DO UPDATE SET
        minimum=LEAST(hourly.minimum, EXCLUDED.minimum), maximum=GREATEST(hourly.maximum, EXCLUDED.maximum),
        total=hourly.total+EXCLUDED.total, samples=hourly.samples+1`, [time, JSON.stringify(values)]);
  }

  async history({ from, to, series }: HistoryQuery) {
    const hours = (Date.parse(to) - Date.parse(from)) / 3600000;
    const rollup = hours > 36 || Date.parse(from) < Date.now() - 47 * 3600000;
    const seconds = rollup ? 3600 : hours <= 1 ? 15 : hours <= 6 ? 120 : 600;
    const bucket = "date_bin(make_interval(secs => ?), observed_at, '2000-01-01T00:00:00Z'::timestamptz)";
    const placeholders = series.map(() => "?").join(", ");
    const points = await this.connection.execute<{ time: Date; series: string; average: number; min: number; max: number; samples: number }[]>(`
      SELECT ${bucket} AS time, series,
        ${rollup ? "sum(total)/sum(samples) AS average, min(minimum) AS min, max(maximum) AS max, sum(samples)::int AS samples"
        : "avg(value) AS average, min(value) AS min, max(value) AS max, count(*)::int AS samples"}
      FROM bym.${rollup ? "infra_hourly" : "infra_sample"}
      WHERE observed_at >= ${rollup ? "date_bin('1 hour', ?::timestamptz, '2000-01-01T00:00:00Z'::timestamptz)" : "?::timestamptz"}
        AND observed_at <= ?::timestamptz AND series IN (${placeholders})
      GROUP BY 1, 2 ORDER BY 1, 2 LIMIT 6200`, [seconds, from, to, ...series]);
    return { seconds, points };
  }

  async diskYesterday(now: number) {
    const rows = await this.connection.execute<{ value: number }[]>(`SELECT total/samples AS value FROM bym.infra_hourly
      WHERE series='host.disk' AND observed_at>=?::timestamptz AND observed_at<=?::timestamptz ORDER BY observed_at DESC LIMIT 1`,
    [new Date(now - 26 * 3600000).toISOString(), new Date(now - 24 * 3600000).toISOString()]);
    return rows[0]?.value;
  }

  async saveEvents(entries: Event[]) {
    if (!entries.length) return;
    await this.connection.execute(`INSERT INTO bym.infra_event (occurred_at, source, container, severity, kind)
      SELECT time::timestamptz, source, coalesce(container, ''), level, kind
      FROM jsonb_to_recordset(?::jsonb) AS events(time text, source text, container text, level text, kind text)
      ON CONFLICT DO NOTHING`, [JSON.stringify(entries)]);
  }

  async logs(query: LogQuery) {
    const terms = ["occurred_at >= ?::timestamptz", "occurred_at <= ?::timestamptz"];
    const params: (number | string)[] = [query.from, query.to];
    for (const [key, value] of [["source", query.source], ["container", query.container], ["severity", query.level]]) {
      if (value) { terms.push(`${key} = ?`); params.push(value); }
    }
    if (query.search) {
      const search = query.search.toLowerCase();
      const kinds = Object.entries(eventKinds).filter(([key, label]) => `${key} ${label}`.toLowerCase().includes(search)).map(([key]) => key);
      const checks = ["strpos(lower(source), ?) > 0", "strpos(lower(container), ?) > 0"];
      params.push(search, search);
      if (kinds.length) { checks.push(`kind IN (${kinds.map(() => "?").join(", ")})`); params.push(...kinds); }
      terms.push(`(${checks.join(" OR ")})`);
    }
    const rows = await this.connection.execute<(Omit<Event, "time"> & { time: Date })[]>(`
      SELECT occurred_at AS time, source, nullif(container,'') AS container, severity AS level, kind
      FROM bym.infra_event WHERE ${terms.join(" AND ")} ORDER BY occurred_at DESC, source, container, severity, kind
      LIMIT ? OFFSET ?`, [...params, query.pageSize + 1, (query.page - 1) * query.pageSize]);
    return { rows: rows.slice(0, query.pageSize).map((row) => ({ ...row, message: eventKinds[row.kind] })),
      page: query.page, hasMore: rows.length > query.pageSize };
  }

  async saveAlert(alert: Alert) {
    await this.connection.execute(`INSERT INTO bym.infra_alert AS alert (rule, started_at, changed_at, active, payload)
      VALUES (?, ?::timestamptz, ?::timestamptz, ?, ?::jsonb)
      ON CONFLICT(rule, started_at) DO UPDATE SET changed_at=EXCLUDED.changed_at, active=EXCLUDED.active, payload=EXCLUDED.payload
      WHERE alert.changed_at<=EXCLUDED.changed_at`, [alert.id, alert.since, alert.changedAt, alert.state === "active", JSON.stringify(alert)]);
  }

  async alerts(active?: boolean) {
    const rows = await this.connection.execute<{ payload: Alert }[]>(`SELECT payload FROM bym.infra_alert
      ${active === undefined ? "" : "WHERE active = ?"} ORDER BY changed_at DESC LIMIT 200`, active === undefined ? [] : [active]);
    return rows.map((row) => row.payload);
  }

  async trim() {
    await this.connection.execute("DELETE FROM bym.infra_sample WHERE observed_at < now() - interval '48 hours'");
    await this.connection.execute("DELETE FROM bym.infra_hourly WHERE observed_at < now() - interval '32 days'");
    await this.connection.execute("DELETE FROM bym.infra_event WHERE occurred_at < now() - interval '7 days'");
    await this.connection.execute("DELETE FROM bym.infra_alert WHERE NOT active AND changed_at < now() - interval '32 days'");
  }
}
