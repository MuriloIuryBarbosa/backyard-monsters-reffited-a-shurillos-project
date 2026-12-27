import { beforeEach, expect, mock, test } from "bun:test";
import type { Thread } from "../src/database/models/thread.model.js";

let existingThread: Thread | null = null;
let latestThreads: Thread[] = [];
const findOne = mock(async () => existingThread);
const find = mock(async () => latestThreads);
const persist = mock(() => {});
const flush = mock(async () => {});

mock.module("../src/server.js", () => ({
  postgres: { em: { findOne, find, persist, flush } },
}));

const { findOrCreateThread } = await import("../src/services/mail/findOrCreateThread.js");

beforeEach(() => {
  existingThread = null;
  latestThreads = [];
  findOne.mockClear();
  find.mockClear();
  persist.mockClear();
  flush.mockClear();
});

test("a reset empty thread cannot be reused by a stale client", async () => {
  existingThread = { threadid: 27, userid: 3, targetid: 4, messagecount: 0 } as Thread;

  await expect(findOrCreateThread(27, 4, 3)).rejects.toMatchObject({ status: 404 });
});

test("an existing thread with messages remains available", async () => {
  existingThread = { threadid: 27, userid: 3, targetid: 4, messagecount: 2 } as Thread;

  await expect(findOrCreateThread(27, 4, 3)).resolves.toBe(existingThread);
});

test("new threads continue after retained tombstone IDs", async () => {
  latestThreads = [{ threadid: 27 } as Thread];

  const thread = await findOrCreateThread(0, 4, 3);

  expect(thread.threadid).toBe(28);
  expect(thread.messagecount).toBe(0);
  expect(persist).toHaveBeenCalledWith(thread);
  expect(flush).toHaveBeenCalledTimes(1);
});
