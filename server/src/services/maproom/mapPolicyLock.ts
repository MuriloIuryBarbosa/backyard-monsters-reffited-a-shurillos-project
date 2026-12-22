import { postgres, redis } from "../../server.js";

// Game requests and token issuance take a shared transaction lock. Changing the
// active world layout takes the exclusive counterpart, so no stale request can
// write a yard while its territory is being parked or restored.
export const MAP_POLICY_LOCK = "96341, 3";
export const mapActivityKey = (userid: number) => `map-policy-active:${userid}`;
export const markMapActivity = (userid: number) => redis.setex(mapActivityKey(userid), 120, "1");

export const withMapPolicyReadLock = <T>(work: () => Promise<T>) =>
  postgres.em.transactional(async (em) => {
    await em.execute(`SELECT pg_advisory_xact_lock_shared(${MAP_POLICY_LOCK})`);
    return work();
  });
