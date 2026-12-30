import { expect, test } from "bun:test";
import { MikroORM } from "@mikro-orm/postgresql";
import config from "../src/mikro-orm.config.js";
import { CreateInfrastructureObservations } from "../src/database/migrations/20261230_CreateInfrastructureObservations.js";
import { InfrastructureStore } from "../src/services/infrastructure/store.js";

test("PostgreSQL deduplicates samples and events, aggregates extrema, filters logs and expires observations", async () => {
  const admin = await MikroORM.init({ ...config, debug: false });
  const name = "bymr_infra_check_" + Date.now();
  let db: typeof admin | undefined;
  let created = false;
  try {
    await admin.em.getConnection().execute(`CREATE DATABASE "${name}"`);
    created = true;
    db = await MikroORM.init({ ...config, dbName: name, debug: false });
    const connection = db.em.getConnection();
    await connection.execute("CREATE SCHEMA bym");
    const migration = new CreateInfrastructureObservations(db.driver, db.config);
    await migration.up();
    for (const sql of migration.getQueries()) await connection.execute(sql);
    const store = new InfrastructureStore(connection);
    const at = new Date(Date.now() - 3600000).toISOString();
    const current = new Date(Date.parse(at) + 1000).toISOString();
    await store.saveMetrics(at, { "host.cpu": 30, "host.ram": 45 });
    await store.saveMetrics(at, { "host.cpu": 99 });
    await store.saveMetrics(current, { "host.cpu": 70 });
    const through = new Date().toISOString();
    const history = await store.history({ from: new Date(Date.parse(at) - 3600000).toISOString(), to: through, series: ["host.cpu"] });
    expect(history.points.reduce((sum, item) => sum + item.samples, 0)).toBe(2);
    expect(Math.max(...history.points.map((item) => item.max))).toBe(70);
    const hourly = await store.history({ from: new Date(Date.now() - 7 * 86400000).toISOString(), to: through, series: ["host.cpu"] });
    expect(hourly.seconds).toBe(3600);
    expect(hourly.points.reduce((sum, item) => sum + item.samples, 0)).toBe(2);
    for (const time of [at, at, new Date(Date.now() - 8 * 86400000).toISOString()])
      await store.saveEvents([{ time, source: "sshd.service", container: null, level: "warning", kind: "sshFailure" }]);
    const logs = await store.logs({ from: new Date(Date.now() - 86400000).toISOString(), to: through, page: 1, pageSize: 10,
      search: "autenticação", level: "warning" });
    expect(logs.rows).toHaveLength(1);
    expect(logs.rows[0].message).toMatch(/Falha/);
    await store.trim();
    const after = await connection.execute<{ count: number }[]>("SELECT count(*)::int AS count FROM bym.infra_event");
    expect(after[0].count).toBe(1);
  } finally {
    await db?.close(true);
    if (created) await admin.em.getConnection().execute(`DROP DATABASE "${name}"`);
    await admin.close(true);
  }
});
