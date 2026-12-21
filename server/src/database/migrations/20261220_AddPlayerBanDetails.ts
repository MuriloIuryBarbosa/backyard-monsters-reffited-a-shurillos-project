import { Migration } from "@mikro-orm/migrations";

export class AddPlayerBanDetails extends Migration {
  async up(): Promise<void> {
    this.addSql(`
      ALTER TABLE bym."user"
        ADD COLUMN IF NOT EXISTS banned_at timestamptz,
        ADD COLUMN IF NOT EXISTS ban_reason text;
    `);
  }
}
