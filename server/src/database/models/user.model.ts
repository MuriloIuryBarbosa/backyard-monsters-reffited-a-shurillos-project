import {
  Entity,
  Property,
  PrimaryKey,
  OneToOne,
  Index,
} from "@mikro-orm/decorators/es";
import { PrimaryKeyProp, type Opt } from "@mikro-orm/core";

import { Save } from "./save.model.js";
import { FrontendKey } from "../../utils/FrontendKey.js";
import { AllianceRole } from "../../enums/Alliance.js";
import type { JsonObject } from "../../types/JsonObject.js";
import { DEFAULT_GAME_LANGUAGE, type GameLanguage } from "../../config/GameLanguages.js";

const USERNAME_LOWER_INDEX = `CREATE INDEX IF NOT EXISTS user_username_lower_index ON bym."user" (lower(username))`;

export enum ServerRole {
  PLAYER = "player",
  MODERATOR = "moderator",
}

@Entity({ tableName: "user" })
@Index({ name: "user_username_lower_index", expression: USERNAME_LOWER_INDEX })
export class User {

  [PrimaryKeyProp]?: "userid";
  @FrontendKey
  @PrimaryKey({ autoincrement: true, type: "number" })
  userid!: number;

  @OneToOne(() => Save, { nullable: true })
  save?: Save | null;

  @OneToOne(() => Save, { nullable: true })
  infernosave?: Save | null;

  @Property({ type: "string", unique: true })
  @FrontendKey
  username!: string;

  @FrontendKey
  @Property({ type: "Date", nullable: true })
  username_changed_at?: Date | null;

  @Property({ type: "boolean", default: false })
  banned: Opt<boolean> = false;

  @Property({ type: "Date", nullable: true })
  banned_at?: Date | null;

  @Property({ type: "string", columnType: "text", nullable: true })
  ban_reason?: string | null;

  @Property({ type: "string", default: ServerRole.PLAYER, check: "server_role in ('player', 'moderator')" })
  server_role: Opt<ServerRole> = ServerRole.PLAYER;

  @Property({ type: "boolean", default: false })
  can_manage_roles: Opt<boolean> = false;

  @Property({ type: "number", default: 0 })
  website_session_version: Opt<number> = 0;

  @Property({ type: "boolean", default: false })
  legacy_email_sessions_disabled: Opt<boolean> = false;

  @Property({ type: "string", default: DEFAULT_GAME_LANGUAGE })
  game_language: Opt<GameLanguage> = DEFAULT_GAME_LANGUAGE;

  @Property({ type: "Date", nullable: true })
  archived_at?: Date | null;

  @Property({ type: "boolean", default: false })
  shiny_locked: Opt<boolean> = false;

  @Property({ type: "string", unique: true })
  @FrontendKey
  email!: string;

  @Property({ type: "string" })
  password!: string;

  @Property({ type: "boolean", default: false })
  discord_verified: Opt<boolean> = false;

  @Property({ type: "string", nullable: true })
  @Index()
  discord_id?: string | null;

  @Property({ type: "string", nullable: true })
  discord_tag?: string | null;

  @Property({ type: "Date", nullable: true })
  discord_avatar_checked_at?: Date | null;

  @Property({ type: "string", default: "" })
  @FrontendKey
  last_name: Opt<string> = "";

  @Property({ type: "string", columnType: "text", default: "" })
  resetToken: Opt<string> = "";

  @FrontendKey
  @Property({ type: "string", nullable: true })
  pic_square?: string | null;

  @FrontendKey
  @Property({ type: "number", default: 0 })
  timeplayed: Opt<number> = 0;

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  stats?: JsonObject | null = {};

  @FrontendKey
  @Property({ type: "number", default: 0 })
  friendcount: Opt<number> = 0;

  @FrontendKey
  @Property({ type: "number", default: 0 })
  sessioncount: Opt<number> = 0;

  @FrontendKey
  @Property({ type: "number", default: 100 })
  addtime: Opt<number> = 100;

  @FrontendKey
  @Property({ columnType: "jsonb", nullable: true })
  bookmarks?: JsonObject | null = {};

  @Property({ columnType: "jsonb" })
  blockedUsers: Opt<number[]> = [];

  @Property({ type: "boolean", default: false })
  radio_attack_alerts: Opt<boolean> = false;

  @Property({ type: "boolean", default: false })
  radio_news_alerts: Opt<boolean> = false;

  @FrontendKey
  @Property({ type: "number", default: 0 })
  sendgift: Opt<number> = 0;

  @FrontendKey
  @Property({ type: "number", default: 0 })
  sendinvite: Opt<number> = 0;

  @Index()
  @Property({ type: "number", nullable: true })
  alliance_id?: number | null;

  @Property({ type: "string", nullable: true })
  alliance_role?: AllianceRole | null;
}
