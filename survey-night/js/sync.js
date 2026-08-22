/**
 * Multi-device live sync for Survey Night.
 * Host publishes game state; TV / host / family phones stay on one room code.
 * MQTT over a public WebSocket broker works from static GitHub Pages.
 * BroadcastChannel is only a same-browser extra, not the living-room path.
 */
(function (root) {
  "use strict";

  const Room = root.SurveyNightRoom || (typeof require === "function" ? require("./room.js") : null);
  const Mqtt = root.SurveyNightMqtt || (typeof require === "function" ? require("./mqtt-lite.js") : null);
  const CHANNEL = "survey-night-live";
  const STORAGE_KEY = "survey-night-state-v1";
  const BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
  ];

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

  function createRoomSync(options) {
    const opts = options || {};
    const room = Room.normalizeRoomCode(opts.room);
    const role = opts.role || "tv";
    const clientId = opts.clientId || clientIdFor(role);
    const onState = opts.onState;
    const onAction = opts.onAction;
    const onStatus = opts.onStatus;
    const topics = Room.topics(room);
    let status = "connecting";
    let mqtt = null;
    const local = createLocalMirror(function (envelope) {
      if (!Room.sameRoom(envelope, room)) return;
      deliver(envelope, "channel");
    });

    function setStatus(next) {
      status = next;
      if (onStatus) onStatus(status);
    }

    function deliver(envelope, source) {
      if (!envelope || !Room.sameRoom(envelope, room)) return;
      if (envelope.kind === "state" && onState) onState(envelope, source);
      if (envelope.kind === "action" && onAction) {
        if (envelope.clientId === clientId) return;
        onAction(envelope, source);
      }
    }

    function publishEnvelope(envelope) {
      const packed = Room.makeEnvelope(envelope);
      const raw = JSON.stringify(packed);
      local.publish(packed);
      if (!mqtt) return false;
      if (packed.kind === "state") return mqtt.publish(topics.state, raw, true);
      return mqtt.publish(topics.action, raw, false);
    }

    if (Room.isValidRoomCode(room) && Mqtt && Mqtt.createMqttClient) {
      mqtt = Mqtt.createMqttClient({
        urls: opts.urls || BROKERS,
        clientId: "mqtt-" + clientId,
        onOpen() {
          setStatus("live");
        },
        onClose() {
          if (status !== "closed") setStatus("reconnecting");
        },
        onError() {
          if (status !== "closed") setStatus("reconnecting");
        },
        onMessage(msg) {
          const envelope = Room.parseEnvelope(msg && msg.payload);
          if (!envelope) return;
          const source = msg.topic === topics.action ? "action" : "mqtt";
          deliver(envelope, source);
        },
      });
      mqtt.subscribe(topics.state);
      mqtt.subscribe(topics.action);
    } else {
      setStatus("error");
    }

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
        setStatus("closed");
        if (mqtt) mqtt.close();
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
    CHANNEL,
    STORAGE_KEY,
    BROKERS,
    clientIdFor,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);

if (typeof module !== "undefined" && module.exports) {
  module.exports = (typeof globalThis !== "undefined" ? globalThis : this).SurveyNightSync;
}
