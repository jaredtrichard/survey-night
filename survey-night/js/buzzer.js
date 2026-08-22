(function () {
  "use strict";

  const Room = globalThis.SurveyNightRoom;
  const app = document.getElementById("app");
  const join = Room.parseJoin(window.location.search);
  const team = join.team || (join.role === "right" ? "right" : join.role === "left" ? "left" : "");
  const room = join.room;
  let net = null;
  let state = SurveyNight.createInitialState();
  let liveStatus = "connecting";
  let nameDraft = team === "right" ? "Team B" : "Team A";
  let nameTimer = null;
  let lastPaint = "";

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function otherTeam() {
    return team === "left" ? "right" : "left";
  }

  function canBuzz() {
    if (!state || state.phase !== "faceoff") return false;
    if (state.faceOff.awaitingPlayPass) return false;
    if (state.faceOff.turnTeam) return false;
    if (state.faceOff.guesses && state.faceOff.guesses[team]) return false;
    return true;
  }

  function statusLine() {
    if (!Room.isValidRoomCode(room) || (team !== "left" && team !== "right")) {
      return "Open this from the hub as Left family or Right family.";
    }
    if (state.phase === "idle") return "Name your family. Wait for the host to start.";
    if (state.phase === "faceoff" && state.faceOff.turnTeam === team) {
      return "Your family is answering.";
    }
    if (state.phase === "faceoff" && state.faceOff.turnTeam === otherTeam()) {
      return state.teams[otherTeam()].name + " is answering.";
    }
    if (state.phase === "faceoff" && canBuzz()) return "Buzz in!";
    if (state.phase === "faceoff" && state.faceOff.awaitingPlayPass) {
      return state.teams[state.faceOff.winner].name + " won the face-off.";
    }
    if (state.phase === "playing") {
      return state.teams[state.control].name + " has the board.";
    }
    if (state.phase === "steal") return "Steal is open.";
    if (state.phase === "fast_money") return "Fast money.";
    if (state.phase === "game_over") return "Game over.";
    return "Live in room " + room + ".";
  }

  function render() {
    const focusedName = document.activeElement && document.activeElement.id === "teamName";
    const caret = focusedName ? document.activeElement.selectionStart : null;
    if (!Room.isValidRoomCode(room) || (team !== "left" && team !== "right")) {
      app.innerHTML =
        '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Buzzer</div></header>' +
        '<p class="host-q">This phone needs a room and a family side.</p>' +
        '<form class="setup" id="roomJoin">' +
        '<input name="room" maxlength="6" placeholder="Room code" aria-label="Room code">' +
        '<button class="primary" name="left" type="submit">Join as left family</button>' +
        '<button class="ghost" name="right" type="submit">Join as right family</button>' +
        "</form>";
      return;
    }
    const mine = state.teams[team];
    const armed = canBuzz();
    const html =
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">' +
      (team === "left" ? "Left family" : "Right family") +
      "</div></header>" +
      '<div class="live-line">Room ' +
      esc(room) +
      " · " +
      esc(liveStatus) +
      "</div>" +
      '<form class="setup name-form" id="nameForm">' +
      "<label for=\"teamName\">Family name</label>" +
      '<input id="teamName" name="teamName" maxlength="24" value="' +
      esc(nameDraft) +
      '" autocomplete="off">' +
      '<button class="ghost" type="submit">Update name</button>' +
      "</form>" +
      '<p class="host-q">' +
      esc(statusLine()) +
      "</p>" +
      '<button class="buzzer-btn' +
      (armed ? " armed" : "") +
      (team === "right" ? " right" : " left") +
      '" type="button" id="buzzBtn"' +
      (armed ? "" : " disabled") +
      ">" +
      esc(mine ? mine.name : nameDraft) +
      "<span>Buzz</span></button>" +
      '<p class="keys">This phone is only your family: name plus face-off buzzer. The TV is the room speaker.</p>';
    if (html === lastPaint) return;
    lastPaint = html;
    app.innerHTML = html;
    if (focusedName) {
      const input = document.getElementById("teamName");
      if (input) {
        input.focus();
        if (caret != null) input.setSelectionRange(caret, caret);
      }
    }
  }

  function sendName(name) {
    const clean = String(name || "").trim().slice(0, 24);
    if (!clean || !net) return;
    nameDraft = clean;
    const payload = team === "left" ? { leftName: clean } : { rightName: clean };
    net.publishAction({ type: "RENAME", payload: payload });
  }

  function scheduleName(name) {
    nameDraft = name;
    if (nameTimer) clearTimeout(nameTimer);
    nameTimer = setTimeout(function () {
      sendName(nameDraft);
    }, 280);
  }

  app.addEventListener("submit", function (event) {
    event.preventDefault();
    const form = event.target;
    if (form.id === "roomJoin") {
      const next = Room.normalizeRoomCode(new FormData(form).get("room"));
      const side = event.submitter && event.submitter.name === "right" ? "right" : "left";
      if (Room.isValidRoomCode(next)) {
        window.location.search = Room.joinSearch(next, { role: side, team: side });
      }
      return;
    }
    if (form.id === "nameForm") {
      sendName(new FormData(form).get("teamName"));
    }
  });

  app.addEventListener("input", function (event) {
    if (event.target && event.target.id === "teamName") {
      scheduleName(event.target.value);
    }
  });

  app.addEventListener("click", function (event) {
    const btn = event.target.closest("#buzzBtn");
    if (!btn || btn.disabled || !net) return;
    net.publishAction({ type: "BUZZ", payload: { team: team } });
  });

  if (!Room.isValidRoomCode(room) || (team !== "left" && team !== "right")) {
    render();
    return;
  }

  net = SurveyNightSync.createRoomSync({
    room: room,
    role: team,
    onStatus: function (status) {
      liveStatus = status;
      render();
    },
    onState: function (envelope) {
      if (!envelope.game) return;
      state = envelope.game;
      if (state.teams && state.teams[team] && state.teams[team].name) {
        const incoming = state.teams[team].name;
        const focused = document.activeElement && document.activeElement.id === "teamName";
        if (!focused) nameDraft = incoming;
      }
      render();
    },
  });

  render();
})();
