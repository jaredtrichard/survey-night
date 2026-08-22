/**
 * Original Survey Night tones via Web Audio. No sampled show audio.
 * github.io pages stay silent until a real gesture resumes AudioContext;
 * unlock() must be called from a TV-document user event, then later
 * reveals/strikes can play without another hidden Settings step.
 */
(function (root) {
  "use strict";

  let ctx = null;
  let unlocked = false;
  let pending = [];
  let Ctor = null;

  function getCtor() {
    if (Ctor) return Ctor;
    if (typeof window === "undefined") return null;
    Ctor = window.AudioContext || window.webkitAudioContext || null;
    return Ctor;
  }

  function bindState(ac) {
    if (!ac || ac.__snBound) return;
    ac.__snBound = true;
    const flushWhenRunning = function () {
      if (ac.state === "running") {
        unlocked = true;
        flush();
      } else {
        unlocked = false;
      }
    };
    if (typeof ac.addEventListener === "function") {
      ac.addEventListener("statechange", flushWhenRunning);
    } else {
      ac.onstatechange = flushWhenRunning;
    }
  }

  function audio() {
    const Ctx = getCtor();
    if (!Ctx) return null;
    if (!ctx) {
      try {
        ctx = new Ctx();
      } catch (err) {
        return null;
      }
      bindState(ctx);
    }
    return ctx;
  }

  function primeGraph(ac) {
    if (!ac) return;
    try {
      const buffer = ac.createBuffer(1, 1, ac.sampleRate || 22050);
      const source = ac.createBufferSource();
      source.buffer = buffer;
      const gain = ac.createGain();
      gain.gain.value = 0.0001;
      source.connect(gain);
      gain.connect(ac.destination);
      source.start(0);
    } catch (err) {
      /* older webkit */
    }
  }

  function resumeContext(ac) {
    if (!ac) return Promise.resolve(false);
    if (ac.state === "running") {
      unlocked = true;
      return Promise.resolve(true);
    }
    if (typeof ac.resume !== "function") return Promise.resolve(false);
    return Promise.resolve()
      .then(function () {
        return ac.resume();
      })
      .then(function () {
        unlocked = ac.state === "running";
        if (unlocked) flush();
        return unlocked;
      })
      .catch(function () {
        return false;
      });
  }

  function unlock() {
    const ac = audio();
    if (!ac) return Promise.resolve(false);
    primeGraph(ac);
    return resumeContext(ac);
  }

  function isUnlocked() {
    return !!(unlocked && ctx && ctx.state === "running");
  }

  function tone({ frequency, duration, type, gain, slideTo }) {
    const ac = audio();
    if (!ac || ac.state !== "running") return false;
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(frequency, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(gain || 0.18, now + 0.02);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(amp);
    amp.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
    return true;
  }

  function ding() {
    tone({ frequency: 784, duration: 0.16, type: "sine", gain: 0.16 });
    tone({ frequency: 1175, duration: 0.12, type: "triangle", gain: 0.08 });
  }

  function buzz() {
    tone({ frequency: 110, duration: 0.42, type: "square", gain: 0.12, slideTo: 70 });
  }

  function thud() {
    tone({ frequency: 90, duration: 0.18, type: "sine", gain: 0.2, slideTo: 50 });
  }

  function win() {
    tone({ frequency: 523, duration: 0.18, type: "triangle", gain: 0.14 });
    setTimeout(function () {
      tone({ frequency: 659, duration: 0.18, type: "triangle", gain: 0.14 });
    }, 120);
    setTimeout(function () {
      tone({ frequency: 784, duration: 0.28, type: "triangle", gain: 0.16 });
    }, 240);
  }

  function playKind(kind) {
    if (kind === "ding") ding();
    else if (kind === "buzz") buzz();
    else if (kind === "win") win();
    else if (kind === "thud") thud();
  }

  function flush() {
    if (!isUnlocked()) return;
    const queued = pending.slice();
    pending = [];
    queued.forEach(playKind);
  }

  function enqueue(kind) {
    if (!kind) return;
    if (pending.length > 8) pending.shift();
    pending.push(kind);
  }

  function toneForEvent(type) {
    switch (type) {
      case "REVEAL":
      case "FACEOFF_ON_BOARD":
      case "FACEOFF_WON":
      case "FM_REVEAL_HIT":
      case "STEAL_SUCCESS":
        return "ding";
      case "STRIKE":
      case "STEAL_OPEN":
      case "STEAL_FAIL":
      case "FACEOFF_MISS":
      case "FACEOFF_BOTH_MISS":
      case "FM_REVEAL_MISS":
        return "buzz";
      case "ROUND_AWARDED":
      case "FM_WIN":
        return "win";
      case "FM_LOSE":
        return "thud";
      default:
        return null;
    }
  }

  function playForEvent(type) {
    const kind = toneForEvent(type);
    if (!kind) return false;
    if (isUnlocked()) {
      playKind(kind);
      return true;
    }
    enqueue(kind);
    resumeContext(audio());
    return false;
  }

  function attachGestureUnlock(target) {
    if (!target || typeof target.addEventListener !== "function") return function () {};
    const events = ["pointerdown", "touchstart", "mousedown", "keydown", "click"];
    const arm = function () {
      unlock();
    };
    events.forEach(function (name) {
      target.addEventListener(name, arm, { capture: true, passive: true });
    });
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", function () {
        if (!document.hidden) unlock();
      });
    }
    return function () {
      events.forEach(function (name) {
        target.removeEventListener(name, arm, { capture: true });
      });
    };
  }

  function resetForTests(injectedCtor) {
    ctx = null;
    unlocked = false;
    pending = [];
    Ctor = injectedCtor || null;
  }

  const api = {
    ding,
    buzz,
    thud,
    win,
    playForEvent,
    toneForEvent,
    unlock,
    isUnlocked,
    attachGestureUnlock,
    pendingCount() {
      return pending.length;
    },
    resetForTests,
  };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightSfx = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
