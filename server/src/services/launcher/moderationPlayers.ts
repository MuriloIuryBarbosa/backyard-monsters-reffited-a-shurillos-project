import { LockMode } from "@mikro-orm/core";
import z from "zod";
import { chatTokenKey } from "../../chat/chatChannels.js";
import { clients } from "../../chat/chatState.js";
import { BaseType } from "../../enums/Base.js";
import { SessionType } from "../../enums/SessionType.js";
import { ServerRole, User } from "../../database/models/user.model.js";
import { Status } from "../../enums/StatusCodes.js";
import { ClientSafeError } from "../../middleware/clientSafeError.js";
import { sessionTokenKey } from "../../middleware/auth.js";
import { postgres, redis } from "../../server.js";
import { logger } from "../../utils/logger.js";
import { MAP_POLICY_LOCK, mapActivityKey } from "../maproom/mapPolicyLock.js";

export const playerBanSchema = z.discriminatedUnion("banned", [
  z.strictObject({ banned: z.literal(true), reason: z.string().trim().min(1).max(300) }),
  z.strictObject({ banned: z.literal(false) }),
]);

export async function changePlayerBan(actorId: number, playerId: number, input: z.infer<typeof playerBanSchema>) {
  if (actorId === playerId)
    throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "A própria conta é protegida." });

  const changed = await postgres.em.transactional(async (em) => {
    const actor = await em.findOne(User, { userid: actorId }, { lockMode: LockMode.PESSIMISTIC_READ, refresh: true });
    if (!actor || actor.server_role !== ServerRole.MODERATOR || actor.banned || actor.archived_at)
      throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "Esta função é exclusiva da moderação." });

    const player = await em.findOne(User, { userid: playerId }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    if (!player)
      throw new ClientSafeError({ status: Status.NOT_FOUND, data: {}, message: "Jogador não encontrado." });
    if (player.server_role === ServerRole.MODERATOR || player.can_manage_roles)
      throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "Contas de moderação são protegidas." });
    if (player.banned === input.banned) return false;

    // Clear the previous chat token before restoring access, including for legacy bans.
    await redis.del(chatTokenKey(playerId));
    player.banned = input.banned;
    player.banned_at = input.banned ? new Date() : null;
    player.ban_reason = input.banned ? input.reason : null;
    player.website_session_version++;
    player.legacy_email_sessions_disabled = true;
    return true;
  });

  if (changed) {
    clients.get(playerId)?.ws.close();
    logger.info("Player ban status changed by {actorId} for {playerId}: {banned}", {
      actorId, playerId, banned: input.banned, reason: input.banned ? input.reason : null,
    });
  }
}

export async function disconnectPlayerGameSession(actorId: number, playerId: number): Promise<boolean> {
  if (actorId === playerId)
    throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "A própria sessão de jogo é protegida." });

  const disconnected = await postgres.em.transactional(async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock(${MAP_POLICY_LOCK})`);

    const actor = await em.findOne(User, { userid: actorId }, { lockMode: LockMode.PESSIMISTIC_READ, refresh: true });
    if (!actor || actor.server_role !== ServerRole.MODERATOR || actor.banned || actor.archived_at)
      throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "Esta função é exclusiva da moderação." });

    const player = await em.findOne(User, { userid: playerId }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
    if (!player)
      throw new ClientSafeError({ status: Status.NOT_FOUND, data: {}, message: "Jogador não encontrado." });
    if (player.server_role === ServerRole.MODERATOR || player.can_manage_roles)
      throw new ClientSafeError({ status: Status.FORBIDDEN, data: {}, message: "Contas de moderação são protegidas." });

    const gameSessionKey = sessionTokenKey(SessionType.GAME, player.email, "");
    const hadGameSession = Boolean(await redis.exists(gameSessionKey));
    await redis.send("DEL", [
      gameSessionKey,
      mapActivityKey(playerId),
      `last-seen:${BaseType.MAIN}:${playerId}`,
      `last-seen:${BaseType.INFERNO}:${playerId}`,
    ]);
    return hadGameSession;
  });

  logger.info("Game session disconnect requested by {actorId} for {playerId}: {disconnected}", {
    actorId, playerId, disconnected,
  });
  return disconnected;
}
