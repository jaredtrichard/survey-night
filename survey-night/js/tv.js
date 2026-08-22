(function () {
  "use strict";

  const leftName = document.getElementById("leftName");
  const rightName = document.getElementById("rightName");
  const leftScore = document.getElementById("leftScore");
  const rightScore = document.getElementById("rightScore");
  const teamLeft = document.getElementById("teamLeft");
  const teamRight = document.getElementById("teamRight");
  const roundPill = document.getElementById("roundPill");
  const question = document.getElementById("question");
  const stage = document.getElementById("stage");
  const strikesEl = document.getElementById("strikes");
  const statusEl = document.getElementById("status");
  const liveLine = document.getElementById("liveLine");
  const tvShare = document.getElementById("tvShare");
  const shareHost = document.getElementById("shareHost");
  const shareTeam = document.getElementById("shareTeam");
  const settingsToggle = document.getElementById("settingsToggle");
  const settingsPanel = document.getElementById("settingsPanel");
  const soundOnEl = document.getElementById("soundOn");
  const app = document.getElementById("app");

  const Room = globalThis.SurveyNightRoom;
  let shareUrls = Room.shareUrlsForDisplay(window.location.href, null);
  let net = null;
  let lastVersion = -1;
  let settings = SurveyNightSettings.defaults();
  let settingsOpen = false;
  let liveStatus = "connecting";
  let nightId = 0;
  let lastNewNight = 0;
  let openedFresh = false;

  function enableTvSound() {
    SurveyNightSfx.unlock();
  }

  function phaseLabel(state) {
    const round = state.rounds[state.roundIndex];
    const mult = round ? round.multiplier : 1;
    switch (state.phase) {
      case "idle":
        return "Waiting for host";
      case "faceoff":
        return "Face-off · " + mult + "×";
      case "playing":
        return "Round " + (state.roundIndex + 1) + " · " + mult + "×";
      case "steal":
        return "Steal · " + mult + "×";
      case "round_over":
        return "Round over";
      case "main_over":
        return "Main game over";
      case "fast_money":
        return "Fast money";
      case "game_over":
        return "Game over";
      default:
        return "Survey Night";
    }
  }

  function statusText(state) {
    const fo = state.faceOff || {};
    if (state.phase === "idle") return "The board is standing by.";
    if (state.phase === "faceoff" && fo.awaitingPlayPass) {
      return state.teams[fo.winner].name + " won the face-off.";
    }
    if (state.phase === "faceoff" && fo.turnTeam) {
      return state.teams[fo.turnTeam].name + " is answering.";
    }
    if (state.phase === "faceoff") return "Face-off. First buzz can take the guess.";
    if (state.phase === "playing") {
      const turn = state.guessReady ? " has the board." : " — next guess when the host continues.";
      return state.teams[state.control].name + turn;
    }
    if (state.phase === "steal") {
      const stealing = SurveyNight.opposite(state.control);
      return state.teams[stealing].name + " can steal.";
    }
    if (state.phase === "round_over") {
      const team = state.winnerTeamThisRound;
      return state.teams[team].name + " takes " + SurveyNight.roundValue(state) + ".";
    }
    if (state.phase === "main_over") {
      if (state.winner === "tie") return "Tie game. Host picks who plays fast money.";
      return state.teams[state.winner].name + " goes to fast money.";
    }
    if (state.phase === "fast_money") {
      const fm = state.fastMoney;
      if (fm.stage === "answer") return "Player " + fm.player + " is answering.";
      if (fm.stage === "reveal") return "Reveal player " + fm.player + ".";
      if (fm.stage === "p1_done") return "Player 1 complete.";
    }
    if (state.phase === "game_over") {
      const fm = state.fastMoney;
      if (fm && fm.won) return "Fast money win — " + fm.total + " of " + fm.goal + ".";
      if (fm) return "Fast money miss — " + fm.total + " of " + fm.goal + ".";
    }
    return "";
  }

  function renderBoard(state) {
    const view = SurveyNight.publicView(state, { host: false });
    const round = state.rounds[state.roundIndex];
    if (!round || state.phase === "idle" || state.phase === "fast_money" || state.phase === "game_over" || state.phase === "main_over") {
      return "";
    }
    const slots = (view.answers || round.answers).map(function (answer, i) {
      const revealed = state.revealed[i];
      const label = revealed ? answer.text || round.answers[i].text : "";
      const pts = revealed ? String(answer.points || round.answers[i].points) : "";
      return (
        '<div class="slot' +
        (revealed ? " revealed" : "") +
        '"><span class="num">' +
        (i + 1) +
        '</span><span>' +
        label +
        '</span><span class="pts">' +
        pts +
        "</span></div>"
      );
    });
    return '<div class="board">' + slots.join("") + "</div>";
  }

  function renderFastMoney(state) {
    if (state.phase !== "fast_money" && state.phase !== "game_over") return "";
    const fm = SurveyNight.publicView(state, { host: false }).fastMoney || state.fastMoney;
    if (!fm) return "";
    const questions = state.fastMoneyQuestions;
    const showP1 = !(fm.player === 2 && fm.stage === "answer");
    const rows = questions.map(function (q, i) {
      const p1 = fm.p1[i];
      const p2 = fm.p2[i];
      const p1Text = !showP1 || p1.hidden
        ? "—"
        : p1.revealed
          ? p1.answerIndex == null
            ? "—"
            : questions[i].answers[p1.answerIndex].text
          : p1.answerIndex === undefined
            ? ""
            : "•••";
      const p1Pts = showP1 && p1.revealed ? String(p1.points) : "";
      const p2Text = p2.revealed
        ? p2.duplicate
          ? "Same answer"
          : p2.answerIndex == null
            ? "—"
            : questions[i].answers[p2.answerIndex].text
        : p2.answerIndex === undefined
          ? ""
          : "•••";
      const p2Pts = p2.revealed ? String(p2.points) : "";
      return (
        '<div class="fm-row"><div>' +
        q.prompt +
        "</div><div>" +
        p1Text +
        (p1Pts ? " · " + p1Pts : "") +
        "</div><div>" +
        p2Text +
        (p2Pts ? " · " + p2Pts : "") +
        "</div></div>"
      );
    });
    return (
      '<div class="fm">' +
      rows.join("") +
      '</div><div class="fm-total">' +
      (fm.stage === "done" || state.phase === "game_over" ? fm.total : "") +
      "</div>"
    );
  }

  function renderLive() {
    liveLine.textContent = liveStatus + (settings.soundOn ? "" : " · muted");
  }

  function fillShareButtons() {
    const lead = document.querySelector(".tv-share-lead");
    if (!shareUrls.host || !shareUrls.team) {
      if (shareHost) shareHost.textContent = "Open Survey Night on this HDMI Mac";
      if (shareTeam) shareTeam.textContent = "Then use the TV board it launches";
      if (lead) {
        lead.textContent =
          "This TV is not the house yet. On the HDMI Mac, double-click Survey Night and use the TV board it opens. Do not send github.io links to the phones.";
      }
      return;
    }
    if (lead) {
      lead.textContent = "Send these Wi-Fi links to the phones. Same house — no code to type.";
    }
    if (shareHost) {
      shareHost.textContent = shareUrls.host;
      shareHost.setAttribute("aria-label", "Copy host link");
    }
    if (shareTeam) {
      shareTeam.textContent = shareUrls.team;
      shareTeam.setAttribute("aria-label", "Copy team login link");
    }
  }

  function renderShare(state) {
    if (!tvShare) return;
    const idle = !state || state.phase === "idle";
    tvShare.classList.toggle("compact", !idle);
  }

  function copyShare(button, url) {
    if (!button || !url) return;
    function mark() {
      button.classList.add("copied");
      setTimeout(function () {
        button.classList.remove("copied");
      }, 1600);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(mark).catch(mark);
      return;
    }
    mark();
  }

  function render(state) {
    if (!state) return;
    leftName.textContent = state.teams.left.name;
    rightName.textContent = state.teams.right.name;
    leftScore.textContent = String(state.teams.left.score);
    rightScore.textContent = String(state.teams.right.score);
    teamLeft.classList.toggle("control", state.control === "left" || (state.faceOff && state.faceOff.turnTeam === "left"));
    teamRight.classList.toggle("control", state.control === "right" || (state.faceOff && state.faceOff.turnTeam === "right"));
    roundPill.textContent = phaseLabel(state);

    const round = state.rounds[state.roundIndex];
    if (state.phase === "fast_money" || state.phase === "game_over") {
      const fm = state.fastMoney;
      const q = state.fastMoneyQuestions[fm ? fm.qIndex : 0];
      question.textContent = q ? q.prompt : "Fast money";
    } else {
      question.textContent = round
        ? round.prompt
        : "Send the host and team-login links from this TV to the phones.";
    }

    if (state.phase === "fast_money" || state.phase === "game_over") {
      stage.innerHTML = renderFastMoney(state);
    } else {
      stage.innerHTML = renderBoard(state);
    }

    const showStrikes = state.phase === "playing" || state.phase === "steal" || state.phase === "round_over";
    strikesEl.innerHTML = showStrikes
      ? [0, 1, 2]
          .map(function (i) {
            return '<div class="x' + (i < state.strikes ? " on" : "") + '">X</div>';
          })
          .join("")
      : "";
    statusEl.textContent = statusText(state);
    renderShare(state);
    renderLive();

    if (state.version !== lastVersion) {
      const type = state.lastEvent && state.lastEvent.type;
      if (type && settings.soundOn) {
        SurveyNightSfx.playForEvent(type);
      }
      lastVersion = state.version;
    }
  }

  function renderSettings() {
    settingsPanel.classList.toggle("hidden", !settingsOpen);
    soundOnEl.checked = !!settings.soundOn;
    renderLive();
  }

  function buzzTeam(team) {
    if (!net) return;
    net.publishAction({ type: "BUZZ", payload: { team: team } });
  }

  settingsToggle.addEventListener("click", function () {
    settingsOpen = !settingsOpen;
    enableTvSound();
    renderSettings();
  });

  soundOnEl.addEventListener("change", function () {
    settings = SurveyNightSettings.setSoundOn(settings, soundOnEl.checked);
    enableTvSound();
    renderSettings();
  });

  if (app) SurveyNightSfx.attachGestureUnlock(app);

  window.addEventListener("keydown", function (event) {
    enableTvSound();
    const team = SurveyNightKeys.teamForKeyEvent(event);
    if (!team) return;
    event.preventDefault();
    buzzTeam(team);
  });

  liveLine.textContent = "connecting";
  fillShareButtons();
  renderShare(null);

  fetch("/lan.json", { cache: "no-store" })
    .then(function (res) {
      return res.ok ? res.json() : null;
    })
    .then(function (lan) {
      shareUrls = Room.shareUrlsForDisplay(window.location.href, lan);
      fillShareButtons();
    })
    .catch(function () {
      shareUrls = Room.shareUrlsForDisplay(window.location.href, null);
      fillShareButtons();
    });

  if (shareHost) {
    shareHost.addEventListener("click", function () {
      copyShare(shareHost, shareUrls.host);
    });
  }
  if (shareTeam) {
    shareTeam.addEventListener("click", function () {
      copyShare(shareTeam, shareUrls.team);
    });
  }

  function applyHouseState(envelope, source) {
    if (!envelope) return;
    const incomingNight = envelope.nightId || 0;
    if (incomingNight && nightId && incomingNight < nightId) return;
    if (incomingNight) nightId = incomingNight;
    if (!openedFresh) {
      const clean =
        !Room.isLiveGame(envelope.game) &&
        !(envelope.seats && (envelope.seats.left || envelope.seats.right));
      if (!clean) {
        render(SurveyNight.createInitialState());
        return;
      }
      openedFresh = true;
      lastVersion = -1;
    }
    if (envelope.settings) settings = SurveyNightSettings.normalize(envelope.settings);
    renderSettings();
    if (source === "house" || source === "restore") {
      if (envelope.game && typeof envelope.game.version === "number") {
        if (lastVersion < 0) lastVersion = envelope.game.version;
      }
    }
    render(envelope.game || SurveyNight.createInitialState());
  }

  function startNewNight() {
    const now = Date.now();
    if (now - lastNewNight < 1000) return;
    lastNewNight = now;
    openedFresh = false;
    function useSnapshot(data) {
      if (!data || !data.snapshot) return;
      openedFresh = true;
      lastVersion = -1;
      applyHouseState(data.snapshot, "house");
    }
    if (typeof fetch === "function") {
      fetch("/house/new-night", { method: "POST", cache: "no-store" })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(useSnapshot)
        .catch(function () {
          if (net) net.publishAction({ type: "NEW_NIGHT" });
        });
      return;
    }
    if (net) net.publishAction({ type: "NEW_NIGHT" });
  }

  net = SurveyNightSync.createRoomSync({
    role: "tv",
    onStatus: function (status) {
      liveStatus = status;
      renderLive();
      if (status === "live") startNewNight();
    },
    onState: function (envelope, source) {
      applyHouseState(envelope, source);
    },
  });

  startNewNight();
  window.addEventListener("pageshow", startNewNight);
  window.addEventListener("focus", startNewNight);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") startNewNight();
  });
  if (app) {
    app.addEventListener("pointerdown", startNewNight);
  }
})();
