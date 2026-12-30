import { Migration } from "@mikro-orm/migrations";

export class CreateInfrastructureObservations extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      CREATE TABLE bym.infra_sample (
        observed_at timestamptz NOT NULL, series varchar(192) NOT NULL, value double precision NOT NULL,
        PRIMARY KEY (observed_at, series)
      );
      CREATE INDEX infra_sample_series_time ON bym.infra_sample(series, observed_at);
      CREATE TABLE bym.infra_hourly (
        observed_at timestamptz NOT NULL, series varchar(192) NOT NULL,
        minimum double precision NOT NULL, maximum double precision NOT NULL, total double precision NOT NULL, samples integer NOT NULL,
        PRIMARY KEY (observed_at, series)
      );
      CREATE INDEX infra_hourly_series_time ON bym.infra_hourly(series, observed_at);
      CREATE TABLE bym.infra_event (
        occurred_at timestamptz NOT NULL, source varchar(160) NOT NULL, container varchar(160) NOT NULL,
        severity varchar(8) NOT NULL, kind varchar(24) NOT NULL,
        PRIMARY KEY (occurred_at, source, container, kind, severity)
      );
      CREATE TABLE bym.infra_alert (
        rule varchar(80) NOT NULL, started_at timestamptz NOT NULL, changed_at timestamptz NOT NULL,
        active boolean NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(rule, started_at)
      );
      CREATE INDEX infra_alert_changed ON bym.infra_alert(changed_at);
    `);
  }

  async down(): Promise<void> {
    this.addSql("DROP TABLE bym.infra_alert, bym.infra_event, bym.infra_hourly, bym.infra_sample;");
  }
}
