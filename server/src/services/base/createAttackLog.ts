import { AttackLogs } from "../../database/models/attacklogs.model.js";
import type { Save } from "../../database/models/save.model.js";
import type { User } from "../../database/models/user.model.js";
import { BaseType } from "../../enums/Base.js";
import { postgres } from "../../server.js";

/**
 * Creates a new attack log entry in the database
 * 
 * Records information about an attack including attacker and defender details,
 * base type, map coordinates, loot obtained, and attack result data.
 * 
 * @param {User} attacker - The user who initiated the attack
 * @param {User} defender - The user who was attacked 
 * @param {Save} save - The save data for the attacked base
 * @returns {Promise<void>}
 */
export const createAttackLog = async (attacker: User, defender: User, save: Save) => {
  const attackLog = postgres.em.create(AttackLogs, {
    attacker_userid: attacker.userid,
    attacker_username: attacker.username,
    attacker_pic_square: attacker.pic_square,

    defender_userid: defender.userid,
    defender_username: defender.username,
    defender_pic_square: defender.pic_square,

    type: save.type,
    x: save.cell?.x ?? null,
    y: save.cell?.y ?? null,

    loot: {},
    attackreport: {},
    attacktime: new Date(),
  });

  save.lastattackername = attacker.username;
  if (attacker.userid !== defender.userid && [BaseType.MAIN, BaseType.OUTPOST, BaseType.INFERNO].some(type => type === save.type)) {
    save.active_attack_log = attackLog;
  }
  postgres.em.persist([attackLog, save]);
  await postgres.em.flush();
};
