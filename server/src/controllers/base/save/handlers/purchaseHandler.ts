import type { Context } from "koa";
import { storeItems } from "../../../../game-data/store/storeItems.js";
import { Save } from "../../../../database/models/save.model.js";
import { updateCredits } from "../../../../services/base/updateCredits.js";
import { getCurrentDateTime } from "../../../../utils/getCurrentDateTime.js";
import { isShinyLocked } from "../../../../services/user/shinyLock.js";
import { isShinyGain } from "../../../../game-data/store/purchaseKeys.js";
import { notEnoughShinyErr, permissionErr, shinyLockedErr } from "../../../../errors/errors.js";
import { BaseType } from "../../../../enums/Base.js";
import type { JsonObject } from "../../../../types/JsonObject.js";

/**
 * Applies a purchase to the save: grants the item, sets any expiry, then settles the cost.
 *
 * @param {Context} ctx - The Koa context object
 * @param {[string, number, (number | string)?]} purchaseData - The item key, quantity and optional purchase confirmation
 * @param {Save} save - The save the purchase applies to
 * @throws {ClientSafeError} If a locked account tries to spend shiny
 */
export const purchaseHandler = (ctx: Context, purchaseData: [string, number, (number | string)?], save: Save) => {
  if (!purchaseData) return;

  const [item, quantity, expectedQuantity] = purchaseData;

  const isGain = isShinyGain(item);
  const shinyLocked = isShinyLocked(ctx.authUser);

  if (shinyLocked && !isGain) throw shinyLockedErr();

  const currentTime = getCurrentDateTime();

  const storeData: JsonObject = save.storedata || {};
  let previousQuantity = storeData[item]?.q || 0;
  if (item === "BEW") {
    previousQuantity = Number(previousQuantity);
    if (save.saveuserid !== ctx.authUser.userid || (save.type !== BaseType.MAIN && save.type !== BaseType.INFERNO) ||
        quantity !== 1 || !Number.isInteger(previousQuantity) || previousQuantity < 0 ||
        previousQuantity >= storeItems.BEW.c.length ||
        (expectedQuantity !== undefined && expectedQuantity !== previousQuantity + 1)) {
      throw permissionErr();
    }
    if (!ctx.authUser.save || ctx.authUser.save.credits < storeItems.BEW.c[previousQuantity]) throw notEnoughShinyErr();
  }
  storeData[item] = {
    q: previousQuantity + quantity,
  };

  // Determine expiry if the item has a duration
  const storeItem = storeItems[item];
  if ((storeItem?.du ?? 0) > 0) {
    storeData[item].e = currentTime + storeItem.du;
  }

  save.storedata = storeData;

  // Apply damage protection for protection items, stacking onto any existing active protection
  if (item === "PRO1" || item === "PRO2" || item === "PRO3") {
    const baseTime = save.protected > currentTime ? save.protected : currentTime;

    save.protected = baseTime + storeItem.du * quantity;
  }

  updateCredits(ctx, save, item, quantity);
};
