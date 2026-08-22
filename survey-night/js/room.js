/**
 * Room codes, join URLs, and who may send which live actions.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightRoom = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4,6}$/;
  const ROLES = ["host", "tv", "left", "right"];
  const TOPIC_ROOT = "survey-night/jaredtrichard/v1";
  const HOST_TTL_MS = 8000;
  const HOST_CLAIM_WAIT_MS = 2000;
  const ENVELOPE_VERSION = 1;

  function normalizeRoomCode(raw) {
    return String(raw || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .replace(/[I1]/g, "L")
      .replace(/[O0]/g, "");
  }

  function isValidRoomCode(code) {
    return CODE_RE.test(String(code || ""));
  }

  function randomRoomCode(rng) {
    const roll = typeof rng === "function" ? rng : Math.random;
    let out = "";
    for (let i = 0; i < 4; i++) {
      out += ALPHABET[Math.floor(roll() * ALPHABET.length)];
    }
    return out;
  }

  function parseJoin(search) {
    const q = new URLSearchParams(typeof search === "string" ? search : "");
    const room = normalizeRoomCode(q.get("room"));
    const teamRaw = String(q.get("team") || "").toLowerCase();
    const roleRaw = String(q.get("role") || q.get("view") || "").toLowerCase();
    let team = null;
    if (teamRaw === "left" || teamRaw === "right") team = teamRaw;
    let role = ROLES.includes(roleRaw) ? roleRaw : "";
    if (!role && team) role = team;
    return {
      room: isValidRoomCode(room) ? room : "",
      role: role || "",
      team,
    };
  }

  function joinSearch(room, extras) {
    const code = normalizeRoomCode(room);
    const q = new URLSearchParams();
    if (isValidRoomCode(code)) q.set("room", code);
    const extra = extras || {};
    if (extra.role) q.set("role", extra.role);
    if (extra.team) q.set("team", extra.team);
    const text = q.toString();
    return text ? "?" + text : "";
  }

  function joinPath(page, room, extras) {
    return page + joinSearch(room, extras);
  }

  function topics(room) {
    const code = normalizeRoomCode(room);
    const base = TOPIC_ROOT + "/" + code;
    return {
      state: base + "/state",
      action: base + "/action",
    };
  }

  function authorizeAction(role, action) {
    const type = action && action.type;
    if (!type) return { ok: false, reason: "Missing action." };
    if (role === "host") return { ok: true };

    if (type === "BUZZ") {
      const team = action.payload && action.payload.team;
      if (team !== "left" && team !== "right") {
        return { ok: false, reason: "Unknown team." };
      }
      if (role === "tv") return { ok: true };
      if (role === "left") {
        return team === "left"
          ? { ok: true }
          : { ok: false, reason: "Left phone buzzes the left family." };
      }
      if (role === "right") {
        return team === "right"
          ? { ok: true }
          : { ok: false, reason: "Right phone buzzes the right family." };
      }
      return { ok: false, reason: "Cannot buzz." };
    }

    if (type === "RENAME") {
      const payload = (action && action.payload) || {};
      if (role === "left") {
        if (payload.rightName) {
          return { ok: false, reason: "Left phone can only name the left family." };
        }
        return payload.leftName
          ? { ok: true }
          : { ok: false, reason: "Missing left family name." };
      }
      if (role === "right") {
        if (payload.leftName) {
          return { ok: false, reason: "Right phone can only name the right family." };
        }
        return payload.rightName
          ? { ok: true }
          : { ok: false, reason: "Missing right family name." };
      }
      return { ok: false, reason: "Only a family phone or the host can rename." };
    }

    return { ok: false, reason: "Only the host can do that." };
  }

  function emptySeats() {
    return { left: null, right: null };
  }

  function normalizeSeats(raw) {
    const seats = emptySeats();
    if (!raw || typeof raw !== "object") return seats;
    if (raw.left && raw.left.id) seats.left = raw.left;
    if (raw.right && raw.right.id) seats.right = raw.right;
    return seats;
  }

  function bindSeat(seats, role, clientId, now, ttl) {
    const next = normalizeSeats(seats);
    if ((role !== "left" && role !== "right") || !clientId) return next;
    const current = next[role];
    if (current && !isExpiredClaim(current, now, ttl) && current.id !== clientId) {
      return next;
    }
    next[role] = {
      id: clientId,
      at: now,
      since: current && current.id === clientId ? current.since || current.at || now : now,
    };
    return next;
  }

  function authorizeEnvelope(envelope, seats, now, ttl) {
    if (!envelope || !envelope.action) return { ok: false, reason: "Missing action." };
    const role = envelope.role;
    const clientId = envelope.clientId;
    if (!clientId) return { ok: false, reason: "Missing client." };

    const roomSeats = seats || {};
    const hostClaim = roomSeats.host || roomSeats.hostClaim || null;

    if (role === "host") {
      if (!hostClaim || hostClaim.id !== clientId) {
        return { ok: false, reason: "Spoofed host role." };
      }
      if (isExpiredClaim(hostClaim, now, ttl)) {
        return { ok: false, reason: "Host claim expired." };
      }
      return authorizeAction("host", envelope.action);
    }

    if (role === "left" || role === "right") {
      const seat = normalizeSeats(roomSeats)[role];
      if (seat && !isExpiredClaim(seat, now, ttl) && seat.id !== clientId) {
        return { ok: false, reason: "That family phone is already claimed." };
      }
      return authorizeAction(role, envelope.action);
    }

    if (role === "tv") return authorizeAction("tv", envelope.action);
    return { ok: false, reason: "Unknown role." };
  }

  function isLiveGame(game) {
    return !!(game && game.phase && game.phase !== "idle");
  }

  function shouldRetainPublish(outgoingGame, seenGame) {
    if (!outgoingGame) return false;
    if (!isLiveGame(seenGame)) return true;
    if (isLiveGame(outgoingGame)) return true;
    return (outgoingGame.version || 0) > (seenGame.version || 0);
  }

  function preferLiveGame(incoming, current) {
    if (isLiveGame(current) && !isLiveGame(incoming)) return current;
    if (incoming == null) return current || null;
    return incoming;
  }

  function decideHostClaim(input) {
    const opts = input || {};
    const now = typeof opts.now === "number" ? opts.now : 0;
    const ttl = opts.ttl == null ? HOST_TTL_MS : opts.ttl;
    const clientId = opts.clientId || "";
    const seenClaim = opts.seenClaim || null;
    const seenGame = opts.seenGame || null;
    const ourClaim = opts.ourClaim || null;
    const holdingHost = !!opts.holdingHost;
    const receivedSnapshot = !!opts.receivedSnapshot;
    const waitElapsed = !!opts.waitElapsed;
    const otherLive =
      !!(seenClaim && seenClaim.id && seenClaim.id !== clientId && !isExpiredClaim(seenClaim, now, ttl));

    if (otherLive) {
      const weWin = !!(ourClaim && winsHostClaim(ourClaim, seenClaim, now, ttl));
      if (weWin) {
        return { action: holdingHost ? "keep" : "claim", adoptGame: isLiveGame(seenGame) };
      }
      return { action: "yield" };
    }
    if (holdingHost) return { action: "keep" };
    if (!receivedSnapshot && !waitElapsed) return { action: "wait" };
    if (isLiveGame(seenGame)) return { action: "claim", adoptGame: true };
    if (receivedSnapshot || waitElapsed) return { action: "claim", adoptGame: false };
    return { action: "wait" };
  }

  function isExpiredClaim(claim, now, ttl) {
    if (!claim || !claim.id || typeof claim.at !== "number") return true;
    return now - claim.at > (ttl == null ? HOST_TTL_MS : ttl);
  }

  function tryClaimHost(existing, clientId, now, ttl) {
    if (!clientId) return { claimed: false, claim: existing || null };
    if (existing && existing.id === clientId && !isExpiredClaim(existing, now, ttl)) {
      return {
        claimed: true,
        claim: { id: clientId, at: now, since: existing.since || existing.at || now },
      };
    }
    if (!existing || isExpiredClaim(existing, now, ttl)) {
      return { claimed: true, claim: { id: clientId, at: now, since: now } };
    }
    return { claimed: false, claim: existing };
  }

  function winsHostClaim(ours, theirs, now, ttl) {
    if (!ours || !ours.id) return false;
    if (!theirs || isExpiredClaim(theirs, now, ttl)) return true;
    if (isExpiredClaim(ours, now, ttl)) return false;
    if (ours.id === theirs.id) return true;
    const ourSince = ours.since || ours.at;
    const theirSince = theirs.since || theirs.at;
    if (ourSince !== theirSince) return ourSince < theirSince;
    return String(ours.id) < String(theirs.id);
  }

  function makeEnvelope(fields) {
    const src = fields || {};
    return {
      v: ENVELOPE_VERSION,
      kind: src.kind,
      room: normalizeRoomCode(src.room),
      role: src.role || "",
      clientId: src.clientId || "",
      at: typeof src.at === "number" ? src.at : Date.now(),
      action: src.action || null,
      game: src.game || null,
      settings: src.settings || null,
      hostClaim: src.hostClaim || null,
      seats: src.seats ? normalizeSeats(src.seats) : null,
    };
  }

  function parseEnvelope(raw) {
    let data = raw;
    if (typeof raw === "string") {
      try {
        data = JSON.parse(raw);
      } catch (err) {
        return null;
      }
    }
    if (!data || data.v !== ENVELOPE_VERSION) return null;
    if (data.kind !== "state" && data.kind !== "action") return null;
    if (!isValidRoomCode(data.room)) return null;
    return makeEnvelope(data);
  }

  function sameRoom(envelope, room) {
    return !!(envelope && normalizeRoomCode(envelope.room) === normalizeRoomCode(room));
  }

  return {
    ALPHABET,
    ROLES,
    TOPIC_ROOT,
    HOST_TTL_MS,
    HOST_CLAIM_WAIT_MS,
    ENVELOPE_VERSION,
    normalizeRoomCode,
    isValidRoomCode,
    randomRoomCode,
    parseJoin,
    joinSearch,
    joinPath,
    topics,
    authorizeAction,
    authorizeEnvelope,
    emptySeats,
    normalizeSeats,
    bindSeat,
    isLiveGame,
    shouldRetainPublish,
    preferLiveGame,
    decideHostClaim,
    isExpiredClaim,
    tryClaimHost,
    winsHostClaim,
    makeEnvelope,
    parseEnvelope,
    sameRoom,
  };
});
