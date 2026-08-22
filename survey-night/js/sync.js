/**
 * Multi-device live sync for Survey Night.
 * The HDMI computer's local house is the source of truth.
 * Phones talk to that machine on the house Wi-Fi — not a public broker.
 * BroadcastChannel is only a same-browser extra.
 */
(function (root) {
  "use strict";

  const Room = root.SurveyNightRoom || (typeof require === "function" ? require("./room.js") : null);
  const CHANNEL = "survey-night-live";
  const STORAGE_KEY = "survey-night-state-v1";

  function housePaths() {
    return {
      events: "/house/events",
      action: "/house/action",
      state: "/house/state",
      snapshot: "/house/snapshot",
      newNight: "/house/new-night",
      lan: "/lan.json",
    };
  }

  function clientIdFor(role) {
    return (
      String(role || "seat") +
      "-" +
      Math.random().toString(36).slice(2, 8) +
      "-" +
      Date.now().toString(36)
    );
  }

  function createLocalMirror(onState) {
    let channel = null;
    try {
      channel = new BroadcastChannel(CHANNEL);
    } catch (err) {
      channel = null;
    }
    if (channel) {
      channel.onmessage = function (event) {
        if (event.data && onState) onState(event.data, "channel");
      };
    }
    return {
      publish(state) {
        if (channel) {
          try {
            channel.postMessage(state);
          } catch (err) {
            /* ignore */
          }
        }
      },
      close() {
        if (channel) channel.close();
      },
    };
  }

  function postJson(path, body) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
      .then(function (res) {
        return res.json().catch(function () {
          return null;
        });
      })
      .catch(function () {
        return null;
      });
  }

  function getJson(path) {
    if (typeof fetch !== "function") return Promise.resolve(null);
    return fetch(path, { cache: "no-store" })
      .then(function (res) {
        if (!res.ok) return null;
        return res.json();
      })
      .catch(function () {
        return null;
      });
  }

  function createRoomSync(options) {
    const opts = options || {};
    const room = Room.HOUSE;
    const role = opts.role || "tv";
    const clientId = opts.clientId || clientIdFor(role);
    const onState = opts.onState;
    const onAction = opts.onAction;
    const onStatus = opts.onStatus;
    const paths = housePaths();
    let status = "connecting";
    let stream = null;
    let closed = false;
    const local = createLocalMirror(function (envelope) {
      if (!Room.sameRoom(envelope)) return;
      deliver(envelope, "channel");
    });

    function setStatus(next) {
      status = next;
      if (onStatus) onStatus(status);
    }

    function deliver(envelope, source) {
      if (!envelope || !Room.sameRoom(envelope)) return;
      if (envelope.kind === "state" && onState) onState(envelope, source);
      if (envelope.kind === "action" && onAction) {
        if (envelope.clientId === clientId) return;
        onAction(envelope, source);
      }
    }

    function publishEnvelope(envelope) {
      const packed = Room.makeEnvelope(envelope);
      local.publish(packed);
      if (closed) return false;
      const path = packed.kind === "state" ? paths.state : paths.action;
      postJson(path, packed).then(function (result) {
        if (!result) return;
        if (result.snapshot) deliver(result.snapshot, "house");
      });
      return true;
    }

    function pullSnapshot() {
      getJson(paths.snapshot).then(function (envelope) {
        const parsed = Room.parseEnvelope(envelope);
        if (parsed) deliver(parsed, "house");
      });
    }

    function startStream() {
      if (closed) return;
      if (typeof EventSource === "undefined") {
        pullSnapshot();
        setStatus("error");
        return;
      }
      try {
        stream = new EventSource(
          paths.events +
            "?role=" +
            encodeURIComponent(role) +
            "&clientId=" +
            encodeURIComponent(clientId)
        );
      } catch (err) {
        setStatus("error");
        return;
      }
      stream.onopen = function () {
        setStatus("live");
      };
      stream.onmessage = function (event) {
        const envelope = Room.parseEnvelope(event.data);
        if (!envelope) return;
        deliver(envelope, envelope.kind === "action" ? "action" : "house");
      };
      stream.onerror = function () {
        if (!closed) setStatus("reconnecting");
      };
      pullSnapshot();
    }

    startStream();

    return {
      room,
      role,
      clientId,
      status() {
        return status;
      },
      publishState(game, extras) {
        if (role !== "host") return false;
        const extra = extras || {};
        return publishEnvelope({
          kind: "state",
          room,
          role,
          clientId,
          game,
          settings: extra.settings || null,
          hostClaim: extra.hostClaim || null,
          seats: extra.seats || null,
          nightId: extra.nightId || 0,
        });
      },
      publishAction(action) {
        return publishEnvelope({
          kind: "action",
          room,
          role,
          clientId,
          action,
        });
      },
      close() {
        closed = true;
        setStatus("closed");
        if (stream) {
          try {
            stream.close();
          } catch (err) {
            /* ignore */
          }
        }
        local.close();
      },
    };
  }

  // Same-origin leftover for older two-tab tests; living-room play uses createRoomSync.
  function createSync(onState) {
    const local = createLocalMirror(function (data) {
      if (data && data.kind === "state" && data.game && onState) onState(data.game, "channel");
      else if (data && !data.kind && onState) onState(data, "channel");
    });
    function publish(state) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (err) {
        /* quota / private mode */
      }
      local.publish(state);
    }
    function readStored() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    }
    if (typeof window !== "undefined") {
      window.addEventListener("storage", function (event) {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          onState(JSON.parse(event.newValue), "storage");
        } catch (err) {
          /* ignore */
        }
      });
    }
    const existing = readStored();
    if (existing && onState) onState(existing, "restore");
    return {
      publish,
      readStored,
      close: local.close,
    };
  }

  root.SurveyNightSync = {
    createSync,
    createRoomSync,
    housePaths,
    CHANNEL,
    STORAGE_KEY,
    clientIdFor,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

if (typeof module !== "undefined" && module.exports) {
  module.exports = (typeof globalThis !== "undefined" ? globalThis : this).SurveyNightSync;
}
