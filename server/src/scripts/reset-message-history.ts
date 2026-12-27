import { RedisClient } from "bun";
import { MikroORM } from "@mikro-orm/postgresql";
import ormConfig from "../mikro-orm.config.js";
import { AllianceMessage } from "../database/models/alliancemessage.model.js";
import { Message } from "../database/models/message.model.js";
import { Save } from "../database/models/save.model.js";
import { Thread } from "../database/models/thread.model.js";
import { Truce } from "../database/models/truce.model.js";
import { TruceStatus } from "../enums/TruceStatus.js";
import { GLOBAL_CHAT_CHANNEL, LEGACY_GLOBAL_CHAT_CHANNELS } from "../config/ChatConfig.js";

const confirmation = "--confirm=RESET_ALL_MESSAGES";
const apply = process.argv.includes("--apply");
const dryRun = process.argv.includes("--dry-run");
const allowedArguments = new Set(["--apply", confirmation, "--dry-run"]);
const unknownArgument = process.argv.slice(2).find((argument) => !allowedArguments.has(argument));

if (unknownArgument) throw new Error(`Unknown argument: ${unknownArgument}`);
if (apply && process.env.ENV !== "production") {
  throw new Error("Refusing to reset messages unless ENV=production.");
}
if (apply && !process.argv.includes(confirmation)) {
  throw new Error(`Applying the reset requires ${confirmation}.`);
}
if (apply && dryRun) throw new Error("Choose either --dry-run or --apply, not both.");

const publicHistoryKeys = [
  `history:${GLOBAL_CHAT_CHANNEL}`,
  ...LEGACY_GLOBAL_CHAT_CHANNELS.map((channel) => `history:${channel}`),
  "history:chat:community",
];

const readRedisHistoryCounts = async (redis: RedisClient) => {
  const counts: Record<string, number> = {};

  for (const key of publicHistoryKeys) {
    const type = await redis.send("TYPE", [key]) as string;
    if (type === "none") {
      counts[key] = 0;
      continue;
    }
    if (key === "history:chat:community" && type === "stream") {
      counts[key] = Number(await redis.send("XLEN", [key]));
      continue;
    }
    if (key !== "history:chat:community" && type === "list") {
      counts[key] = Number(await redis.send("LLEN", [key]));
      continue;
    }
    throw new Error(`Unexpected Redis type for ${key}: ${type}`);
  }

  return counts;
};

const main = async () => {
  const orm = await MikroORM.init(ormConfig);
  const redis = new RedisClient(process.env.REDIS_URL);

  try {
    await redis.connect();
    const em = orm.em.fork();
    const [mailMessages, threads, allianceMessages, pendingTruces, unreadSaves, redisHistory] = await Promise.all([
      em.count(Message, {}),
      em.count(Thread, {}),
      em.count(AllianceMessage, {}),
      em.count(Truce, { status: TruceStatus.REQUESTED }),
      em.count(Save, { unreadmessages: { $gt: 0 } }),
      readRedisHistoryCounts(redis),
    ]);

    console.log(JSON.stringify({
      mode: apply ? "apply" : "dry-run",
      postgres: { mailMessages, threads, allianceMessages, pendingTruces, unreadSaves },
      redis: redisHistory,
    }, null, 2));

    if (!apply) return;

    // Production web instances must be stopped before this command so no request can
    // repopulate a history while the relational and Redis stores are being cleared.
    const redisKeysToDelete = Object.entries(redisHistory)
      .filter(([, count]) => count > 0)
      .map(([key]) => key);
    if (redisKeysToDelete.length) await redis.send("DEL", redisKeysToDelete);

    await em.transactional(async (transaction) => {
      // Keep empty thread rows as tombstones: thread IDs are supplied by old game
      // clients and must not be recycled after a reset.
      await transaction.nativeUpdate(Thread, {}, {
        lastMessage: null,
        messagecount: 0,
        truce_id: null,
        trucestate: null,
        migrate_baseid: null,
        migratestate: null,
      });
      await transaction.nativeDelete(Message, {});
      await transaction.nativeUpdate(Truce, { status: TruceStatus.REQUESTED }, { status: TruceStatus.REJECTED });
      await transaction.nativeUpdate(Save, { unreadmessages: { $gt: 0 } }, { unreadmessages: 0 });
      await transaction.nativeDelete(AllianceMessage, {});
    });

    const [remainingMail, remainingAlliance, remainingPendingTruces, remainingUnreadSaves, remainingRedis, nonEmptyThreads] = await Promise.all([
      em.count(Message, {}),
      em.count(AllianceMessage, {}),
      em.count(Truce, { status: TruceStatus.REQUESTED }),
      em.count(Save, { unreadmessages: { $gt: 0 } }),
      readRedisHistoryCounts(redis),
      em.count(Thread, {
        $or: [
          { messagecount: { $ne: 0 } },
          { lastMessage: { $ne: null } },
          { truce_id: { $ne: null } },
          { trucestate: { $ne: null } },
          { migrate_baseid: { $ne: null } },
          { migratestate: { $ne: null } },
        ],
      }),
    ]);
    if (remainingMail || remainingAlliance || remainingPendingTruces || remainingUnreadSaves ||
      nonEmptyThreads || Object.values(remainingRedis).some((count) => count > 0)) {
      throw new Error("Reset verification failed; one or more message stores still contain data.");
    }

    console.log("Message stores cleared and verified.");
  } finally {
    redis.close();
    await orm.close(true);
  }
};

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
