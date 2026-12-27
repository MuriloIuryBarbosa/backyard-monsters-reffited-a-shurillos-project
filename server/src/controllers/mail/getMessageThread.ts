import { Status } from "../../enums/StatusCodes.js";
import { mailboxErr } from "../../errors/errors.js";
import { User } from "../../database/models/user.model.js";
import type { KoaController } from "../../utils/KoaController.js";
import { postgres } from "../../server.js";
import { GetMessageSchema } from "./zod/GetMessageSchema.js";
import { findUserMessages } from "../../services/mail/findUserMessages.js";
import { Message } from "../../database/models/message.model.js";
import { FilterFrontendKeys } from "../../utils/FrontendKey.js";
import { syncUnreadMessageCount } from "../../services/mail/syncUnreadMessageCount.js";

/**
 * Controller to get multiple messages with single threadid.
 * This function retrieves messages for a specific thread and marks them as read if necessary.
 *
 * @param {Context} ctx - The Koa context object, which includes the request body.
 * @returns {Promise<void>} - A promise that resolves when the controller is complete.
 * @throws {Error} - Throws an error if the request body is missing required fields or if logging fails.
 */
export const getMessageThread: KoaController = async (ctx) => {
  try {
    const user: User = ctx.authUser;

    const { threadid } = GetMessageSchema.parse(ctx.request.body);

    const messages = await findUserMessages(user, { threadid });
    const hasUnreadMessage = messages.some((message) => message.unread === 1);

    if (hasUnreadMessage) {
      await postgres.em.nativeUpdate(
        Message,
        { threadid, userid: user.userid, userUnread: 1 },
        { userUnread: 0 },
      );
      await postgres.em.nativeUpdate(
        Message,
        { threadid, targetid: user.userid, targetUnread: 1 },
        { targetUnread: 0 },
      );

      messages.forEach((message) => {
        if (message.userid === user.userid) message.userUnread = 0;
        else message.targetUnread = 0;
        message.unread = 0;
      });
    }

    // Reconcile every copy, even when this thread was already read.
    await syncUnreadMessageCount(user.userid);

    const thread = Object.fromEntries(
      messages.map((message: Message) => [
        message.messageid,
        FilterFrontendKeys(message),
      ])
    );

    ctx.status = Status.OK;
    ctx.body = { error: 0, thread };
  } catch (err) {
    throw mailboxErr();
  }
};
