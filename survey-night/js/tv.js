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
  const settingsToggle = document.getElementById("settingsToggle");
  const settingsPanel = document.getElementById("settingsPanel");
  const soundOnEl = document.getElementById("soundOn");
  const armSound = document.getElementById("armSound");

  let lastVersion = -1;
  let settings = SurveyNightSettings.defaults();
  let settingsOpen = false;
  let soundArmed = false;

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
    if (state.phase === "faceoff") return "Face-off. First answer on the board can take control.";
    if (state.phase === "playing") {
      return state.teams[state.control].name + " has the board.";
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

  function render(state) {
    if (!state) return;
    leftName.textContent = state.teams.left.name;
    rightName.textContent = state.teams.right.name;
    leftScore.textContent = String(state.teams.left.score);
    rightScore.textContent = String(state.teams.right.score);
    teamLeft.classList.toggle("control", state.control === "left");
    teamRight.classList.toggle("control", state.control === "right");
    roundPill.textContent = phaseLabel(state);

    const round = state.rounds[state.roundIndex];
    if (state.phase === "fast_money" || state.phase === "game_over") {
      const fm = state.fastMoney;
      const q = state.fastMoneyQuestions[fm ? fm.qIndex : 0];
      question.textContent = q ? q.prompt : "Fast money";
    } else {
      question.textContent = round ? round.prompt : "Open the host phone view to start a game.";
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

    if (state.version !== lastVersion) {
      const type = state.lastEvent && state.lastEvent.type;
      if (type && settings.soundOn && soundArmed) {
        SurveyNightSfx.playForEvent(type);
      }
      lastVersion = state.version;
    }
  }

  function renderSettings() {
    settingsPanel.classList.toggle("hidden", !settingsOpen);
    soundOnEl.checked = !!settings.soundOn;
    armSound.textContent = soundArmed ? "TV sound armed" : "Arm TV sound";
  }

  settingsToggle.addEventListener("click", function () {
    settingsOpen = !settingsOpen;
    renderSettings();
  });

  soundOnEl.addEventListener("change", function () {
    settings = settingsSync.set(SurveyNightSettings.setSoundOn(settings, soundOnEl.checked));
    renderSettings();
  });

  armSound.addEventListener("click", function () {
    SurveyNightSfx.unlock();
    soundArmed = true;
    renderSettings();
  });

  const settingsSync = SurveyNightSettings.createSettingsSync(function (next) {
    settings = next;
    renderSettings();
  });
  settings = settingsSync.get();
  renderSettings();

  SurveyNightSync.createSync(function (state, source) {
    if (source === "restore") {
      lastVersion = state.version || 0;
    }
    render(state);
  });
})();
