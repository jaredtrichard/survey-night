/**
 * Face-off keyboard buzzers: left Control/Shift vs right Control/Shift.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNightKeys = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LEFT = 1;
  const RIGHT = 2;

  function teamForKeyEvent(event) {
    if (!event || event.repeat) return null;
    const code = event.code || "";
    if (code === "ControlLeft" || code === "ShiftLeft") return "left";
    if (code === "ControlRight" || code === "ShiftRight") return "right";
    const key = event.key;
    if (key === "Control" || key === "Shift") {
      if (event.location === LEFT) return "left";
      if (event.location === RIGHT) return "right";
    }
    return null;
  }

  return { teamForKeyEvent, LEFT, RIGHT };
});
