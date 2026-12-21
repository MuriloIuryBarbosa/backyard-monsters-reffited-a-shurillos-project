import mikroOrmConfig from "../mikro-orm.config.js";
import { MikroORM } from "@mikro-orm/postgresql";
import { runMonthlyShiny } from "../services/launcher/monthlyShiny.js";
import { logger } from "../utils/logger.js";

// Manual invocations and the automatic server scheduler use the same monthly ledger.
try {
  const orm = await MikroORM.init(mikroOrmConfig);
  try {
    const result = await runMonthlyShiny(orm.em.fork());
    if (result) logger.info("Monthly Shiny granted to {players} accounts: {amount} each", {
      players: result.applied, amount: result.amount,
    });
    else logger.info("Monthly Shiny is not due or has already been granted.");
  } finally {
    await orm.close();
  }
} catch (error) {
  logger.error("Monthly Shiny job failed: {error}", { error });
  process.exitCode = 1;
}
