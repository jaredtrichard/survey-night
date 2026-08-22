(function () {
  "use strict";

  const Lock = globalThis.SurveyNightHostLock;
  const app = document.getElementById("app");
  app.innerHTML = '<p class="tag">Loading the question bank…</p>';
  let bank = null;
  let game = SurveyNight.createGame();
  let sync;
  let holdingHost = false;
  let tabId = null;
  let heartbeatTimer = null;
  let settings = SurveyNightSettings.defaults();
  let settingsSync = null;
  let settingsOpen = false;
  let awaitingResetConfirm = false;

  function readLock() {
    try {
      const raw = localStorage.getItem(Lock.LOCK_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      return null;
    }
  }

  function writeLock(lock) {
    try {
      if (!lock) localStorage.removeItem(Lock.LOCK_KEY);
      else localStorage.setItem(Lock.LOCK_KEY, JSON.stringify(lock));
    } catch (err) {
      /* quota / private mode */
    }
  }

  function getTabId() {
    try {
      let id = sessionStorage.getItem(Lock.TAB_KEY);
      if (!id) {
        id = "host-" + Math.random().toString(36).slice(2) + "-" + Date.now();
        sessionStorage.setItem(Lock.TAB_KEY, id);
      }
      return id;
    } catch (err) {
      return "host-" + Math.random().toString(36).slice(2) + "-" + Date.now();
    }
  }

  function claimHost() {
    const now = Date.now();
    const result = Lock.tryClaim(readLock(), tabId, now, Lock.TTL_MS);
    if (result.claimed) {
      writeLock(result.lock);
      const confirmed = readLock();
      if (!confirmed || confirmed.id !== tabId) return false;
      return true;
    }
    return false;
  }

  function beatHostLock() {
    if (!holdingHost) return;
    const result = Lock.tryClaim(readLock(), tabId, Date.now(), Lock.TTL_MS);
    if (result.claimed) writeLock(result.lock);
    else {
      holdingHost = false;
      stopHost();
      renderBlocked();
    }
  }

  function releaseHost() {
    writeLock(Lock.release(readLock(), tabId, Date.now(), Lock.TTL_MS));
  }

  function stopHost() {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (sync && sync.close) {
      sync.close();
      sync = null;
    }
  }

  function renderBlocked() {
    app.innerHTML =
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Host</div></header>' +
      '<p class="host-q">' +
      esc(Lock.BLOCKED_MESSAGE) +
      "</p>" +
      '<p class="keys">This phone stays out. Use the first host tab to control the game. The TV board still follows that host.</p>';
  }

  function publish() {
    if (!holdingHost || !sync) return;
    const state = game.getState();
    sync.publish(state);
    render();
  }

  function dispatch(action) {
    if (!holdingHost) return;
    game.dispatch(action);
    publish();
  }

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function currentQuestion(state) {
    if (state.phase === "fast_money" || state.phase === "game_over") {
      const fm = state.fastMoney;
      return state.fastMoneyQuestions[fm ? fm.qIndex : 0];
    }
    return state.rounds[state.roundIndex] || null;
  }

  function renderSetup() {
    return (
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Host</div></header>' +
      '<p class="host-q">Start a live game. Open the TV board on the room screen first.</p>' +
      '<form class="setup" id="startForm">' +
      '<input name="leftName" value="Team A" maxlength="24" aria-label="Left team name">' +
      '<input name="rightName" value="Team B" maxlength="24" aria-label="Right team name">' +
      '<button class="primary" type="submit">Play seeded game</button>' +
      '<button class="ghost" name="random" type="submit">Draw from the full bank</button>' +
      "</form>" +
      '<p class="keys">Seeded game uses the existing four rounds and five fast-money questions, in order. The bank is the larger host-key set.</p>' +
      settingsPanelHtml()
    );
  }

  function settingsPanelHtml() {
    if (!settingsOpen) {
      return '<div class="settings"><button class="ghost wide" type="button" data-act="TOGGLE_SETTINGS">Settings</button></div>';
    }
    return (
      '<div class="settings">' +
      '<button class="ghost wide" type="button" data-act="TOGGLE_SETTINGS">Hide settings</button>' +
      "<h2>Settings</h2>" +
      '<div class="settings-row"><span>TV sound</span>' +
      '<button class="ghost" type="button" data-act="TOGGLE_SOUND">' +
      (settings.soundOn ? "On" : "Off") +
      "</button></div>" +
      '<div class="settings-row"><span>Confirm reset</span>' +
      '<button class="ghost" type="button" data-act="TOGGLE_CONFIRM_RESET">' +
      (settings.confirmReset ? "On" : "Off") +
      "</button></div>" +
      '<p class="keys">TV sound controls the room speaker. Arm it from Settings on the TV board. Confirm reset is on by default.</p>' +
      "</div>"
    );
  }

  function answerButtons(state) {
    const q = currentQuestion(state);
    if (!q) return "";
    const revealed = state.revealed || [];
    const fm = state.fastMoney;
    const usedByP1 =
      fm && fm.player === 2 && fm.stage === "answer"
        ? fm.p1[fm.qIndex].answerIndex
        : null;
    const canReveal =
      (state.phase === "faceoff" && state.faceOff.turnTeam && !state.faceOff.awaitingPlayPass) ||
      state.phase === "playing" ||
      state.phase === "steal" ||
      (state.phase === "fast_money" && state.fastMoney.stage === "answer");
    return (
      '<div class="answers">' +
      q.answers
        .map(function (answer, i) {
          const up = state.phase !== "fast_money" && revealed[i];
          const dup = usedByP1 === i;
          const disabled = up || !canReveal;
          return (
            '<button class="answer' +
            (up ? " up" : "") +
            '" data-reveal="' +
            i +
            '"' +
            (disabled ? " disabled" : "") +
            "><span>" +
            (i + 1) +
            "</span><span>" +
            esc(answer.text) +
            (dup ? " (player 1)" : "") +
            '</span><span class="pts">' +
            answer.points +
            "</span></button>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function needsFastMoneyPick(state) {
    if (state.phase === "main_over") return state.winner === "tie";
    if (state.phase === "round_over" && state.roundIndex + 1 >= state.rounds.length) {
      return state.teams.left.score === state.teams.right.score;
    }
    return false;
  }

  function canStartFastMoney(state) {
    return (
      state.phase === "main_over" ||
      (state.phase === "round_over" && state.roundIndex + 1 >= state.rounds.length)
    );
  }

  function controlButtons(state) {
    const bits = [];
    if (state.phase === "faceoff" && !state.faceOff.awaitingPlayPass) {
      bits.push('<button class="ghost" data-act="BUZZ_LEFT">Buzz left (A)</button>');
      bits.push('<button class="ghost" data-act="BUZZ_RIGHT">Buzz right (D)</button>');
      bits.push('<button class="danger wide" data-act="MISS">Not on the board (0)</button>');
    }
    if (state.phase === "faceoff" && state.faceOff.awaitingPlayPass) {
      bits.push('<button class="primary" data-act="PLAY">Play (P)</button>');
      bits.push('<button class="ghost" data-act="PASS">Pass (O)</button>');
    }
    if (state.phase === "playing") {
      bits.push('<button class="danger wide" data-act="STRIKE">Strike (X)</button>');
    }
    if (state.phase === "steal") {
      bits.push('<button class="danger wide" data-act="MISS">Steal misses (0)</button>');
    }
    if (state.phase === "round_over" && state.roundIndex + 1 < state.rounds.length) {
      bits.push('<button class="primary wide" data-act="NEXT_ROUND">Next round (N)</button>');
    }
    if (needsFastMoneyPick(state)) {
      bits.push(
        '<p class="host-q wide">Tie game. Choose who plays fast money.</p>'
      );
      bits.push(
        '<button class="primary" data-act="START_FAST_MONEY_LEFT">' +
          esc(state.teams.left.name) +
          " (A)</button>"
      );
      bits.push(
        '<button class="primary" data-act="START_FAST_MONEY_RIGHT">' +
          esc(state.teams.right.name) +
          " (D)</button>"
      );
    } else if (canStartFastMoney(state)) {
      bits.push('<button class="primary wide" data-act="START_FAST_MONEY">Fast money (F)</button>');
    }
    if (state.phase === "fast_money" && state.fastMoney.stage === "answer") {
      bits.push('<button class="danger wide" data-act="MISS">Not on the board (0)</button>');
    }
    if (state.phase === "fast_money" && state.fastMoney.stage === "reveal") {
      bits.push('<button class="primary wide" data-act="FM_REVEAL">Reveal (Enter)</button>');
    }
    if (state.phase === "fast_money" && state.fastMoney.stage === "p1_done") {
      bits.push('<button class="primary wide" data-act="FM_START_P2">Player 2 (Enter)</button>');
    }
    if (state.undoOf) {
      bits.push('<button class="ghost" data-act="UNDO">Undo (U)</button>');
    }
    if (awaitingResetConfirm) {
      bits.push('<p class="host-q wide">Reset this game?</p>');
      bits.push('<button class="danger" data-act="RESET_CONFIRM">Confirm reset</button>');
      bits.push('<button class="ghost" data-act="RESET_CANCEL">Cancel</button>');
    } else {
      bits.push('<button class="ghost" data-act="RESET">New game</button>');
    }
    return '<div class="controls">' + bits.join("") + "</div>";
  }

  function renderGame(state) {
    const q = currentQuestion(state);
    const round = state.rounds[state.roundIndex];
    const pill =
      state.phase === "fast_money"
        ? "Fast money · player " + state.fastMoney.player
        : "Round " +
          (state.roundIndex + 1) +
          " of " +
          state.rounds.length +
          (round ? " · " + round.multiplier + "×" : "");
    return (
      "<header><h1 class=\"wordmark\">SURVEY NIGHT</h1><div class=\"phase\">" +
      esc(pill) +
      "</div></header>" +
      '<div class="scores">' +
      (state.phase === "faceoff" && !state.faceOff.awaitingPlayPass
        ? '<button type="button" data-act="BUZZ_LEFT"><span>' +
          esc(state.teams.left.name) +
          "</span><strong>" +
          state.teams.left.score +
          "</strong></button>" +
          '<button type="button" data-act="BUZZ_RIGHT"><span>' +
          esc(state.teams.right.name) +
          "</span><strong>" +
          state.teams.right.score +
          "</strong></button>"
        : '<div class="box"><span>' +
          esc(state.teams.left.name) +
          "</span><strong>" +
          state.teams.left.score +
          "</strong></div>" +
          '<div class="box"><span>' +
          esc(state.teams.right.name) +
          "</span><strong>" +
          state.teams.right.score +
          "</strong></div>") +
      "</div>" +
      '<div class="strike-row">' +
      [0, 1, 2]
        .map(function (i) {
          return '<div class="x' + (i < state.strikes ? " on" : "") + '">X</div>';
        })
        .join("") +
      "</div>" +
      '<p class="host-q">' +
      esc(q ? q.prompt : "Start a game") +
      "</p>" +
      '<div class="error">' +
      esc(state.error || "") +
      "</div>" +
      answerButtons(state) +
      controlButtons(state) +
      '<p class="keys">1–8 reveal · 0 miss · X strike · A/D buzz (or pick a tied team) · P play · O pass · U undo · N next · F fast money · Enter reveal fast money</p>' +
      settingsPanelHtml()
    );
  }

  function render() {
    if (!holdingHost) {
      renderBlocked();
      return;
    }
    const state = game.getState();
    app.innerHTML = state.phase === "idle" ? renderSetup() : renderGame(state);
  }

  function act(name) {
    if (name === "BUZZ_LEFT") return dispatch({ type: "BUZZ", payload: { team: "left" } });
    if (name === "BUZZ_RIGHT") return dispatch({ type: "BUZZ", payload: { team: "right" } });
    if (name === "MISS") return dispatch({ type: "MISS" });
    if (name === "STRIKE") return dispatch({ type: "STRIKE" });
    if (name === "PLAY") return dispatch({ type: "PLAY" });
    if (name === "PASS") return dispatch({ type: "PASS" });
    if (name === "NEXT_ROUND") return dispatch({ type: "NEXT_ROUND" });
    if (name === "START_FAST_MONEY") return dispatch({ type: "START_FAST_MONEY" });
    if (name === "START_FAST_MONEY_LEFT") {
      return dispatch({ type: "START_FAST_MONEY", payload: { team: "left" } });
    }
    if (name === "START_FAST_MONEY_RIGHT") {
      return dispatch({ type: "START_FAST_MONEY", payload: { team: "right" } });
    }
    if (name === "FM_REVEAL") return dispatch({ type: "FM_REVEAL" });
    if (name === "FM_START_P2") return dispatch({ type: "FM_START_P2" });
    if (name === "UNDO") return dispatch({ type: "UNDO" });
    if (name === "RESET") {
      if (SurveyNightSettings.canReset(settings, false)) {
        awaitingResetConfirm = false;
        return dispatch({ type: "RESET" });
      }
      awaitingResetConfirm = true;
      render();
      return;
    }
    if (name === "RESET_CONFIRM") {
      awaitingResetConfirm = false;
      return dispatch({ type: "RESET" });
    }
    if (name === "RESET_CANCEL") {
      awaitingResetConfirm = false;
      render();
      return;
    }
    if (name === "TOGGLE_SETTINGS") {
      settingsOpen = !settingsOpen;
      render();
      return;
    }
    if (name === "TOGGLE_SOUND") {
      settings = settingsSync.set(SurveyNightSettings.toggleSound(settings));
      render();
      return;
    }
    if (name === "TOGGLE_CONFIRM_RESET") {
      settings = settingsSync.set(
        SurveyNightSettings.setConfirmReset(settings, !settings.confirmReset)
      );
      render();
    }
  }

  app.addEventListener("click", function (event) {
    if (!holdingHost) return;
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.reveal != null) {
      dispatch({ type: "REVEAL", payload: { index: Number(button.dataset.reveal) } });
      return;
    }
    if (button.dataset.act) act(button.dataset.act);
  });

  app.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!holdingHost) return;
    const form = event.target;
    if (form.id !== "startForm") return;
    const data = new FormData(form);
    const seeded = event.submitter && event.submitter.name !== "random";
    dispatch({
      type: "START_GAME",
      payload: {
        bank,
        seeded,
        leftName: String(data.get("leftName") || "Team A"),
        rightName: String(data.get("rightName") || "Team B"),
      },
    });
  });

  window.addEventListener("keydown", function (event) {
    if (!holdingHost) return;
    if (event.target && /input|textarea/i.test(event.target.tagName)) return;
    const key = event.key;
    if (key >= "1" && key <= "8") {
      event.preventDefault();
      dispatch({ type: "REVEAL", payload: { index: Number(key) - 1 } });
      return;
    }
    if (key === "0") {
      event.preventDefault();
      act("MISS");
      return;
    }
    if (key === "x" || key === "X" || key === "-") {
      event.preventDefault();
      act("STRIKE");
      return;
    }
    if (key === "a" || key === "A" || key === "ArrowLeft") {
      event.preventDefault();
      if (needsFastMoneyPick(game.getState())) act("START_FAST_MONEY_LEFT");
      else act("BUZZ_LEFT");
      return;
    }
    if (key === "d" || key === "D" || key === "ArrowRight") {
      event.preventDefault();
      if (needsFastMoneyPick(game.getState())) act("START_FAST_MONEY_RIGHT");
      else act("BUZZ_RIGHT");
      return;
    }
    if (key === "p" || key === "P") {
      event.preventDefault();
      act("PLAY");
      return;
    }
    if (key === "o" || key === "O") {
      event.preventDefault();
      act("PASS");
      return;
    }
    if (key === "n" || key === "N") {
      event.preventDefault();
      act("NEXT_ROUND");
      return;
    }
    if (key === "f" || key === "F") {
      event.preventDefault();
      if (!needsFastMoneyPick(game.getState())) act("START_FAST_MONEY");
      return;
    }
    if (key === "u" || key === "U" || key === "Backspace") {
      event.preventDefault();
      act("UNDO");
      return;
    }
    if (key === "Enter") {
      event.preventDefault();
      const fm = game.getState().fastMoney;
      if (fm && fm.stage === "p1_done") act("FM_START_P2");
      else act("FM_REVEAL");
    }
  });

  tabId = getTabId();
  holdingHost = claimHost();

  if (!holdingHost) {
    renderBlocked();
    return;
  }

  heartbeatTimer = setInterval(beatHostLock, 2000);
  window.addEventListener("pagehide", releaseHost);

  settingsSync = SurveyNightSettings.createSettingsSync(function (next, source) {
    settings = next;
    if (source !== "restore") render();
  });
  settings = settingsSync.get();

  sync = SurveyNightSync.createSync(function (state, source) {
    if (!holdingHost) return;
    if (source === "restore" && state && state.phase && state.phase !== "idle") {
      game = SurveyNight.createGame(state);
      render();
    }
  });

  fetch("data/bank.json")
    .then(function (res) {
      if (!res.ok) throw new Error("Could not load the question bank.");
      return res.json();
    })
    .then(function (data) {
      bank = data;
      render();
    })
    .catch(function (err) {
      app.innerHTML =
        '<p class="error">' + esc(err.message) + "</p>";
    });
})();
