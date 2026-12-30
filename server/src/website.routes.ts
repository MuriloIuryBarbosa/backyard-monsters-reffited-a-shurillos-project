import Router from "@koa/router";
import { LockMode, UniqueConstraintViolationException, type FilterQuery } from "@mikro-orm/core";
import bcrypt from "bcrypt";
import type { Context, Next } from "koa";
import z from "zod";
import { clients } from "./chat/chatState.js";
import { chatTokenKey } from "./chat/chatChannels.js";
import { chatCursor, chatPost, readCommunityChat, sendCommunityMessage } from "./chat/communityChat.js";
import { gameLoginResponse, issueSessionToken, login } from "./controllers/auth/login.js";
import { logout } from "./controllers/auth/logout.js";
import { registerUser } from "./controllers/auth/register.js";
import { requireDiscord } from "./config/AccountPolicy.js";
import { GAME_LANGUAGES } from "./config/GameLanguages.js";
import { getFriends } from "./controllers/friends/getFriends.js";
import { removeFriend } from "./controllers/friends/removeFriend.js";
import { respondFriendRequest } from "./controllers/friends/respondFriendRequest.js";
import { sendFriendRequest } from "./controllers/friends/sendFriendRequest.js";
import { sendGift } from "./controllers/gifts/sendGift.js";
import { Save } from "./database/models/save.model.js";
import { ServerRole, User } from "./database/models/user.model.js";
import { BaseType } from "./enums/Base.js";
import { ErrorCode } from "./enums/ErrorCode.js";
import { Env } from "./enums/Env.js";
import { SessionType } from "./enums/SessionType.js";
import { Status } from "./enums/StatusCodes.js";
import { authenticateSession, verifyAccountStatus } from "./middleware/auth.js";
import { ClientSafeError } from "./middleware/clientSafeError.js";
import { changeCredentialsLimiter, communityChatLimiter, friendInboxLimiter, friendRequestLimiter, giftLimiter, loginLimiter, publicReadLimiter, registerLimiter, searchPlayersLimiter } from "./middleware/rateLimiters.js";
import { ChangeCredentialsSchema, UserLoginSchema, UserRegistrationSchema } from "./schemas/AuthSchemas.js";
import { SearchPlayersSchema } from "./schemas/FriendSchemas.js";
import { postgres, redis } from "./server.js";
import { getFriendList, searchPlayers } from "./services/friends/friendList.js";
import { launcherAttackHistory } from "./services/launcher/attackHistory.js";
import { approveFanQuest, fanQuestApprovalSchema, fanQuestRequestSchema, fanQuestStatus, pendingFanQuests, requestFanQuest } from "./services/launcher/fanQuestVerification.js";
import { launcherAllianceRanking, launcherAttackRanking, launcherOutpostRanking, launcherOverview, launcherPresence, launcherRanking, launcherServerStatus } from "./services/launcher/community.js";
import { moderationAlliances, moderationAllianceTable } from "./services/launcher/moderationAlliances.js";
import { moderationDatabaseOverview, moderationGifts, moderationYards } from "./services/launcher/moderationData.js";
import { changePlayerBan, disconnectPlayerGameSession, playerBanSchema } from "./services/launcher/moderationPlayers.js";
import {
  moderationEvents, updateEventSettingsSchema, updateModerationEventSettings,
} from "./services/launcher/moderationEvents.js";
import { launcherPlayerProfile } from "./services/launcher/playerProfile.js";
import {
  applyShinyDistribution, moderationShiny, previewShinyDistribution, shinyDistributionSchema,
  signupPromotionSchema, updateSignupPromotion, updateMonthlyShiny,
} from "./services/launcher/moderationShiny.js";
import { monthlyShinySchema } from "./services/launcher/monthlyShiny.js";
import { logger } from "./utils/logger.js";
import { changeNewsArticle, createNewsDraft, launcherNews, moderationNews, newsChangeSchema, newsDraftSchema } from "./services/launcher/news.js";
import { carouselRevisionSchema, carouselSlotSchema, carouselUpdateSchema, launcherCarousel, launcherCarouselImage, updateCarouselSlot } from "./services/launcher/carousel.js";
import { getReferralInvite, getReferralManagement, referralSettingsSchema, updateReferralSettings } from "./services/launcher/referrals.js";
import { browserAccountLifetimeMs, browserDeviceHash, forgetBrowserAccount, listBrowserAccounts, newBrowserDevice, rememberBrowserAccount, rememberedBrowserUser } from "./services/launcher/browserAccounts.js";
import { registerInfrastructureRoutes } from "./services/infrastructure/routes.js";

