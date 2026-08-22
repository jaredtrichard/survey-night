(function () {
  "use strict";

  const Room = globalThis.SurveyNightRoom;
  const app = document.getElementById("app");
  const TEAM_ID_KEY = "survey-night-team-id";
  const TEAM_NAME_KEY = "survey-night-team-name";
  const TEAM_SEAT_KEY = "survey-night-team-seat";
  let net = null;
  let state = SurveyNight.createInitialState();
  let seats = Room.emptySeats();
  let liveStatus = "connecting";
  let team = null;
  let nameDraft = "";
  let nameTimer = null;
  let lastPaint = "";
  let claimTimer = null;
  let nightId = 0;

  function readStore(key) {
    try {
      return sessionStorage.getItem(key) || "";
    } catch (err) {
      return "";
    }
  }

  function writeStore(key, value) {
    try {
      if (value) sessionStorage.setItem(key, value);
      else sessionStorage.removeItem(key);
    } catch (err) {
      /* private mode */
    }
  }

  function getClientId() {
    let id = readStore(TEAM_ID_KEY);
    if (!id) {
      id = "team-" + Math.random().toString(36).slice(2, 8) + "-" + Date.now().toString(36);
      writeStore(TEAM_ID_KEY, id);
    }
    return id;
  }

  const clientId = getClientId();
  let preferredSeat = readStore(TEAM_SEAT_KEY);
  nameDraft = readStore(TEAM_NAME_KEY);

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
    if (!team || !state || state.phase !== "faceoff") return false;
    if (state.faceOff.awaitingPlayPass) return false;
    if (state.faceOff.turnTeam) return false;
    if (state.faceOff.guesses && state.faceOff.guesses[team]) return false;
    return true;
  }

  function statusLine() {
    const now = Date.now();
    const leftLive = Room.liveSeat(seats.left, now, Room.HOST_TTL_MS);
    const rightLive = Room.liveSeat(seats.right, now, Room.HOST_TTL_MS);
    if (!team) {
      if (leftLive && rightLive && !Room.seatForClient(seats, clientId, now, Room.HOST_TTL_MS)) {
        return "Both teams are already seated.";
      }
      return "Joining this house. First phone is team 1, second is team 2.";
    }
    if (state.phase === "idle") return "Type your team name. Wait for the host to start.";
    if (state.phase === "faceoff" && state.faceOff.turnTeam === team) {
      return "Your team is answering.";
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
    return "Live in this house.";
  }

  function render() {
    const focusedName = document.activeElement && document.activeElement.id === "teamName";
    const caret = focusedName ? document.activeElement.selectionStart : null;
    const label = team ? Room.teamLabel(team) : "Team login";
    const mine = team && state.teams[team];
    const armed = canBuzz();
    const waiting = !team;
    const html =
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">' +
      esc(label) +
      "</div></header>" +
      '<div class="live-line">' +
      esc(liveStatus) +
      "</div>" +
      (waiting
        ? ""
        : '<form class="setup name-form" id="nameForm">' +
          "<label for=\"teamName\">Team name</label>" +
          '<input id="teamName" name="teamName" maxlength="24" value="' +
          esc(nameDraft) +
          '" autocomplete="off">' +
          '<button class="ghost" type="submit">Update name</button>' +
          "</form>") +
      '<p class="host-q">' +
      esc(statusLine()) +
      "</p>" +
      (waiting
        ? ""
        : '<button class="buzzer-btn' +
          (armed ? " armed" : "") +
          (team === "right" ? " right" : " left") +
          '" type="button" id="buzzBtn"' +
          (armed ? "" : " disabled") +
          ">" +
          esc(mine ? mine.name : nameDraft || label) +
          "<span>Buzz</span></button>") +
      '<p class="keys">Name and buzzer stay on this phone. The TV is the room speaker.</p>';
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
    if (!clean || !net || !team) return;
    nameDraft = clean;
    writeStore(TEAM_NAME_KEY, clean);
    const payload = team === "left" ? { leftName: clean } : { rightName: clean };
    net.publishAction({ type: "RENAME", payload: payload });
  }

  function scheduleName(name) {
    nameDraft = name;
    writeStore(TEAM_NAME_KEY, String(name || "").trim().slice(0, 24));
    if (nameTimer) clearTimeout(nameTimer);
    nameTimer = setTimeout(function () {
      sendName(nameDraft);
    }, 280);
  }

  function claimSeat() {
    if (!net) return;
    net.publishAction({
      type: "CLAIM_SEAT",
      payload: preferredSeat === "left" || preferredSeat === "right" ? { prefer: preferredSeat } : {},
    });
  }

  function beginNight(envelope) {
    const incomingNight = envelope && envelope.nightId;
    if (!incomingNight || incomingNight === nightId) return false;
    const firstJoin = !nightId;
    nightId = incomingNight;
    if (firstJoin) return false;
    team = null;
    preferredSeat = "";
    writeStore(TEAM_SEAT_KEY, "");
    seats = Room.emptySeats();
    state = SurveyNight.createInitialState();
    claimSeat();
    return true;
  }

  function adoptSeat(nextSeats) {
    seats = Room.reclaimSeats(nextSeats, Date.now(), Room.HOST_TTL_MS);
    const now = Date.now();
    const seated = Room.seatForClient(seats, clientId, now, Room.HOST_TTL_MS);
    if (seated && seated !== team) {
      team = seated;
      writeStore(TEAM_SEAT_KEY, seated);
      if (!nameDraft) nameDraft = (state.teams[seated] && state.teams[seated].name) || Room.teamLabel(seated);
      sendName(nameDraft);
    } else if (seated) {
      team = seated;
    }
  }

  app.addEventListener("submit", function (event) {
    event.preventDefault();
    if (event.target && event.target.id === "nameForm") {
      sendName(new FormData(event.target).get("teamName"));
    }
  });

  app.addEventListener("input", function (event) {
    if (event.target && event.target.id === "teamName") {
      scheduleName(event.target.value);
    }
  });

  app.addEventListener("click", function (event) {
    const btn = event.target.closest("#buzzBtn");
    if (!btn || btn.disabled || !net || !team) return;
    net.publishAction({ type: "BUZZ", payload: { team: team } });
  });

  net = SurveyNightSync.createRoomSync({
    role: "team",
    clientId: clientId,
    onStatus: function (status) {
      liveStatus = status;
      if (status === "live") claimSeat();
      render();
    },
    onState: function (envelope) {
      beginNight(envelope);
      if (envelope.seats) adoptSeat(envelope.seats);
      if (envelope.game) {
        state = envelope.game;
        if (team && state.teams && state.teams[team] && state.teams[team].name) {
          const incoming = state.teams[team].name;
          const focused = document.activeElement && document.activeElement.id === "teamName";
          if (!focused) nameDraft = incoming;
        }
      }
      render();
    },
  });

  claimTimer = setInterval(claimSeat, 3000);
  window.addEventListener("pagehide", function () {
    if (claimTimer) clearInterval(claimTimer);
    if (net) net.close();
  });

  render();
})();
