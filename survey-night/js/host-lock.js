/**
 * Single-host claim for Survey Night. First claimant is the only host.
 * Extra tabs stay out until this lock expires or the holder releases it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightHostLock = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LOCK_KEY = "survey-night-host-lock-v1";
  const TAB_KEY = "survey-night-host-tab-id";
  const TTL_MS = 8000;
  const BLOCKED_MESSAGE = "Another host is already running.";

  function isExpired(lock, now, ttl) {
    if (!lock || !lock.id || typeof lock.at !== "number") return true;
    return now - lock.at > (ttl == null ? TTL_MS : ttl);
  }

  function holdsLock(lock, tabId, now, ttl) {
    if (!tabId || isExpired(lock, now, ttl)) return false;
    return lock.id === tabId;
  }

  function tryClaim(existing, tabId, now, ttl) {
    if (!tabId) {
      return { claimed: false, lock: existing || null };
    }
    if (!existing || isExpired(existing, now, ttl) || existing.id === tabId) {
      return { claimed: true, lock: { id: tabId, at: now } };
    }
    return { claimed: false, lock: existing };
  }

  function release(existing, tabId, now, ttl) {
    if (holdsLock(existing, tabId, now, ttl)) return null;
    if (isExpired(existing, now, ttl)) return null;
    return existing || null;
  }

  return {
    LOCK_KEY,
    TAB_KEY,
    TTL_MS,
    BLOCKED_MESSAGE,
    isExpired,
    holdsLock,
    tryClaim,
    release,
  };
});
