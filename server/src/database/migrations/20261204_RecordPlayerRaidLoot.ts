import { Migration } from "@mikro-orm/migrations";

export class RecordPlayerRaidLoot extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym.attack_logs ADD COLUMN IF NOT EXISTS pvp_loot_total bigint NOT NULL DEFAULT 0;
      ALTER TABLE bym.save ADD COLUMN IF NOT EXISTS active_attack_log_id integer;

      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint
          WHERE conrelid = 'bym.save'::regclass AND conname = 'save_active_attack_log_id_foreign') THEN
          ALTER TABLE bym.save ADD CONSTRAINT save_active_attack_log_id_foreign
            FOREIGN KEY (active_attack_log_id) REFERENCES bym.attack_logs(id) ON DELETE SET NULL;
        END IF;
      END $$;

      CREATE INDEX IF NOT EXISTS save_active_attack_log_id_index ON bym.save (active_attack_log_id)
        WHERE active_attack_log_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS attack_logs_pvp_loot_idx ON bym.attack_logs (id) WHERE pvp_loot_total > 0;
    `);
  }
}
