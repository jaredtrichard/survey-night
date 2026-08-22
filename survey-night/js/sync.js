/**
 * Same-origin live sync for Survey Night.
 * Host publishes; TV boards subscribe.
 * BroadcastChannel for live tabs, localStorage so a late TV can catch up.
 */
(function (root) {
  "use strict";

  const CHANNEL = "survey-night-live";
  const STORAGE_KEY = "survey-night-state-v1";

  function createSync(onState) {
    let channel = null;
    try {
      channel = new BroadcastChannel(CHANNEL);
    } catch (err) {
      channel = null;
    }

    function publish(state) {
      const payload = JSON.stringify(state);
      try {
        localStorage.setItem(STORAGE_KEY, payload);
      } catch (err) {
        /* quota / private mode */
      }
      if (channel) {
        try {
          channel.postMessage(state);
        } catch (err) {
          /* ignore */
        }
      }
    }

    function readStored() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    }

    if (channel) {
      channel.onmessage = function (event) {
        if (event.data && onState) onState(event.data, "channel");
      };
    }

    window.addEventListener("storage", function (event) {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        onState(JSON.parse(event.newValue), "storage");
      } catch (err) {
        /* ignore */
      }
    });

    const existing = readStored();
    if (existing && onState) onState(existing, "restore");

    return {
      publish,
      readStored,
      close() {
        if (channel) channel.close();
      },
    };
  }

  root.SurveyNightSync = { createSync, CHANNEL, STORAGE_KEY };
})(typeof globalThis !== "undefined" ? globalThis : this);
