import { Save } from "../../database/models/save.model.js";
import { postgres } from "../../server.js";
import { countUnreadMessage } from "./countUnreadMessage.js";

/**
 * Keeps the unread counter consistent across every save row owned by a player.
 * A player can have many yard/world saves, and the game may load any of them.
 */
export const syncUnreadMessageCount = async (userid: number) => {
  const count = await countUnreadMessage(userid);

  await postgres.em.nativeUpdate(
    Save,
    { saveuserid: userid, unreadmessages: { $ne: count } },
    { unreadmessages: count },
  );

  return count;
};