const website = new Router({ prefix: "/account" });
const SESSION_COOKIE = "bymr_website";
const BROWSER_DEVICE_COOKIE = "bymr_browser_accounts";
const PAGE_SIZE = 25;
const MAX_CREDITS = 2147483647;

const credentials = UserLoginSchema.pick({ email: true, password: true }).required().extend({ remember: z.boolean().optional() });
const preferences = z.strictObject({ language: z.enum(GAME_LANGUAGES) });
const registration = UserRegistrationSchema.extend(preferences.shape).extend({ remember: z.boolean().optional() });
const playerId = z.coerce.number().int().positive().max(MAX_CREDITS);
const adjustShiny = z.strictObject({
  delta: z.number().int().min(-MAX_CREDITS).max(MAX_CREDITS).refine((value) => value !== 0),
  operationId: z.uuid(),
});
const changeRole = z.strictObject({
  role: z.enum(ServerRole),
  expectedRole: z.enum(ServerRole),
});
const playersQuery = z.object({
  search: z.string().trim().max(254).default(""),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  status: z.enum(["active", "available", "banned", "archived"]).default("active"),
});
const rankingPage = z.coerce.number().int().min(1).max(100000).default(1);
const rankingCategory = z.enum(["level", "stolen", "lost", "alliances", "outposts"]).default("level");
const attackHistoryQuery = z.object({ page: rankingPage, direction: z.enum(["received", "sent"]).default("received") });

function fail(status: Status, message: string): never {
  throw new ClientSafeError({ status, message, data: {} });
}

const cookieOptions = (ctx: Context) => ({
  path: "/account",
  httpOnly: true,
  sameSite: "strict" as const,
  secure: ctx.secure,
  signed: false,
});

const browserDevice = (ctx: Context) => ctx.cookies.get(BROWSER_DEVICE_COOKIE, { signed: false });
const setBrowserDevice = (ctx: Context, device: string) => ctx.cookies.set(BROWSER_DEVICE_COOKIE, device, {
  ...cookieOptions(ctx), maxAge: browserAccountLifetimeMs,
});
const browserRequiresVerification = () => process.env.ENV === Env.PROD && requireDiscord;

async function updateBrowserAccountChoice(ctx: Context, user: User, remember: boolean | undefined) {
  if (remember === undefined) return undefined;
  try {
    const previous = browserDevice(ctx);
    const previousHash = browserDeviceHash(previous);
    if (remember) {
      const device = previousHash ? previous! : newBrowserDevice();
      await rememberBrowserAccount(browserDeviceHash(device)!, user);
      setBrowserDevice(ctx, device);
    } else if (previousHash) {
      await forgetBrowserAccount(previousHash, user.userid);
    }
    return true;
  } catch {
    logger.warn("Could not update remembered browser account for user {userid}", { userid: user.userid });
    return false;
  }
}

const canManageRoles = (user: User) =>
  user.server_role === ServerRole.MODERATOR && user.can_manage_roles;

const identity = (user: User) => ({
  id: user.userid,
  username: user.username,
  email: user.email,
  role: user.server_role,
  canManageRoles: canManageRoles(user),
  language: user.game_language,
});

