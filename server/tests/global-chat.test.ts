import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { ServerWebSocket } from "bun";
import { GLOBAL_CHAT_CHANNEL } from "../src/config/ChatConfig.js";
import type { SocketData } from "../src/chat/chatState.js";
import type { ServerMessage } from "../src/chat/chatProtocol.js";

const historyLists = new Map<string, string[]>();
mock.module("../src/server.js", () => ({
  postgres: {},
  redis: {
    lrange: async (key: string, start: number, end: number) => historyLists.get(key)?.slice(start, end + 1) ?? [],
    lpush: async (key: string, entry: string) => historyLists.set(key, [entry, ...(historyLists.get(key) ?? [])]),
    ltrim: async (key: string, start: number, end: number) => historyLists.set(key, historyLists.get(key)!.slice(start, end + 1)),
    expire: async () => true,
    publish: async (channel: string, payload: string) => transport.fanOut(channel, payload),
  },
}));

const transport = await import("../src/chat/chatTransport.js");
const { handleClose, handleMessage } = await import("../src/chat/chatGateway.js");
const { channelMembers, clients } = await import("../src/chat/chatState.js");
const { ServerMessageType } = await import("../src/chat/chatProtocol.js");

beforeEach(() => {
  spyOn(transport, "subscribeToChannel").mockImplementation(() => {});
  spyOn(transport, "unsubscribeFromChannel").mockImplementation(() => {});
});

afterEach(() => {
  clients.clear();
  channelMembers.clear();
  historyLists.clear();
  mock.restore();
});

function player(userId: number, channel: string) {
  const displayName = `Player ${userId}`;
  const received: ServerMessage[] = [];
  const ws = {
    data: { userId, displayName, lastMsgAt: 0 },
    send: (packet: string) => received.push(JSON.parse(packet)),
  } as unknown as ServerWebSocket<SocketData>;
  clients.set(userId, {
    ws, userId, displayName, username: displayName, picSquare: null, channels: new Map(), lastMsgAt: 0,
  });

  return {
    join: () => handleMessage(ws, JSON.stringify({ type: "join", channel })),
    leave: () => handleMessage(ws, JSON.stringify({ type: "leave", channel })),
    say: (message: string) => handleMessage(ws, JSON.stringify({ type: "say", channel, message })),
    close: () => handleClose(ws),
    received,
  };
}

test("public messages reach players across the world maps and Inferno", async () => {
  const surface = player(1, "chat:mr1-global");
  const mapTwo = player(2, "chat:mr2-global");
  const mapThree = player(3, "chat:mr3-global");
  const inferno = player(4, "chat:inferno-global");
  const current = player(5, GLOBAL_CHAT_CHANNEL);
  const players = [surface, mapTwo, mapThree, inferno, current];
  for (const member of players) await member.join();

  const bodies = ["Olá da superfície!", "Olá do Inferno!"];
  await surface.say(bodies[0]);
  await inferno.say(bodies[1]);

  for (const member of players) {
    expect(member.received.filter((packet) => packet.type === ServerMessageType.Message)
      .map((packet) => [packet.userId, packet.body])).toEqual([[1, bodies[0]], [4, bodies[1]]]);
  }

  await mapTwo.leave();
  mapThree.close();
  await current.say("Mais uma mensagem");
  expect(channelMembers.get(GLOBAL_CHAT_CHANNEL)).toEqual(new Set([1, 4, 5]));
  for (const member of [mapTwo, mapThree]) {
    expect(member.received.filter((packet) => packet.type === ServerMessageType.Message)).toHaveLength(2);
  }
});

test("the public history combines previous map rooms with new global messages", async () => {
  const bodies = ["Mapa 1", "Inferno", "Mapa 3"];
  const channels = ["chat:mr1-global", "chat:inferno-global", "chat:mr3-global"];
  for (const [index, channel] of channels.entries()) {
    const body = bodies[index];
    historyLists.set(`history:${channel}`, [JSON.stringify({
      body, ts: index + 1, userId: index + 1, displayName: "Player", picSquare: null, allianceImage: null,
    })]);
  }

  const sender = player(4, GLOBAL_CHAT_CHANNEL);
  await sender.join();
  await sender.say("Chat global");

  const returning = player(5, "chat:mr2-global");
  await returning.join();
  const joined = returning.received.find((packet) => packet.type === ServerMessageType.Joined);
  expect(joined?.channel).toBe("chat:mr2-global");
  expect(joined?.history.map((entry) => entry.body)).toEqual([...bodies, "Chat global"]);
});
