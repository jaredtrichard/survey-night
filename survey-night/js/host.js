(function () {
  "use strict";

  const Room = globalThis.SurveyNightRoom;
  const Lock = globalThis.SurveyNightHostLock;
  const app = document.getElementById("app");
  app.innerHTML = '<p class="tag">Loading the question bank…</p>';

  const join = Room.parseJoin(window.location.search);
  let room = join.room;
  let bank = null;
  let game = SurveyNight.createGame();
  let net = null;
  let holdingHost = false;
  let claimReady = false;
  let seenClaim = null;
  let seenGame = null;
  let myClaim = null;
  let seats = Room.emptySeats();
  let tabId = null;
  let heartbeatTimer = null;
  let waitTimer = null;
  let receivedSnapshot = false;
  let waitElapsed = false;
  let settings = SurveyNightSettings.defaults();
  let settingsOpen = false;
  let awaitingResetConfirm = false;
  let liveStatus = "connecting";
  let pendingRemote = [];

  function esc(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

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

  function localClaimOk() {
    const result = Lock.tryClaim(readLock(), tabId, Date.now(), Lock.TTL_MS);
    if (result.claimed) {
      writeLock(result.lock);
      const confirmed = readLock();
      return !!(confirmed && confirmed.id === tabId);
    }
    return false;
  }

  function currentClaim() {
    const now = Date.now();
    const id = net ? net.clientId : tabId;
    if (myClaim && myClaim.id === id) {
      myClaim = { id: id, at: now, since: myClaim.since || myClaim.at || now };
    } else {
      myClaim = { id: id, at: now, since: now };
    }
    return myClaim;
  }

  function publish(opts) {
    if (!holdingHost || !net) return;
    const outgoing = game.getState();
    if (!Room.shouldRetainPublish(outgoing, seenGame)) return;
    net.publishState(outgoing, {
      settings: settings,
      hostClaim: currentClaim(),
      seats: seats,
    });
    seenGame = outgoing;
    if (!opts || opts.render !== false) render();
  }

  function dispatch(action) {
    if (!holdingHost) return;
    game.dispatch(action);
    publish();
  }

  function applyRemoteAction(envelope) {
    if (!holdingHost) {
      pendingRemote.push(envelope);
      return;
    }
    const allowed = Room.authorizeEnvelope(
      envelope,
      { host: myClaim || seenClaim, left: seats.left, right: seats.right },
      Date.now(),
      Room.HOST_TTL_MS
    );
    if (!allowed.ok) return;
    if (envelope.role === "left" || envelope.role === "right") {
      seats = Room.bindSeat(seats, envelope.role, envelope.clientId, Date.now(), Room.HOST_TTL_MS);
    }
    game.dispatch(envelope.action);
    publish();
  }

  function renderBlocked() {
    app.innerHTML =
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Host</div></header>' +
      '<p class="host-q">' +
      esc(Lock.BLOCKED_MESSAGE) +
      "</p>" +
      '<p class="keys">This phone stays out. Use the first host to control the game. The TV board still follows that host.</p>' +
      roomFooter();
  }

  function roomFooter() {
    if (!Room.isValidRoomCode(room)) {
      return (
        '<form class="setup" id="roomJoin">' +
        '<input name="room" maxlength="6" placeholder="Room code" aria-label="Room code">' +
        '<button class="primary" type="submit">Join room</button></form>'
      );
    }
    return (
      '<div class="room-card">' +
      '<div class="live-line">Room ' +
      esc(room) +
      " · " +
      esc(liveStatus) +
      "</div>" +
      "<p>TV <code>" +
      esc(Room.joinPath("tv.html", room, { role: "tv" })) +
      "</code></p>" +
      "<p>Host <code>" +
      esc(Room.joinPath("host.html", room, { role: "host" })) +
      "</code></p>" +
      "<p>Left family <code>" +
      esc(Room.joinPath("buzzer.html", room, { role: "left", team: "left" })) +
      "</code></p>" +
      "<p>Right family <code>" +
      esc(Room.joinPath("buzzer.html", room, { role: "right", team: "right" })) +
      "</code></p>" +
      '<p class="keys">Open those on four devices. Family phones set the team names.</p>' +
      "</div>"
    );
  }

  function currentQuestion(state) {
    if (state.phase === "fast_money" || state.phase === "game_over") {
      const fm = state.fastMoney;
      return state.fastMoneyQuestions[fm ? fm.qIndex : 0];
    }
    return state.rounds[state.roundIndex] || null;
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
      '<p class="keys">TV sound is the room speaker. Tap the TV board once so it can play. This host stays silent. Confirm reset is on by default.</p>' +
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
    const canReveal = SurveyNight.canAcceptGuess(state);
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
      bits.push('<button class="ghost" data-act="BUZZ_LEFT">Buzz left</button>');
      bits.push('<button class="ghost" data-act="BUZZ_RIGHT">Buzz right</button>');
      bits.push('<button class="danger wide" data-act="MISS">Not on the board (0)</button>');
    }
    if (state.phase === "faceoff" && state.faceOff.awaitingPlayPass) {
      bits.push('<button class="primary" data-act="PLAY">Play (P)</button>');
      bits.push('<button class="ghost" data-act="PASS">Pass (O)</button>');
    }
    if (state.phase === "playing" && !state.guessReady) {
      bits.push('<button class="primary wide" data-act="NEXT_GUESS">Next guess</button>');
    }
    if (state.phase === "playing" && state.guessReady) {
      bits.push('<button class="danger wide" data-act="STRIKE">Strike (X)</button>');
    }
    if (state.phase === "steal") {
      bits.push('<button class="danger wide" data-act="MISS">Steal misses (0)</button>');
    }
    if (state.phase === "round_over" && state.roundIndex + 1 < state.rounds.length) {
      bits.push('<button class="primary wide" data-act="NEXT_ROUND">Next round (N)</button>');
    }
    if (needsFastMoneyPick(state)) {
      bits.push('<p class="host-q wide">Tie game. Choose who plays fast money.</p>');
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

  function renderSetup() {
    const state = game.getState();
    return (
      '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Host</div></header>' +
      '<p class="host-q">Start a live game after the TV and family phones have joined this room.</p>' +
      '<form class="setup" id="startForm">' +
      '<input name="leftName" value="' +
      esc(state.teams.left.name) +
      '" maxlength="24" aria-label="Left team name">' +
      '<input name="rightName" value="' +
      esc(state.teams.right.name) +
      '" maxlength="24" aria-label="Right team name">' +
      '<button class="primary" type="submit">Play seeded game</button>' +
      '<button class="ghost" name="random" type="submit">Draw from the full bank</button>' +
      "</form>" +
      '<p class="keys">Family phones can edit those names. Seeded game uses the existing four rounds and five fast-money questions, in order.</p>' +
      settingsPanelHtml() +
      roomFooter()
    );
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
      '<p class="keys">One guess per turn. Next guess after a hit. 1–8 reveal · 0 miss · X strike · left/right Control or Shift buzz · P play · O pass · U undo · N next · F fast money</p>' +
      settingsPanelHtml() +
      roomFooter()
    );
  }

  function render() {
    if (!holdingHost) {
      if (Room.isValidRoomCode(room) && !claimReady) {
        app.innerHTML =
          '<header><h1 class="wordmark">SURVEY NIGHT</h1><div class="phase">Host</div></header>' +
          '<p class="host-q">Joining room ' +
          esc(room) +
          "…</p>" +
          roomFooter();
        return;
      }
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
    if (name === "NEXT_GUESS") return dispatch({ type: "NEXT_GUESS" });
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
      settings = SurveyNightSettings.toggleSound(settings);
      publish();
      return;
    }
    if (name === "TOGGLE_CONFIRM_RESET") {
      settings = SurveyNightSettings.setConfirmReset(settings, !settings.confirmReset);
      publish();
    }
  }

  app.addEventListener("click", function (event) {
    if (!holdingHost) return;
    const button = event.target.closest("button");
    if (!button) return;
    if (button.dataset.reveal != null) {
      if (!SurveyNight.canAcceptGuess(game.getState())) return;
      dispatch({ type: "REVEAL", payload: { index: Number(button.dataset.reveal) } });
      return;
    }
    if (button.dataset.act) act(button.dataset.act);
  });

  app.addEventListener("submit", function (event) {
    event.preventDefault();
    const form = event.target;
    if (form.id === "roomJoin") {
      const next = Room.normalizeRoomCode(new FormData(form).get("room"));
      if (Room.isValidRoomCode(next)) {
        window.location.search = Room.joinSearch(next, { role: "host" });
      }
      return;
    }
    if (!holdingHost) return;
    if (form.id !== "startForm") return;
    const data = new FormData(form);
    const seeded = event.submitter && event.submitter.name !== "random";
    dispatch({
      type: "START_GAME",
      payload: {
        bank,
        seeded,
        leftName: String(data.get("leftName") || game.getState().teams.left.name || "Team A"),
        rightName: String(data.get("rightName") || game.getState().teams.right.name || "Team B"),
      },
    });
  });

  window.addEventListener("keydown", function (event) {
    if (!holdingHost) return;
    if (event.target && /input|textarea/i.test(event.target.tagName)) return;
    const buzzTeam = SurveyNightKeys.teamForKeyEvent(event);
    if (buzzTeam) {
      event.preventDefault();
      dispatch({ type: "BUZZ", payload: { team: buzzTeam } });
      return;
    }
    const key = event.key;
    if (key >= "1" && key <= "8") {
      event.preventDefault();
      if (!SurveyNight.canAcceptGuess(game.getState())) return;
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
    if (key === "g" || key === "G" || key === " ") {
      event.preventDefault();
      act("NEXT_GUESS");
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

  function yieldHost() {
    holdingHost = false;
    claimReady = true;
    renderBlocked();
  }

  function adoptSeenGame() {
    const next = Room.preferLiveGame(seenGame, game.getState());
    if (Room.isLiveGame(next)) {
      game = SurveyNight.createGame(next);
      seenGame = next;
    }
  }

  function takeHost(optionalState) {
    if (!localClaimOk()) {
      yieldHost();
      return;
    }
    const roomClaim = Room.tryClaimHost(seenClaim, net.clientId, Date.now(), Room.HOST_TTL_MS);
    if (!roomClaim.claimed) {
      yieldHost();
      return;
    }
    if (Room.isLiveGame(seenGame) && !Room.isLiveGame(optionalState)) {
      optionalState = seenGame;
    }
    holdingHost = true;
    claimReady = true;
    myClaim = roomClaim.claim;
    seenClaim = myClaim;
    if (optionalState && Room.isLiveGame(optionalState)) {
      game = SurveyNight.createGame(optionalState);
    }
    pendingRemote.splice(0).forEach(applyRemoteAction);
    startWatchdog();
    publish();
  }

  function considerClaim() {
    if (!bank || !net) return;
    const decision = Room.decideHostClaim({
      receivedSnapshot: receivedSnapshot,
      waitElapsed: waitElapsed,
      seenClaim: seenClaim,
      seenGame: seenGame,
      ourClaim: myClaim,
      holdingHost: holdingHost,
      clientId: net.clientId,
      now: Date.now(),
      ttl: Room.HOST_TTL_MS,
    });
    if (decision.action === "wait" || decision.action === "keep") return;
    if (decision.action === "yield") {
      if (holdingHost) adoptSeenGame();
      yieldHost();
      return;
    }
    if (holdingHost) return;
    takeHost(decision.adoptGame ? seenGame : game.getState());
  }

  function startWatchdog() {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(function () {
      if (holdingHost) {
        if (!localClaimOk()) {
          yieldHost();
          return;
        }
        const now = Date.now();
        if (seenClaim && seenClaim.id !== net.clientId && !Room.isExpiredClaim(seenClaim, now, Room.HOST_TTL_MS)) {
          if (!Room.winsHostClaim(myClaim, seenClaim, now, Room.HOST_TTL_MS)) {
            adoptSeenGame();
            yieldHost();
            return;
          }
          myClaim = currentClaim();
          publish({ render: false });
          return;
        }
        const again = Room.tryClaimHost(myClaim || seenClaim, net.clientId, now, Room.HOST_TTL_MS);
        if (!again.claimed) {
          yieldHost();
          return;
        }
        myClaim = again.claim;
        publish({ render: false });
        return;
      }
      considerClaim();
    }, 2000);
  }

  tabId = getTabId();

  if (!Room.isValidRoomCode(room)) {
    claimReady = true;
    holdingHost = false;
    render();
    return;
  }

  net = SurveyNightSync.createRoomSync({
    room: room,
    role: "host",
    clientId: tabId,
    onStatus: function (status) {
      liveStatus = status;
      if (status === "live" && !waitTimer) {
        waitTimer = setTimeout(function () {
          waitElapsed = true;
          considerClaim();
        }, Room.HOST_CLAIM_WAIT_MS);
      }
      if (holdingHost || !claimReady) render();
    },
    onState: function (envelope) {
      if (envelope.clientId === tabId) return;
      receivedSnapshot = true;
      seenClaim = envelope.hostClaim || seenClaim;
      if (envelope.game) {
        const liveLocal = Room.isLiveGame(game.getState()) ? game.getState() : seenGame;
        seenGame = Room.preferLiveGame(envelope.game, liveLocal);
      }
      if (envelope.seats) seats = Room.normalizeSeats(envelope.seats);
      if (envelope.settings) settings = SurveyNightSettings.normalize(envelope.settings);
      if (!holdingHost && Room.isLiveGame(seenGame)) {
        game = SurveyNight.createGame(seenGame);
      }
      if (holdingHost && envelope.hostClaim && envelope.hostClaim.id !== tabId) {
        if (!Room.winsHostClaim(myClaim || currentClaim(), envelope.hostClaim, Date.now(), Room.HOST_TTL_MS)) {
          adoptSeenGame();
          yieldHost();
          return;
        }
      }
      considerClaim();
    },
    onAction: function (envelope) {
      applyRemoteAction(envelope);
    },
  });

  window.addEventListener("pagehide", function () {
    writeLock(Lock.release(readLock(), tabId, Date.now(), Lock.TTL_MS));
    if (net) net.close();
  });

  fetch("data/bank.json")
    .then(function (res) {
      if (!res.ok) throw new Error("Could not load the question bank.");
      return res.json();
    })
    .then(function (data) {
      bank = data;
      render();
      startWatchdog();
      considerClaim();
    })
    .catch(function (err) {
      app.innerHTML = '<p class="error">' + esc(err.message) + "</p>";
    });
})();