const websiteAuth = async (ctx: Context, next: Next) => {
  const token = ctx.cookies.get(SESSION_COOKIE, { signed: false });
  if (!token) fail(Status.UNAUTHORIZED, "Entre na sua conta para continuar.");
  await authenticateSession(ctx, token);
  if (ctx.sessionType !== SessionType.WEBSITE) fail(Status.UNAUTHORIZED, "Sessão inválida.");
  await next();
};

const moderatorOnly = async (ctx: Context, next: Next) => {
  if (ctx.authUser.server_role !== ServerRole.MODERATOR) {
    fail(Status.FORBIDDEN, "Esta função é exclusiva da moderação.");
  }
  await next();
};

const sameOrigin = async (ctx: Context, next: Next) => {
  if (ctx.get("Origin") !== ctx.URL.origin) fail(Status.FORBIDDEN, "Origem da solicitação inválida.");
  await next();
};

function requireGameAccess(user: User) {
  if (process.env.ENV === Env.PROD && requireDiscord && !user.discord_verified) {
    fail(Status.FORBIDDEN, "Verifique sua conta no Discord para jogar.");
  }
}

website.use(async (ctx, next) => {
  ctx.set("Cache-Control", "no-store");
  try {
    await next();
  } catch (error) {
    if (error instanceof z.ZodError) {
      ctx.status = Status.BAD_REQUEST;
      ctx.body = { error: "Confira os dados da solicitação." };
      return;
    }
    if (!(error instanceof ClientSafeError)) {
      logger.error("Website request failed on {method} {path}: {error}", { method: ctx.method, path: ctx.path, error });
    }
    const status = error instanceof ClientSafeError ? error.status : Status.INTERNAL_SERVER_ERROR;
    ctx.status = status;
    ctx.body = {
      error: status === Status.UNAUTHORIZED ? "Sessão encerrada. Entre novamente."
        : error instanceof ClientSafeError ? error.message
        : "Não foi possível concluir a operação.",
    };
  }
});

website.post("/login", sameOrigin, loginLimiter, async (ctx) => {
  const input = credentials.safeParse(ctx.request.body);
  if (!input.success) fail(Status.BAD_REQUEST, "Informe o e-mail e a senha da sua conta.");
  ctx.request.body = { email: input.data.email, password: input.data.password, sessionType: SessionType.WEBSITE };
  try {
    await login(ctx);
  } catch (error) {
    if (error instanceof ClientSafeError && error.status < 500) {
      if (error.code === ErrorCode.ACCOUNT_BANNED)
        fail(Status.FORBIDDEN, "O acesso à sua conta foi bloqueado. Entre em contato com a moderação.");
      fail(Status.FORBIDDEN, "Confira o e-mail, a senha e o acesso da sua conta.");
    }
    throw error;
  }
  const { token, userId } = ctx.body as { token: string; userId: number };
  const user = await postgres.em.findOneOrFail(User, userId);
  ctx.cookies.set(SESSION_COOKIE, token, cookieOptions(ctx));
  const rememberedUpdated = await updateBrowserAccountChoice(ctx, user, input.data.remember);
  ctx.body = { user: identity(user), rememberedUpdated };
});

website.post("/register", sameOrigin, registerLimiter, async (ctx) => {
  const input = registration.safeParse(ctx.request.body);
  if (!input.success) fail(Status.BAD_REQUEST, "Confira o nome, o e-mail, a senha e o idioma.");
  const user = await registerUser(input.data, ctx.ip, input.data.language, input.data.referralCode);
  ctx.status = Status.CREATED;
  if (process.env.ENV === Env.PROD && requireDiscord) {
    ctx.body = { verificationRequired: true };
    return;
  }
  const token = await issueSessionToken(user, SessionType.WEBSITE);
  ctx.cookies.set(SESSION_COOKIE, token, cookieOptions(ctx));
  const rememberedUpdated = await updateBrowserAccountChoice(ctx, user, input.data.remember);
  ctx.body = { user: identity(user), rememberedUpdated };
});

