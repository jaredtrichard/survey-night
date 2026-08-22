/**
 * One house for Survey Night. TV, host, and team phones join the same
 * default game. A fixed backend topic is never shown as a room code.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightRoom = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HOUSE = "house";
  const ROLES = ["host", "tv", "team", "left", "right"];
  const TEAMS = ["left", "right"];
  const TOPIC_ROOT = "survey-night/jaredtrichard/v1";
  const HOST_TTL_MS = 8000;
  const HOST_CLAIM_WAIT_MS = 2000;
  const ENVELOPE_VERSION = 1;

  function isHouse(room) {
    return String(room || "").toLowerCase() === HOUSE;
  }

  function parseJoin(search) {
    const q = new URLSearchParams(typeof search === "string" ? search : "");
    const roleRaw = String(q.get("role") || q.get("view") || "").toLowerCase();
    const role = ROLES.includes(roleRaw) ? roleRaw : "";
    return {
      room: HOUSE,
      role: role || "",
      team: null,
    };
  }

  function joinPath(page) {
    return String(page || "");
  }

  function sharePages() {
    return {
      host: joinPath("host.html"),
      team: joinPath("buzzer.html"),
    };
  }

  function absoluteShareUrls(baseHref) {
    const pages = sharePages();
    function abs(page) {
      try {
        return new URL(page, baseHref).href;
      } catch (err) {
        return page;
      }
    }
    return {
      host: abs(pages.host),
      team: abs(pages.team),
    };
  }

  function advertisedShare(origin) {
    const base = String(origin || "").replace(/\/+$/, "") + "/";
    return absoluteShareUrls(base);
  }

  function isPublicPagesHref(href) {
    return /github\.io/i.test(String(href || ""));
  }

  function shareUrlsForDisplay(pageHref, advertised) {
    if (advertised && advertised.host && advertised.team) {
      return { host: advertised.host, team: advertised.team };
    }
    if (advertised && advertised.origin) {
      return advertisedShare(advertised.origin);
    }
    if (isPublicPagesHref(pageHref)) {
      return { host: "", team: "" };
    }
    return absoluteShareUrls(pageHref);
  }

  function isLanIPv4(address) {
    const ip = String(address || "");
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(ip)) return true;
    return /^172\.(1[6-9]|2[0-9]|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(ip);
  }

  function pickLanAddress(nics) {
    const found = [];
    const list = nics || {};
    Object.keys(list).forEach(function (name) {
      (list[name] || []).forEach(function (info) {
        if (!info || info.internal) return;
        if (info.family !== "IPv4" && info.family !== 4) return;
        if (info.address) found.push(info.address);
      });
    });
    const preferred = found.find(isLanIPv4);
    return preferred || found[0] || "127.0.0.1";
  }

  function lanOrigin(address, port) {
    return "http://" + address + ":" + Number(port || 8787);
  }

  function topics() {
    return {
      state: TOPIC_ROOT + "/" + HOUSE + "/state",
      action: TOPIC_ROOT + "/" + HOUSE + "/action",
    };
  }

  function teamLabel(team) {
    return team === "right" ? "Team 2" : "Team 1";
  }

  function authorizeAction(role, action) {
    const type = action && action.type;
    if (!type) return { ok: false, reason: "Missing action." };
    if (type === "NEW_NIGHT") {
      return role === "tv"
        ? { ok: true }
        : { ok: false, reason: "Only the TV starts a new night." };
    }

    if (role === "host") return { ok: true };

    if (type === "CLAIM_SEAT") {
      return role === "team" || role === "left" || role === "right"
        ? { ok: true }
        : { ok: false, reason: "Only a team phone can claim a seat." };
    }

    if (type === "BUZZ") {
      const team = action.payload && action.payload.team;
      if (team !== "left" && team !== "right") {
        return { ok: false, reason: "Unknown team." };
      }
      if (role === "tv") return { ok: true };
      if (role === "left") {
        return team === "left" ? { ok: true } : { ok: false, reason: "This phone buzzes team 1." };
      }
      if (role === "right") {
        return team === "right" ? { ok: true } : { ok: false, reason: "This phone buzzes team 2." };
      }
      return { ok: false, reason: "Cannot buzz." };
    }

    if (type === "RENAME") {
      const payload = (action && action.payload) || {};
      if (role === "left") {
        if (payload.rightName) {
          return { ok: false, reason: "This phone can only name team 1." };
        }
        return payload.leftName ? { ok: true } : { ok: false, reason: "Missing team 1 name." };
      }
      if (role === "right") {
        if (payload.leftName) {
          return { ok: false, reason: "This phone can only name team 2." };
        }
        return payload.rightName ? { ok: true } : { ok: false, reason: "Missing team 2 name." };
      }
      return { ok: false, reason: "Only a team phone or the host can rename." };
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

  function isExpiredClaim(claim, now, ttl) {
    if (!claim || !claim.id || typeof claim.at !== "number") return true;
    return now - claim.at > (ttl == null ? HOST_TTL_MS : ttl);
  }

  function liveSeat(seat, now, ttl) {
    return !!(seat && seat.id && !isExpiredClaim(seat, now, ttl));
  }

  function reclaimSeats(seats, now, ttl) {
    const next = normalizeSeats(seats);
    if (!liveSeat(next.left, now, ttl)) next.left = null;
    if (!liveSeat(next.right, now, ttl)) next.right = null;
    return next;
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

  function seatForClient(seats, clientId, now, ttl) {
    if (!clientId) return null;
    const next = normalizeSeats(seats);
    if (liveSeat(next.left, now, ttl) && next.left.id === clientId) return "left";
    if (liveSeat(next.right, now, ttl) && next.right.id === clientId) return "right";
    return null;
  }

  function isOpenSeat(seat, clientId, now, ttl) {
    if (!seat || !seat.id) return true;
    if (seat.id === clientId) return true;
    return isExpiredClaim(seat, now, ttl);
  }

  function assignSeat(seats, clientId, now, ttl, prefer) {
    const next = reclaimSeats(seats, now, ttl);
    if (!clientId) return { seats: next, team: null, reason: "Missing client." };

    const already = seatForClient(next, clientId, now, ttl);
    if (already) {
      return { seats: bindSeat(next, already, clientId, now, ttl), team: already };
    }

    const wanted = prefer === "left" || prefer === "right" ? prefer : null;
    if (wanted && isOpenSeat(next[wanted], clientId, now, ttl)) {
      return { seats: bindSeat(next, wanted, clientId, now, ttl), team: wanted };
    }

    if (isOpenSeat(next.left, clientId, now, ttl)) {
      return { seats: bindSeat(next, "left", clientId, now, ttl), team: "left" };
    }
    if (isOpenSeat(next.right, clientId, now, ttl)) {
      return { seats: bindSeat(next, "right", clientId, now, ttl), team: "right" };
    }
    return { seats: next, team: null, reason: "Both teams are already seated." };
  }

  function seatedRole(envelope, seats, now, ttl) {
    const role = envelope && envelope.role;
    if (role === "left" || role === "right") return role;
    if (role === "team") return seatForClient(seats, envelope.clientId, now, ttl);
    return role || "";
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

    if (role === "team" || role === "left" || role === "right") {
      if (envelope.action.type === "CLAIM_SEAT") {
        return authorizeAction("team", envelope.action);
      }
      const team = seatedRole(envelope, roomSeats, now, ttl);
      if (team !== "left" && team !== "right") {
        return { ok: false, reason: "This phone is not seated." };
      }
      if (role === "left" || role === "right") {
        const seat = normalizeSeats(roomSeats)[role];
        if (seat && !isExpiredClaim(seat, now, ttl) && seat.id !== clientId) {
          return { ok: false, reason: "That team phone is already claimed." };
        }
      } else if (seatForClient(roomSeats, clientId, now, ttl) !== team) {
        return { ok: false, reason: "This phone is not seated." };
      }
      return authorizeAction(team, envelope.action);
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

  function adoptForNight(incoming, current, incomingNight, currentNight) {
    if (incomingNight && currentNight && incomingNight !== currentNight) {
      return incoming == null ? { phase: "idle", version: 0 } : incoming;
    }
    return preferLiveGame(incoming, current);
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
      room: HOUSE,
      role: src.role || "",
      clientId: src.clientId || "",
      at: typeof src.at === "number" ? src.at : Date.now(),
      action: src.action || null,
      game: src.game || null,
      settings: src.settings || null,
      hostClaim: src.hostClaim || null,
      seats: src.seats ? normalizeSeats(src.seats) : null,
      nightId: typeof src.nightId === "number" ? src.nightId : 0,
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
    if (!isHouse(data.room)) return null;
    return makeEnvelope(data);
  }

  function sameRoom(envelope) {
    return !!(envelope && isHouse(envelope.room));
  }

  return {
    HOUSE,
    ROLES,
    TEAMS,
    TOPIC_ROOT,
    HOST_TTL_MS,
    HOST_CLAIM_WAIT_MS,
    ENVELOPE_VERSION,
    isHouse,
    parseJoin,
    joinPath,
    sharePages,
    absoluteShareUrls,
    advertisedShare,
    isPublicPagesHref,
    shareUrlsForDisplay,
    isLanIPv4,
    pickLanAddress,
    lanOrigin,
    topics,
    teamLabel,
    authorizeAction,
    authorizeEnvelope,
    emptySeats,
    normalizeSeats,
    bindSeat,
    liveSeat,
    reclaimSeats,
    seatForClient,
    assignSeat,
    isLiveGame,
    shouldRetainPublish,
    preferLiveGame,
    adoptForNight,
    decideHostClaim,
    isExpiredClaim,
    tryClaimHost,
    winsHostClaim,
    makeEnvelope,
    parseEnvelope,
    sameRoom,
  };
});
