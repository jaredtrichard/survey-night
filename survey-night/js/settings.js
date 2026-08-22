/**
 * Shared Survey Night settings: TV sound and reset confirmation.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightSettings = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY = "survey-night-settings-v1";
  const CHANNEL = "survey-night-settings";

  function defaults() {
    return {
      soundOn: true,
      confirmReset: true,
    };
  }

  function normalize(raw) {
    const base = defaults();
    if (!raw || typeof raw !== "object") return base;
    return {
      soundOn: raw.soundOn !== false,
      confirmReset: raw.confirmReset !== false,
    };
  }

  function toggleSound(settings) {
    const next = normalize(settings);
    next.soundOn = !next.soundOn;
    return next;
  }

  function setSoundOn(settings, on) {
    const next = normalize(settings);
    next.soundOn = !!on;
    return next;
  }

  function setConfirmReset(settings, on) {
    const next = normalize(settings);
    next.confirmReset = !!on;
    return next;
  }

  function canReset(settings, confirmed) {
    if (!normalize(settings).confirmReset) return true;
    return confirmed === true;
  }

  function readStore(store) {
    if (!store || typeof store.getItem !== "function") return defaults();
    try {
      const raw = store.getItem(STORAGE_KEY);
      return raw ? normalize(JSON.parse(raw)) : defaults();
    } catch (err) {
      return defaults();
    }
  }

  function writeStore(store, settings) {
    const next = normalize(settings);
    if (store && typeof store.setItem === "function") {
      store.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    return next;
  }

  function createSettingsSync(onChange) {
    let channel = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(CHANNEL);
      } catch (err) {
        channel = null;
      }
    }
    const store = typeof localStorage !== "undefined" ? localStorage : null;

    function emit(settings, source) {
      if (onChange) onChange(normalize(settings), source);
    }

    if (channel) {
      channel.onmessage = function (event) {
        if (event.data) emit(event.data, "channel");
      };
    }
    if (typeof window !== "undefined") {
      window.addEventListener("storage", function (event) {
        if (event.key !== STORAGE_KEY || !event.newValue) return;
        try {
          emit(JSON.parse(event.newValue), "storage");
        } catch (err) {
          /* ignore */
        }
      });
    }

    emit(readStore(store), "restore");

    return {
      get() {
        return readStore(store);
      },
      set(settings) {
        const next = writeStore(store, settings);
        if (channel) {
          try {
            channel.postMessage(next);
          } catch (err) {
            /* ignore */
          }
        }
        return next;
      },
      close() {
        if (channel) channel.close();
      },
    };
  }

  return {
    STORAGE_KEY,
    CHANNEL,
    defaults,
    normalize,
    toggleSound,
    setSoundOn,
    setConfirmReset,
    canReset,
    readStore,
    writeStore,
    createSettingsSync,
  };
});