website.get("/browser-accounts", publicReadLimiter, async (ctx) => {
  const deviceHash = browserDeviceHash(browserDevice(ctx));
  ctx.body = { accounts: deviceHash ? await listBrowserAccounts(deviceHash, browserRequiresVerification()) : [] };
});

website.post("/browser-accounts/:id/login", sameOrigin, loginLimiter, async (ctx) => {
  const device = browserDevice(ctx);
  const deviceHash = browserDeviceHash(device);
  if (!deviceHash) fail(Status.UNAUTHORIZED, "Entre com seu e-mail e senha novamente.");
  const user = await rememberedBrowserUser(deviceHash, playerId.parse(ctx.params.id), browserRequiresVerification());
  if (!user) fail(Status.UNAUTHORIZED, "Entre com seu e-mail e senha novamente.");
  const token = await issueSessionToken(user, SessionType.WEBSITE);
  setBrowserDevice(ctx, device!);
  ctx.cookies.set(SESSION_COOKIE, token, cookieOptions(ctx));
  ctx.body = { user: identity(user) };
});

website.delete("/browser-accounts/:id", sameOrigin, async (ctx) => {
  const deviceHash = browserDeviceHash(browserDevice(ctx));
  const id = playerId.parse(ctx.params.id);
  if (deviceHash) await forgetBrowserAccount(deviceHash, id);
  ctx.status = Status.NO_CONTENT;
});

website.get("/session", websiteAuth, async (ctx) => {
  ctx.body = { user: identity(ctx.authUser) };
});

website.get("/chat", websiteAuth, async (ctx) => {
  const after = chatCursor.parse(ctx.query.after);
  const controller = new AbortController();
  const disconnect = () => controller.abort();
  ctx.res.once("close", disconnect);
  if (ctx.res.destroyed) disconnect();
  try {
    const result = await readCommunityChat(after, controller.signal);
    if (!controller.signal.aborted) ctx.body = result;
  } finally {
    ctx.res.off("close", disconnect);
  }
});

