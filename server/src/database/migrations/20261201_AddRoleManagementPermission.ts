import { Migration } from "@mikro-orm/migrations";

export class AddRoleManagementPermission extends Migration {
  async up(): Promise<void> {
    await this.execute(`
      ALTER TABLE bym."user"
      ADD COLUMN IF NOT EXISTS can_manage_roles BOOLEAN NOT NULL DEFAULT FALSE
    `);
  }
}
