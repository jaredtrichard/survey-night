/**
 * Original Survey Night tones via Web Audio. No sampled show audio.
 */
(function (root) {
  "use strict";

  let ctx = null;

  function audio() {
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      ctx = new Ctx();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  }

  function tone({ frequency, duration, type, gain, slideTo }) {
    const ac = audio();
    if (!ac) return;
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
    setTimeout(() => tone({ frequency: 659, duration: 0.18, type: "triangle", gain: 0.14 }), 120);
    setTimeout(() => tone({ frequency: 784, duration: 0.28, type: "triangle", gain: 0.16 }), 240);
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
    if (kind === "ding") ding();
    else if (kind === "buzz") buzz();
    else if (kind === "win") win();
    else if (kind === "thud") thud();
  }

  const api = { ding, buzz, thud, win, playForEvent, toneForEvent, unlock: audio };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightSfx = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