website.post("/chat", sameOrigin, websiteAuth, communityChatLimiter, async (ctx) => {
  await sendCommunityMessage(ctx.authUser, chatPost.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.patch("/preferences", sameOrigin, websiteAuth, async (ctx) => {
  const { language } = preferences.parse(ctx.request.body);
  ctx.authUser.game_language = language;
  await postgres.em.flush();
  ctx.body = { user: identity(ctx.authUser) };
});

website.patch("/credentials", sameOrigin, websiteAuth, changeCredentialsLimiter, async (ctx) => {
  const input = ChangeCredentialsSchema.parse(ctx.request.body);
  const { userid, website_session_version: sessionVersion } = ctx.authUser;
  try {
    await postgres.em.transactional(async (em) => {
      const user = await em.findOne(User, { userid }, { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true });
      if (!user || user.banned || user.archived_at || user.website_session_version !== sessionVersion)
        fail(Status.UNAUTHORIZED, "Entre novamente antes de alterar a conta.");
      if (!(await bcrypt.compare(input.currentPassword, user.password)))
        fail(Status.FORBIDDEN, "A senha atual está incorreta.");

      if (input.change === "email") {
        if (input.email === user.email) fail(Status.BAD_REQUEST, "Informe um e-mail diferente do atual.");
        user.email = input.email;
      } else {
        if (input.password === input.currentPassword) fail(Status.BAD_REQUEST, "Escolha uma senha diferente da atual.");
        user.password = await bcrypt.hash(input.password, 10);
      }
      user.resetToken = "";
      user.legacy_email_sessions_disabled = true;
      user.website_session_version++;
      await em.flush();
    });
  } catch (error) {
    if (input.change === "email" && error instanceof UniqueConstraintViolationException)
      fail(Status.CONFLICT, "Esse e-mail já está em uso.");
    throw error;
  }
  clients.get(userid)?.ws.close();
  await redis.del(chatTokenKey(userid)).catch(() => logger.warn("Could not clear the chat session for user {userid}", { userid }));
  ctx.cookies.set(SESSION_COOKIE, null, cookieOptions(ctx));
  ctx.status = Status.NO_CONTENT;
});

website.post("/game", sameOrigin, websiteAuth, async (ctx) => {
  // Installed launchers use this handoff without browser Fetch Metadata.
  if (ctx.get("Sec-Fetch-Mode")) fail(Status.FORBIDDEN, "Abra o jogo pelo launcher instalado.");
  const user = ctx.authUser;
  requireGameAccess(user);
  const token = await issueSessionToken(user, SessionType.GAME, undefined, ctx.sessionId);
  ctx.body = {
    player: gameLoginResponse(user, token),
    language: user.game_language.toLowerCase(),
  };
});

website.post("/logout", sameOrigin, websiteAuth, async (ctx) => {
  await logout(ctx);
  ctx.cookies.set(SESSION_COOKIE, null, cookieOptions(ctx));
  ctx.status = Status.NO_CONTENT;
});

website.get("/friends", websiteAuth, getFriends);
website.get("/friends/referral", websiteAuth, async (ctx) => {
  ctx.body = await getReferralInvite(ctx.authUser.userid);
});
website.get("/friends/incoming", websiteAuth, friendInboxLimiter, async (ctx) => {
  const { incoming } = await getFriendList(ctx.authUser, true);
  ctx.body = { incoming };
});
website.get("/friends/search", websiteAuth, searchPlayersLimiter, async (ctx) => {
  const input = SearchPlayersSchema.safeParse(ctx.query);
  if (!input.success) fail(Status.BAD_REQUEST, "Digite de 2 a 30 caracteres do nome do jogador.");
  const players = await searchPlayers(ctx.authUser, input.data.search, { includeWithoutYard: true });
  ctx.body = { players };
});
website.post("/friends/request", sameOrigin, websiteAuth, verifyAccountStatus, friendRequestLimiter, sendFriendRequest);
website.post("/friends/respond", sameOrigin, websiteAuth, respondFriendRequest);
website.post("/friends/remove", sameOrigin, websiteAuth, removeFriend);
website.post("/friends/gift", sameOrigin, websiteAuth, verifyAccountStatus, giftLimiter, sendGift);

website.get("/overview", publicReadLimiter, async (ctx) => {
  const { registered, online } = await launcherOverview();
  ctx.body = { registered, online };
});
website.get("/overview/status", publicReadLimiter, async (ctx) => {
  ctx.body = await launcherServerStatus();
});
website.get("/overview/online", websiteAuth, publicReadLimiter, async (ctx) => {
  ctx.body = await launcherPresence();
});
website.get("/launcher-carousel", publicReadLimiter, async (ctx) => {
  ctx.body = await launcherCarousel();
});
website.get("/launcher-carousel/:slot/image", publicReadLimiter, async (ctx) => {
  ctx.body = await launcherCarouselImage(carouselSlotSchema.parse(ctx.params.slot), carouselRevisionSchema.parse(ctx.query.revision));
});
website.get("/ranking", websiteAuth, publicReadLimiter, async (ctx) => {
  const page = rankingPage.parse(ctx.query.page);
  const category = rankingCategory.parse(ctx.query.type);
  ctx.body = category === "level" ? await launcherRanking(page)
    : category === "alliances" ? await launcherAllianceRanking(page)
      : category === "outposts" ? await launcherOutpostRanking(page)
      : await launcherAttackRanking(page, category);
});
website.get("/attack-logs", websiteAuth, publicReadLimiter, async (ctx) => {
  const { page, direction } = attackHistoryQuery.parse(ctx.query);
  ctx.body = await launcherAttackHistory(ctx.authUser.userid, direction, page);
});
website.get("/profiles/:id", websiteAuth, publicReadLimiter, async (ctx) => {
  const profile = await launcherPlayerProfile(ctx.authUser, playerId.parse(ctx.params.id));
  if (!profile) fail(Status.NOT_FOUND, "Perfil indisponível.");
  ctx.body = profile;
});
website.get("/news", websiteAuth, publicReadLimiter, async (ctx) => {
  ctx.body = await launcherNews();
});

website.get("/fan-quest", websiteAuth, publicReadLimiter, async (ctx) => {
  ctx.body = await fanQuestStatus(ctx.authUser.userid);
});

website.put("/fan-quest", sameOrigin, websiteAuth, changeCredentialsLimiter, async (ctx) => {
  const { handle } = fanQuestRequestSchema.parse(ctx.request.body);
  ctx.body = await requestFanQuest(ctx.authUser.userid, handle);
});

website.get("/moderation/fan-quest", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await pendingFanQuests(rankingPage.parse(ctx.query.page));
});

website.post("/moderation/fan-quest/:id/approve", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  const { code } = fanQuestApprovalSchema.parse(ctx.request.body);
  await approveFanQuest(ctx.authUser.userid, playerId.parse(ctx.params.id), code);
  ctx.body = { ok: true };
});

website.get("/moderation/news", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationNews(rankingPage.parse(ctx.query.page));
});
website.get("/moderation/launcher-carousel", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await launcherCarousel(true);
});
website.get("/moderation/launcher-carousel/:slot/image", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await launcherCarouselImage(carouselSlotSchema.parse(ctx.params.slot), carouselRevisionSchema.parse(ctx.query.revision), true);
});
website.put("/moderation/launcher-carousel/:slot", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = await updateCarouselSlot(ctx.authUser.userid, carouselSlotSchema.parse(ctx.params.slot), carouselUpdateSchema.parse(ctx.request.body));
});

