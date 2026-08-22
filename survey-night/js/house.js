/**
 * In-memory house for Survey Night. The HDMI computer holds this.
 * Seats and the last live board live here so phones can sit and a
 * reloading host can adopt the in-progress game.
 */
(function (root, factory) {
  const api = factory(
    root.SurveyNightRoom || (typeof require === "function" ? require("./room.js") : null)
  );
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightHouse = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Room) {
  "use strict";

  function createHouse(initial) {
    const start = initial || {};
    let game = start.game || null;
    let seats = Room.normalizeSeats(start.seats);
    let hostClaim = start.hostClaim || null;
    let settings = start.settings || null;
    let nightId = typeof start.nightId === "number" && start.nightId > 0 ? start.nightId : 1;

    function at(now) {
      return typeof now === "number" ? now : Date.now();
    }

    function prune(now) {
      const t = at(now);
      seats = Room.reclaimSeats(seats, t, Room.HOST_TTL_MS);
      if (Room.isExpiredClaim(hostClaim, t, Room.HOST_TTL_MS)) hostClaim = null;
    }

    function snapshot(now) {
      prune(now);
      return Room.makeEnvelope({
        kind: "state",
        role: "house",
        clientId: "house",
        game: game,
        settings: settings,
        hostClaim: hostClaim,
        seats: seats,
        nightId: nightId,
      });
    }

    function newNight(now) {
      nightId += 1;
      game = null;
      seats = Room.emptySeats();
      hostClaim = null;
      return snapshot(now);
    }

    function seatAuth() {
      return {
        host: hostClaim,
        left: seats.left,
        right: seats.right,
      };
    }

    function claimSeat(clientId, prefer, now) {
      prune(now);
      const assigned = Room.assignSeat(seats, clientId, at(now), Room.HOST_TTL_MS, prefer);
      seats = assigned.seats;
      return assigned;
    }

    function applyAction(envelope, now) {
      prune(now);
      const t = at(now);
      const allowed = Room.authorizeEnvelope(envelope, seatAuth(), t, Room.HOST_TTL_MS);
      if (!allowed.ok) return { ok: false, reason: allowed.reason };
      if (envelope.action && envelope.action.type === "NEW_NIGHT") {
        return { ok: true, snapshot: newNight(t), newNight: true };
      }
      if (envelope.action && envelope.action.type === "CLAIM_SEAT") {
        const prefer = envelope.action.payload && envelope.action.payload.prefer;
        const assigned = claimSeat(envelope.clientId, prefer, t);
        return { ok: true, assigned: assigned, snapshot: snapshot(t) };
      }
      return { ok: true, relay: envelope, snapshot: snapshot(t) };
    }

    function acceptHostPublish(envelope, now) {
      prune(now);
      const t = at(now);
      const incoming = envelope && envelope.game;
      if (!incoming) return { accepted: false, reason: "Missing game.", snapshot: snapshot(t) };
      if (envelope.nightId !== nightId) {
        return { accepted: false, reason: "Stale night.", snapshot: snapshot(t) };
      }

      const claim = envelope.hostClaim;
      if (!claim || !claim.id || claim.id !== envelope.clientId) {
        return { accepted: false, reason: "Spoofed host.", snapshot: snapshot(t) };
      }
      if (
        hostClaim &&
        hostClaim.id !== claim.id &&
        !Room.isExpiredClaim(hostClaim, t, Room.HOST_TTL_MS) &&
        !Room.winsHostClaim(claim, hostClaim, t, Room.HOST_TTL_MS)
      ) {
        return { accepted: false, reason: "Another host holds the house.", snapshot: snapshot(t) };
      }

      if (!Room.shouldRetainPublish(incoming, game)) {
        return {
          accepted: false,
          reason: "Refuse idle wipe over live game.",
          snapshot: snapshot(t),
        };
      }

      game = incoming;
      hostClaim = {
        id: claim.id,
        at: t,
        since: claim.since || claim.at || t,
      };
      if (envelope.settings) settings = envelope.settings;
      if (envelope.seats) {
        const incomingSeats = Room.reclaimSeats(envelope.seats, t, Room.HOST_TTL_MS);
        seats = {
          left: incomingSeats.left || seats.left,
          right: incomingSeats.right || seats.right,
        };
      }
      return { accepted: true, snapshot: snapshot(t) };
    }

    return {
      snapshot,
      prune,
      claimSeat,
      applyAction,
      acceptHostPublish,
      newNight,
      nightId() {
        return nightId;
      },
    };
  }

  return { createHouse };
});
