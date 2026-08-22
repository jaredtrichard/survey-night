/**
 * Minimal MQTT 3.1.1 client over WebSocket. Publish / subscribe / keepalive only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightMqtt = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
  const textDecoder = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

  function encodeUtf8(str) {
    if (textEncoder) return textEncoder.encode(String(str));
    const s = unescape(encodeURIComponent(String(str)));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function decodeUtf8(bytes, start, length) {
    const slice = bytes.subarray(start, start + length);
    if (textDecoder) return textDecoder.decode(slice);
    let s = "";
    for (let i = 0; i < slice.length; i++) s += String.fromCharCode(slice[i]);
    try {
      return decodeURIComponent(escape(s));
    } catch (err) {
      return s;
    }
  }

  function encodeRemainingLength(len) {
    const bytes = [];
    let x = len;
    do {
      let encoded = x % 128;
      x = Math.floor(x / 128);
      if (x > 0) encoded |= 128;
      bytes.push(encoded);
    } while (x > 0);
    return bytes;
  }

  function readRemainingLength(bytes, offset) {
    let multiplier = 1;
    let value = 0;
    let i = offset;
    let encoded;
    do {
      encoded = bytes[i];
      value += (encoded & 127) * multiplier;
      multiplier *= 128;
      i += 1;
    } while ((encoded & 128) !== 0);
    return { value, offset: i };
  }

  function utf8Field(str) {
    const body = encodeUtf8(str);
    const out = new Uint8Array(2 + body.length);
    out[0] = (body.length >> 8) & 0xff;
    out[1] = body.length & 0xff;
    out.set(body, 2);
    return out;
  }

  function concatBytes(parts) {
    let total = 0;
    for (let i = 0; i < parts.length; i++) total += parts[i].length;
    const out = new Uint8Array(total);
    let at = 0;
    for (let i = 0; i < parts.length; i++) {
      out.set(parts[i], at);
      at += parts[i].length;
    }
    return out;
  }

  function packet(typeFlags, variable) {
    const remaining = encodeRemainingLength(variable.length);
    const out = new Uint8Array(1 + remaining.length + variable.length);
    out[0] = typeFlags;
    out.set(remaining, 1);
    out.set(variable, 1 + remaining.length);
    return out;
  }

  function encodeConnect(clientId, keepAliveSec) {
    const proto = utf8Field("MQTT");
    const client = utf8Field(clientId);
    const header = new Uint8Array(proto.length + 4);
    header.set(proto, 0);
    header[proto.length] = 4;
    header[proto.length + 1] = 0x02;
    header[proto.length + 2] = (keepAliveSec >> 8) & 0xff;
    header[proto.length + 3] = keepAliveSec & 0xff;
    return packet(0x10, concatBytes([header, client]));
  }

  function encodeSubscribe(packetId, topic) {
    const id = new Uint8Array([
      (packetId >> 8) & 0xff,
      packetId & 0xff,
    ]);
    const topicField = utf8Field(topic);
    const qos = new Uint8Array([0]);
    return packet(0x82, concatBytes([id, topicField, qos]));
  }

  function encodePublish(topic, payload, retain) {
    const topicField = utf8Field(topic);
    const body =
      typeof payload === "string" ? encodeUtf8(payload) : payload || new Uint8Array(0);
    return packet(retain ? 0x31 : 0x30, concatBytes([topicField, body]));
  }

  function encodePingreq() {
    return new Uint8Array([0xc0, 0x00]);
  }

  function decodePackets(bytes) {
    const messages = [];
    let offset = 0;
    while (offset < bytes.length) {
      const type = bytes[offset] >> 4;
      const flags = bytes[offset] & 0x0f;
      const rem = readRemainingLength(bytes, offset + 1);
      const start = rem.offset;
      const end = start + rem.value;
      if (end > bytes.length) break;
      const variable = bytes.subarray(start, end);
      if (type === 2) {
        messages.push({ type: "connack", returnCode: variable[1] });
      } else if (type === 3) {
        const topicLen = (variable[0] << 8) | variable[1];
        const topic = decodeUtf8(variable, 2, topicLen);
        let payloadAt = 2 + topicLen;
        const qos = (flags >> 1) & 0x03;
        if (qos > 0) payloadAt += 2;
        messages.push({
          type: "publish",
          topic,
          payload: decodeUtf8(variable, payloadAt, variable.length - payloadAt),
          retain: (flags & 0x01) === 1,
        });
      } else if (type === 9) {
        messages.push({ type: "suback" });
      } else if (type === 13) {
        messages.push({ type: "pingresp" });
      }
      offset = end;
    }
    return { messages, rest: bytes.subarray(offset) };
  }

  function createMqttClient(options) {
    const opts = options || {};
    const WebSocketImpl = opts.WebSocket || (typeof WebSocket !== "undefined" ? WebSocket : null);
    const urls = (opts.urls || []).slice();
    const keepAliveSec = opts.keepAliveSec || 30;
    const clientId =
      opts.clientId ||
      "sn-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    let socket = null;
    let urlIndex = 0;
    let connectedOnce = false;
    let packetId = 1;
    let pingTimer = null;
    let closed = false;
    let buffer = new Uint8Array(0);
    const pendingSubs = [];
    let connected = false;

    function emit(name, detail) {
      if (typeof opts["on" + name] === "function") opts["on" + name](detail);
    }

    function nextPacketId() {
      packetId = (packetId % 65535) + 1;
      return packetId;
    }

    function send(bytes) {
      if (!socket || socket.readyState !== 1) return false;
      try {
        socket.send(bytes);
        return true;
      } catch (err) {
        return false;
      }
    }

    function handleBytes(chunk) {
      const merged = new Uint8Array(buffer.length + chunk.length);
      merged.set(buffer, 0);
      merged.set(chunk, buffer.length);
      const decoded = decodePackets(merged);
      buffer = decoded.rest;
      decoded.messages.forEach(function (msg) {
        if (msg.type === "connack") {
          connected = msg.returnCode === 0;
          if (connected) {
            connectedOnce = true;
            pendingSubs.forEach(function (topic) {
              send(encodeSubscribe(nextPacketId(), topic));
            });
            emit("Open");
          } else {
            emit("Error", new Error("MQTT CONNACK " + msg.returnCode));
            if (socket) socket.close();
          }
        } else if (msg.type === "publish") {
          emit("Message", msg);
        }
      });
    }

    function startPing() {
      stopPing();
      pingTimer = setInterval(function () {
        send(encodePingreq());
      }, Math.max(5, keepAliveSec / 2) * 1000);
    }

    function stopPing() {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    }

    function connect() {
      if (closed || !WebSocketImpl || !urls.length) {
        emit("Error", new Error("No MQTT WebSocket available."));
        return;
      }
      urlIndex = nextBrokerIndex(urlIndex, connectedOnce, urls.length);
      const url = urls[urlIndex];
      try {
        socket = new WebSocketImpl(url, ["mqtt"]);
      } catch (err) {
        emit("Error", err);
        return;
      }
      socket.binaryType = "arraybuffer";
      socket.onopen = function () {
        buffer = new Uint8Array(0);
        send(encodeConnect(clientId, keepAliveSec));
        startPing();
      };
      socket.onmessage = function (event) {
        const data = event.data;
        if (data instanceof ArrayBuffer) handleBytes(new Uint8Array(data));
        else if (typeof Blob !== "undefined" && data instanceof Blob) {
          data.arrayBuffer().then(function (buf) {
            handleBytes(new Uint8Array(buf));
          });
        }
      };
      socket.onerror = function () {
        emit("Error", new Error("MQTT socket error"));
      };
      socket.onclose = function () {
        stopPing();
        connected = false;
        if (closed) {
          emit("Close");
          return;
        }
        urlIndex = nextBrokerIndex(urlIndex, connectedOnce, urls.length);
        setTimeout(connect, 600);
        emit("Close");
      };
    }

    connect();

    return {
      clientId,
      url() {
        return urls.length ? urls[urlIndex % urls.length] : "";
      },
      publish(topic, payload, retain) {
        return send(encodePublish(topic, payload, !!retain));
      },
      subscribe(topic) {
        if (pendingSubs.indexOf(topic) === -1) pendingSubs.push(topic);
        if (connected) return send(encodeSubscribe(nextPacketId(), topic));
        return true;
      },
      close() {
        closed = true;
        stopPing();
        if (socket) {
          try {
            socket.close();
          } catch (err) {
            /* ignore */
          }
        }
      },
    };
  }

  function nextBrokerIndex(urlIndex, connectedOnce, urlCount) {
    const count = urlCount || 0;
    const current = urlIndex || 0;
    if (count <= 0) return 0;
    if (connectedOnce) return current % count;
    return current % count;
  }

  return {
    encodeRemainingLength,
    readRemainingLength,
    encodeConnect,
    encodeSubscribe,
    encodePublish,
    encodePingreq,
    decodePackets,
    createMqttClient,
    nextBrokerIndex,
  };
});