website.post("/moderation/news", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = await createNewsDraft(ctx.authUser.userid, newsDraftSchema.parse(ctx.request.body));
  ctx.status = Status.CREATED;
});

website.patch("/moderation/news/:id", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = await changeNewsArticle(ctx.authUser.userid, z.uuid().parse(ctx.params.id), newsChangeSchema.parse(ctx.request.body));
});

website.get("/moderation/database", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationDatabaseOverview();
});

registerInfrastructureRoutes(website, websiteAuth);

website.get("/moderation/database/yards", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationYards(rankingPage.parse(ctx.query.page));
});

website.get("/moderation/database/gifts", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationGifts(rankingPage.parse(ctx.query.page));
});

website.get("/moderation/database/alliances", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  const table = moderationAllianceTable.parse(ctx.query.table);
  const page = rankingPage.parse(ctx.query.page);
  const search = z.string().trim().max(60).default("").parse(ctx.query.search);
  ctx.body = await moderationAlliances(table, page, search);
});

website.get("/moderation/events", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationEvents();
});

website.patch("/moderation/events", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  await updateModerationEventSettings(ctx.authUser.userid, updateEventSettingsSchema.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.get("/moderation/shiny", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await moderationShiny(ctx.authUser.userid);
});

website.patch("/moderation/shiny/signup", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  await updateSignupPromotion(ctx.authUser.userid, signupPromotionSchema.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.patch("/moderation/shiny/monthly", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  await updateMonthlyShiny(ctx.authUser.userid, monthlyShinySchema.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.get("/moderation/referrals", websiteAuth, moderatorOnly, publicReadLimiter, async (ctx) => {
  ctx.body = await getReferralManagement(rankingPage.parse(ctx.query.page));
});

website.patch("/moderation/referrals", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  await updateReferralSettings(ctx.authUser.userid, referralSettingsSchema.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.post("/moderation/shiny/distributions", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = await previewShinyDistribution(ctx.authUser.userid, shinyDistributionSchema.parse(ctx.request.body));
});

website.post("/moderation/shiny/distributions/:id/apply", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = await applyShinyDistribution(ctx.authUser.userid, z.uuid().parse(ctx.params.id));
});

website.get("/players", websiteAuth, moderatorOnly, async (ctx) => {
  const input = playersQuery.safeParse(ctx.query);
  if (!input.success) fail(Status.BAD_REQUEST, "Filtro ou página inválida.");
  const { search, page, status } = input.data;
  // Older launchers use "active" for every non-archived account.
  const where: FilterQuery<User> = status === "banned" ? { banned: true }
    : { archived_at: status === "archived" ? { $ne: null } : null };
  if (status === "available") where.banned = false;
  if (search) {
    const pattern = "%" + search.replace(/[\\%_]/g, "\\$&") + "%";
    where.$or = [{ username: { $ilike: pattern } }, { email: { $ilike: pattern } }];
    const id = search.replace(/^#/, "");
    if (/^\d+$/.test(id) && Number(id) > 0 && Number(id) <= MAX_CREDITS) where.$or.push({ userid: Number(id) });
  }

  const [players, total] = await postgres.em.findAndCount(User, where, {
    fields: ["userid", "username", "email", "server_role", "can_manage_roles", "banned", "banned_at", "ban_reason", "shiny_locked", "archived_at", "save.credits"],
    populate: ["save"],
    orderBy: { userid: "ASC" },
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  ctx.body = {
    players: players.map((player) => ({
      id: player.userid,
      username: player.username,
      email: player.email,
      role: player.server_role,
      roleProtected: canManageRoles(ctx.authUser) && player.can_manage_roles,
      banned: player.banned,
      bannedAt: player.banned ? player.banned_at ?? null : null,
      banReason: player.banned ? player.ban_reason ?? null : null,
      archived: Boolean(player.archived_at),
      banProtected: player.server_role === ServerRole.MODERATOR || player.can_manage_roles,
      shinyLocked: player.shiny_locked,
      credits: player.save?.credits ?? null,
    })),
    total, page, pageSize: PAGE_SIZE,
  };
});

website.patch("/players/:id/ban", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  await changePlayerBan(ctx.authUser.userid, playerId.parse(ctx.params.id), playerBanSchema.parse(ctx.request.body));
  ctx.status = Status.NO_CONTENT;
});

website.post("/players/:id/disconnect-game", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  ctx.body = { disconnected: await disconnectPlayerGameSession(ctx.authUser.userid, playerId.parse(ctx.params.id)) };
});

website.patch("/players/:id/role", sameOrigin, websiteAuth, async (ctx) => {
  const actor = ctx.authUser.userid;
  if (!canManageRoles(ctx.authUser)) fail(Status.FORBIDDEN, "Sua conta não pode alterar papéis.");
  const id = playerId.safeParse(ctx.params.id);
  if (!id.success) fail(Status.BAD_REQUEST, "Jogador inválido.");
  if (actor === id.data) fail(Status.FORBIDDEN, "O papel da própria conta é protegido.");
  const { role, expectedRole } = changeRole.parse(ctx.request.body);

  const previousRole = await postgres.em.transactional(async (em) => {
    const actorRecord = await em.findOne(User, { userid: actor }, { lockMode: LockMode.PESSIMISTIC_READ, refresh: true });
    if (!actorRecord || actorRecord.banned || actorRecord.archived_at || !canManageRoles(actorRecord))
      fail(Status.FORBIDDEN, "Sua conta não pode alterar papéis.");
    const player = await em.findOne(User, { userid: id.data, can_manage_roles: false }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    if (!player && await em.count(User, { userid: id.data, can_manage_roles: true }))
      fail(Status.FORBIDDEN, "O papel desta conta é protegido.");
    if (!player || player.archived_at) fail(Status.NOT_FOUND, "Jogador não encontrado.");
    if (player.banned) fail(Status.CONFLICT, "O jogador está banido.");
    if (player.server_role === role) return null;
    if (player.server_role !== expectedRole) fail(Status.CONFLICT, "O papel mudou. Atualize a lista e tente novamente.");
    player.server_role = role;
    return expectedRole;
  });
  if (previousRole !== null) {
    logger.info("Player role changed by {actorId} for {playerId}: {previousRole} -> {role}", {
      actorId: actor, playerId: id.data, previousRole, role,
    });
  }
  ctx.status = Status.NO_CONTENT;
});

website.patch("/players/:id/shiny", sameOrigin, websiteAuth, moderatorOnly, async (ctx) => {
  const id = playerId.safeParse(ctx.params.id);
  const input = adjustShiny.safeParse(ctx.request.body);
  if (!id.success || !input.success) fail(Status.BAD_REQUEST, "Informe uma quantidade inteira e válida de Shiny.");
  const actor = ctx.authUser.userid;
  const { delta, operationId } = input.data;
  ctx.body = await postgres.em.transactional(async (em) => {
    const player = await em.findOne(User, { userid: id.data }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    if (!player || player.archived_at) fail(Status.NOT_FOUND, "Jogador não encontrado.");
    const key = [actor, player.userid, operationId];
    const [previous] = await em.execute<{ delta: number; balance: number }[]>(
      "SELECT delta, balance FROM bym.shiny_adjustment WHERE actor_id = ? AND player_id = ? AND operation_id = ?", key,
    );
    if (previous) {
      if (previous.delta !== delta) fail(Status.CONFLICT, "Esta operação já foi usada com outra quantidade.");
      return { credits: previous.balance };
    }
    if (!player.save) fail(Status.CONFLICT, "O jogador precisa criar o quintal antes de receber Shiny.");
    const save = await em.findOne(Save, {
      basesaveid: player.save.basesaveid, saveuserid: player.userid, type: BaseType.MAIN,
    }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    if (!save) fail(Status.CONFLICT, "Quintal principal indisponível.");
    const balance = save.credits + delta;
    if (balance < 0 || balance > MAX_CREDITS) fail(Status.CONFLICT, "O ajuste ultrapassa o limite do saldo.");
    save.credits = balance;
    await em.execute(
      "INSERT INTO bym.shiny_adjustment (actor_id, player_id, operation_id, delta, balance) VALUES (?, ?, ?, ?, ?)",
      [...key, delta, balance], "run",
    );
    return { credits: balance };
  });
});

async function changeArchivedState(ctx: Context, archived: boolean) {
  const id = playerId.safeParse(ctx.params.id);
  if (!id.success) fail(Status.BAD_REQUEST, "Jogador inválido.");
  const changed = await postgres.em.transactional(async (em) => {
    const player = await em.findOne(User, { userid: id.data }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    if (!player) fail(Status.NOT_FOUND, "Jogador não encontrado.");
    if (player.server_role === ServerRole.MODERATOR) fail(Status.FORBIDDEN, "Contas de moderação são protegidas.");
    if (Boolean(player.archived_at) === archived) return false;
    player.archived_at = archived ? new Date() : null;
    if (archived) player.website_session_version++;
    return true;
  });
  if (archived) clients.get(id.data)?.ws.close();
  if (changed) {
    logger.info("Player archive status changed by {actorId} for {playerId}: {archived}", {
      actorId: ctx.authUser.userid, playerId: id.data, archived,
    });
  }
  ctx.status = Status.NO_CONTENT;
}

website.delete("/players/:id", sameOrigin, websiteAuth, moderatorOnly, (ctx) => changeArchivedState(ctx, true));
website.post("/players/:id/restore", sameOrigin, websiteAuth, moderatorOnly, (ctx) => changeArchivedState(ctx, false));

export default website;
