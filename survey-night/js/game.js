/**
 * Survey Night — pure game engine (no DOM, no audio files).
 * Classic survey-show rules: face-off, play/pass, three strikes, steal,
 * multiplied scoring rounds, then fast money.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SurveyNight = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TEAMS = ["left", "right"];
  const FAST_MONEY_GOAL = 200;
  const MAX_STRIKES = 3;
  const DEFAULT_MULTIPLIERS = [1, 1, 2, 3];
  const SCORING_ROUND_COUNT = 4;
  const FAST_MONEY_COUNT = 5;

  function opposite(team) {
    return team === "left" ? "right" : "left";
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function currentRound(state) {
    return state.rounds[state.roundIndex] || null;
  }

  function revealedPoints(state) {
    const round = currentRound(state);
    if (!round) return 0;
    return round.answers.reduce(
      (sum, answer, i) => sum + (state.revealed[i] ? answer.points : 0),
      0
    );
  }

  function roundValue(state) {
    const round = currentRound(state);
    if (!round) return 0;
    return revealedPoints(state) * (round.multiplier || 1);
  }

  function allRevealed(state) {
    return state.revealed.length > 0 && state.revealed.every(Boolean);
  }

  function emptyGuesses() {
    return { left: null, right: null };
  }

  function makeRevealed(count) {
    return Array.from({ length: count }, () => false);
  }

  function emptyFmSlot() {
    return {
      answerIndex: undefined,
      points: 0,
      duplicate: false,
      revealed: false,
    };
  }

  function shuffle(items, rng) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function pickQuestions(bank, { seeded = true, rng = Math.random } = {}) {
    if (seeded && bank.seeded && bank.seeded.rounds && bank.seeded.fastMoney) {
      return {
        rounds: bank.seeded.rounds.map((round) => ({
          prompt: round.prompt,
          answers: round.answers.slice(),
          multiplier: round.multiplier,
        })),
        fastMoney: bank.seeded.fastMoney.map((q) => ({
          prompt: q.prompt,
          answers: q.answers.slice(),
        })),
      };
    }
    if (!bank.rounds || bank.rounds.length < SCORING_ROUND_COUNT) {
      throw new Error("Question bank does not have enough scoring rounds.");
    }
    if (!bank.fastMoney || bank.fastMoney.length < FAST_MONEY_COUNT) {
      throw new Error("Question bank does not have enough fast-money questions.");
    }
    const rounds = shuffle(bank.rounds, rng)
      .slice(0, SCORING_ROUND_COUNT)
      .map((q, i) => ({
        prompt: q.prompt,
        answers: q.answers.slice(),
        multiplier: DEFAULT_MULTIPLIERS[i],
      }));
    const fastMoney = shuffle(bank.fastMoney, rng)
      .slice(0, FAST_MONEY_COUNT)
      .map((q) => ({ prompt: q.prompt, answers: q.answers.slice() }));
    return { rounds, fastMoney };
  }

  function beginRound(state) {
    const round = currentRound(state);
    state.phase = "faceoff";
    state.revealed = makeRevealed(round.answers.length);
    state.strikes = 0;
    state.control = null;
    state.awarded = false;
    state.guessReady = false;
    state.faceOff = {
      firstTeam: null,
      turnTeam: null,
      guesses: emptyGuesses(),
      winner: null,
      awaitingPlayPass: false,
    };
  }

  function createInitialState() {
    return {
      version: 0,
      product: "Survey Night",
      phase: "idle",
      teams: {
        left: { name: "Team 1", score: 0 },
        right: { name: "Team 2", score: 0 },
      },
      rounds: [],
      fastMoneyQuestions: [],
      roundIndex: 0,
      revealed: [],
      strikes: 0,
      control: null,
      awarded: false,
      faceOff: {
        firstTeam: null,
        turnTeam: null,
        guesses: emptyGuesses(),
        winner: null,
        awaitingPlayPass: false,
      },
      guessReady: false,
      lastEvent: { type: "IDLE", detail: null },
      fastMoney: null,
      winner: null,
      error: null,
      undoOf: null,
    };
  }

  function setEvent(state, type, detail) {
    state.lastEvent = { type, detail: detail || null };
  }

  function fail(state, message) {
    state.error = message;
    setEvent(state, "ERROR", { message });
    return state;
  }

  function snapshotForUndo(state) {
    const snap = clone(state);
    delete snap.undoOf;
    return snap;
  }

  function attachUndo(before, after) {
    if (after.error) return after;
    after.undoOf = snapshotForUndo(before);
    return after;
  }

  function applyUndo(state, version) {
    if (!state.undoOf) return fail(state, "Nothing to undo.");
    const restored = clone(state.undoOf);
    restored.version = version;
    restored.undoOf = null;
    restored.error = null;
    setEvent(restored, "UNDO", {});
    return restored;
  }

  function awardIfNeeded(state, team) {
    if (state.awarded) return;
    const points = roundValue(state);
    state.teams[team].score += points;
    state.awarded = true;
    state.winnerTeamThisRound = team;
    state.phase = "round_over";
    setEvent(state, "ROUND_AWARDED", { team, points });
  }

  function resolveFaceOff(state) {
    const fo = state.faceOff;
    const current = fo.turnTeam;
    const guess = fo.guesses[current];
    if (!guess) return;

    if (guess.index === 0) {
      fo.winner = current;
      fo.awaitingPlayPass = true;
      fo.turnTeam = null;
      setEvent(state, "FACEOFF_WON", { team: current, reason: "top_answer" });
      return;
    }

    const other = opposite(current);
    if (!fo.guesses[other]) {
      fo.turnTeam = other;
      setEvent(state, guess.index == null ? "FACEOFF_MISS" : "FACEOFF_ON_BOARD", {
        team: current,
        index: guess.index,
      });
      return;
    }

    const left = fo.guesses.left;
    const right = fo.guesses.right;
    if (left.points === 0 && right.points === 0) {
      fo.guesses = emptyGuesses();
      fo.firstTeam = null;
      fo.turnTeam = null;
      fo.winner = null;
      fo.awaitingPlayPass = false;
      setEvent(state, "FACEOFF_BOTH_MISS", {});
      return;
    }

    let winner;
    if (left.points > right.points) winner = "left";
    else if (right.points > left.points) winner = "right";
    else winner = fo.firstTeam;

    fo.winner = winner;
    fo.awaitingPlayPass = true;
    fo.turnTeam = null;
    setEvent(state, "FACEOFF_WON", { team: winner, reason: "higher_or_held" });
  }

  function revealAnswer(state, index) {
    const round = currentRound(state);
    if (!round || index < 0 || index >= round.answers.length) {
      fail(state, "That answer is not on the board.");
      return null;
    }
    if (state.revealed[index]) {
      fail(state, "That answer is already showing.");
      return null;
    }
    state.revealed[index] = true;
    state.error = null;
    return round.answers[index];
  }

  function applyBuzz(state, team) {
    if (state.phase !== "faceoff") return fail(state, "Face-off is not active.");
    if (state.faceOff.awaitingPlayPass) return fail(state, "Face-off already has a winner.");
    if (!TEAMS.includes(team)) return fail(state, "Unknown team.");
    if (state.faceOff.turnTeam) return fail(state, "A team is already answering.");
    if (state.faceOff.guesses[team]) return fail(state, "That team already answered.");
    if (!state.faceOff.firstTeam) state.faceOff.firstTeam = team;
    state.faceOff.turnTeam = team;
    state.guessReady = true;
    state.error = null;
    setEvent(state, "BUZZ", { team });
    return state;
  }

  function applyFaceOffGuess(state, indexOrNull) {
    if (state.phase !== "faceoff") return fail(state, "Face-off is not active.");
    const team = state.faceOff.turnTeam;
    if (!team) return fail(state, "Buzz a team first.");
    if (!state.guessReady) return fail(state, "That team already used its guess.");
    if (state.faceOff.guesses[team]) return fail(state, "That team already guessed.");

    if (indexOrNull == null) {
      state.faceOff.guesses[team] = { index: null, points: 0 };
      state.guessReady = false;
      resolveFaceOff(state);
      if (state.phase === "faceoff" && state.faceOff.turnTeam && !state.faceOff.awaitingPlayPass) {
        state.guessReady = true;
      }
      return state;
    }

    const answer = revealAnswer(state, indexOrNull);
    if (state.error && !state.revealed[indexOrNull]) return state;
    if (!answer) return state;
    state.faceOff.guesses[team] = { index: indexOrNull, points: answer.points };
    state.guessReady = false;
    resolveFaceOff(state);
    if (state.phase === "faceoff" && state.faceOff.turnTeam && !state.faceOff.awaitingPlayPass) {
      state.guessReady = true;
    }
    return state;
  }

  function applyPlayOrPass(state, play) {
    if (state.phase !== "faceoff" || !state.faceOff.awaitingPlayPass) {
      return fail(state, "No face-off winner to play or pass.");
    }
    const winner = state.faceOff.winner;
    state.control = play ? winner : opposite(winner);
    state.phase = "playing";
    state.faceOff.awaitingPlayPass = false;
    state.guessReady = true;
    state.error = null;
    setEvent(state, play ? "PLAY" : "PASS", { control: state.control, winner });
    if (allRevealed(state)) awardIfNeeded(state, state.control);
    return state;
  }

  function takePlayingGuess(state) {
    if (state.phase !== "playing") return false;
    if (state.awarded) return false;
    state.guessReady = true;
    return true;
  }

  function applyPlayingReveal(state, index) {
    if (state.phase !== "playing") return fail(state, "A team is not playing the board.");
    if (!takePlayingGuess(state)) return fail(state, "This round is already scored.");
    const answer = revealAnswer(state, index);
    if (!answer) return state;
    setEvent(state, "REVEAL", { index, points: answer.points, text: answer.text });
    if (allRevealed(state)) {
      awardIfNeeded(state, state.control);
      state.guessReady = false;
    } else {
      state.guessReady = true;
    }
    return state;
  }

  function applyStrike(state) {
    if (state.phase !== "playing") return fail(state, "Strikes only count while a team is playing.");
    if (!takePlayingGuess(state)) return fail(state, "This round is already scored.");
    state.strikes += 1;
    state.error = null;
    if (state.strikes >= MAX_STRIKES) {
      state.phase = "steal";
      state.guessReady = true;
      setEvent(state, "STEAL_OPEN", { strikes: state.strikes, defending: state.control });
    } else {
      state.guessReady = true;
      setEvent(state, "STRIKE", { strikes: state.strikes });
    }
    return state;
  }

  function applySteal(state, indexOrNull) {
    if (state.phase !== "steal") return fail(state, "Steal is not open.");
    if (!state.guessReady) return fail(state, "Steal already used its guess.");
    const stealing = opposite(state.control);
    if (indexOrNull == null) {
      state.guessReady = false;
      awardIfNeeded(state, state.control);
      setEvent(state, "STEAL_FAIL", { team: stealing, points: roundValue(state) });
      return state;
    }
    const answer = revealAnswer(state, indexOrNull);
    if (!answer) {
      return state;
    }
    state.guessReady = false;
    awardIfNeeded(state, stealing);
    setEvent(state, "STEAL_SUCCESS", {
      team: stealing,
      index: indexOrNull,
      points: roundValue(state),
    });
    return state;
  }

  function applyNextGuess(state) {
    if (state.phase !== "playing") return fail(state, "Guesses are only while a team is playing.");
    if (state.awarded) return fail(state, "This round is already scored.");
    state.guessReady = true;
    state.error = null;
    return state;
  }

  function canAcceptGuess(state) {
    if (!state) return false;
    if (state.phase === "faceoff") {
      return !!(
        state.guessReady &&
        state.faceOff &&
        state.faceOff.turnTeam &&
        !state.faceOff.awaitingPlayPass
      );
    }
    if (state.phase === "playing") {
      return !state.awarded;
    }
    if (state.phase === "steal") {
      return !!state.guessReady;
    }
    if (state.phase === "fast_money" && state.fastMoney && state.fastMoney.stage === "answer") {
      return true;
    }
    return false;
  }

  function applyNextRound(state) {
    if (state.phase !== "round_over") return fail(state, "Finish the current round first.");
    if (state.roundIndex + 1 < state.rounds.length) {
      state.roundIndex += 1;
      beginRound(state);
      setEvent(state, "NEXT_ROUND", { roundIndex: state.roundIndex });
      return state;
    }
    const left = state.teams.left.score;
    const right = state.teams.right.score;
    state.winner = left === right ? "tie" : left > right ? "left" : "right";
    state.phase = "main_over";
    setEvent(state, "MAIN_OVER", { winner: state.winner });
    return state;
  }

  function fmTotal(fm) {
    return fm.p1.concat(fm.p2).reduce((sum, slot) => sum + (slot.points || 0), 0);
  }

  function applyStartFastMoney(state, team) {
    if (state.phase !== "main_over" && state.phase !== "round_over") {
      return fail(state, "Finish scoring rounds before fast money.");
    }
    if (state.phase === "round_over") {
      if (state.roundIndex + 1 < state.rounds.length) {
        return fail(state, "Play every scoring round before fast money.");
      }
      const tiedNow = state.teams.left.score === state.teams.right.score;
      if (tiedNow && team !== "left" && team !== "right") {
        return fail(state, "Tie game. Pick a team for fast money.");
      }
      applyNextRound(state);
    }
    let playing;
    if (state.winner === "tie") {
      if (team !== "left" && team !== "right") {
        return fail(state, "Tie game. Pick a team for fast money.");
      }
      playing = team;
    } else {
      playing = state.winner;
    }
    state.phase = "fast_money";
    state.fastMoney = {
      team: playing,
      player: 1,
      qIndex: 0,
      stage: "answer",
      p1: state.fastMoneyQuestions.map(() => emptyFmSlot()),
      p2: state.fastMoneyQuestions.map(() => emptyFmSlot()),
      goal: FAST_MONEY_GOAL,
      total: 0,
      won: null,
    };
    setEvent(state, "FAST_MONEY_START", { team: playing });
    return state;
  }

  function currentFmPlayerSlots(fm) {
    return fm.player === 1 ? fm.p1 : fm.p2;
  }

  function applyFmAnswer(state, indexOrNull) {
    if (state.phase !== "fast_money") return fail(state, "Fast money is not active.");
    const fm = state.fastMoney;
    if (fm.stage !== "answer") return fail(state, "Record answers in the answer stage.");
    const question = state.fastMoneyQuestions[fm.qIndex];
    const slots = currentFmPlayerSlots(fm);
    const slot = slots[fm.qIndex];

    if (indexOrNull == null) {
      slot.answerIndex = null;
      slot.points = 0;
      slot.duplicate = false;
      setEvent(state, "FM_MISS", { player: fm.player, qIndex: fm.qIndex });
    } else {
      if (indexOrNull < 0 || indexOrNull >= question.answers.length) {
        return fail(state, "That fast-money answer is not on the board.");
      }
      const usedByP1 =
        fm.player === 2 && fm.p1[fm.qIndex].answerIndex === indexOrNull;
      if (usedByP1) {
        slot.answerIndex = indexOrNull;
        slot.points = 0;
        slot.duplicate = true;
        setEvent(state, "FM_DUPLICATE", { player: 2, qIndex: fm.qIndex, index: indexOrNull });
      } else {
        slot.answerIndex = indexOrNull;
        slot.points = question.answers[indexOrNull].points;
        slot.duplicate = false;
        setEvent(state, "FM_HIT", {
          player: fm.player,
          qIndex: fm.qIndex,
          index: indexOrNull,
          points: slot.points,
        });
      }
    }

    if (fm.qIndex + 1 < state.fastMoneyQuestions.length) {
      fm.qIndex += 1;
    } else {
      fm.stage = "reveal";
      fm.qIndex = 0;
    }
    fm.total = fmTotal(fm);
    return state;
  }

  function applyFmReveal(state) {
    if (state.phase !== "fast_money") return fail(state, "Fast money is not active.");
    const fm = state.fastMoney;
    if (fm.stage !== "reveal") return fail(state, "Reveal after answers are recorded.");
    const slots = currentFmPlayerSlots(fm);
    const slot = slots[fm.qIndex];
    slot.revealed = true;
    const question = state.fastMoneyQuestions[fm.qIndex];
    const text =
      slot.answerIndex == null ? null : question.answers[slot.answerIndex].text;
    setEvent(state, slot.points ? "FM_REVEAL_HIT" : "FM_REVEAL_MISS", {
      player: fm.player,
      qIndex: fm.qIndex,
      points: slot.points,
      duplicate: slot.duplicate,
      text,
    });

    if (fm.qIndex + 1 < slots.length) {
      fm.qIndex += 1;
    } else if (fm.player === 1) {
      fm.stage = "p1_done";
    } else {
      fm.total = fmTotal(fm);
      fm.won = fm.total >= FAST_MONEY_GOAL;
      fm.stage = "done";
      state.phase = "game_over";
      setEvent(state, fm.won ? "FM_WIN" : "FM_LOSE", { total: fm.total });
    }
    fm.total = fmTotal(fm);
    return state;
  }

  function applyFmStartP2(state) {
    if (state.phase !== "fast_money") return fail(state, "Fast money is not active.");
    const fm = state.fastMoney;
    if (!fm || fm.stage !== "p1_done") return fail(state, "Finish player 1 reveals first.");
    fm.player = 2;
    fm.qIndex = 0;
    fm.stage = "answer";
    setEvent(state, "FM_P2_START", { player: 2 });
    return state;
  }

  function reduce(state, action) {
    const next = clone(state);
    next.error = null;
    next.version = (state.version || 0) + 1;
    next.undoOf = null;
    const type = action && action.type;
    const payload = (action && action.payload) || {};

    function done(after) {
      if (after && after.error) {
        after.undoOf = state.undoOf ? clone(state.undoOf) : null;
      }
      return after;
    }

    switch (type) {
      case "START_GAME": {
        const picked = pickQuestions(payload.bank, {
          seeded: payload.seeded !== false,
          rng: payload.rng || Math.random,
        });
        const fresh = createInitialState();
        fresh.version = next.version;
        fresh.teams.left.name = payload.leftName || "Team 1";
        fresh.teams.right.name = payload.rightName || "Team 2";
        fresh.rounds = picked.rounds;
        fresh.fastMoneyQuestions = picked.fastMoney;
        fresh.roundIndex = 0;
        beginRound(fresh);
        setEvent(fresh, "START_GAME", { seeded: payload.seeded !== false });
        return done(fresh);
      }
      case "BUZZ":
        return done(applyBuzz(next, payload.team));
      case "REVEAL": {
        const phase = next.phase;
        let after;
        if (phase === "faceoff") after = applyFaceOffGuess(next, payload.index);
        else if (phase === "playing") after = applyPlayingReveal(next, payload.index);
        else if (phase === "steal") after = applySteal(next, payload.index);
        else if (phase === "fast_money") after = applyFmAnswer(next, payload.index);
        else after = fail(next, "Cannot reveal right now.");
        if (phase === "playing" || phase === "steal" || phase === "faceoff") {
          return done(attachUndo(state, after));
        }
        return done(after);
      }
      case "MISS": {
        const phase = next.phase;
        let after;
        if (phase === "faceoff") after = applyFaceOffGuess(next, null);
        else if (phase === "playing") after = applyStrike(next);
        else if (phase === "steal") after = applySteal(next, null);
        else if (phase === "fast_money") after = applyFmAnswer(next, null);
        else after = fail(next, "Cannot miss right now.");
        if (phase === "playing" || phase === "steal") {
          return done(attachUndo(state, after));
        }
        return done(after);
      }
      case "STRIKE":
        return done(attachUndo(state, applyStrike(next)));
      case "PLAY":
        return done(applyPlayOrPass(next, true));
      case "PASS":
        return done(applyPlayOrPass(next, false));
      case "NEXT_GUESS":
        return done(applyNextGuess(next));
      case "NEXT_ROUND":
        return done(applyNextRound(next));
      case "START_FAST_MONEY":
        return done(applyStartFastMoney(next, payload.team));
      case "FM_REVEAL":
        return done(applyFmReveal(next));
      case "FM_START_P2":
        return done(applyFmStartP2(next));
      case "UNDO":
        if (!state.undoOf) return done(fail(next, "Nothing to undo."));
        return done(applyUndo(state, next.version));
      case "RENAME":
        if (payload.leftName) next.teams.left.name = payload.leftName;
        if (payload.rightName) next.teams.right.name = payload.rightName;
        setEvent(next, "RENAME", payload);
        return done(next);
      case "RESET": {
        const fresh = createInitialState();
        fresh.version = next.version;
        setEvent(fresh, "RESET", {});
        return done(fresh);
      }
      default:
        return done(fail(next, "Unknown action."));
    }
  }

  function createGame(optionalState) {
    let state = optionalState ? clone(optionalState) : createInitialState();
    return {
      getState() {
        return clone(state);
      },
      dispatch(action) {
        state = reduce(state, action);
        return clone(state);
      },
    };
  }

  function publicView(state, { host = false } = {}) {
    const round = currentRound(state);
    const view = clone(state);
    if (!host && round) {
      view.answers = round.answers.map((answer, i) =>
        state.revealed[i]
          ? { text: answer.text, points: answer.points, revealed: true }
          : { text: null, points: null, revealed: false }
      );
    } else if (round) {
      view.answers = round.answers.map((answer, i) => ({
        text: answer.text,
        points: answer.points,
        revealed: !!state.revealed[i],
      }));
    }
    view.boardPoints = revealedPoints(state);
    view.roundScore = roundValue(state);
    if (!host && state.fastMoney && state.fastMoney.player === 2 && state.fastMoney.stage === "answer") {
      view.fastMoney = clone(state.fastMoney);
      view.fastMoney.p1 = view.fastMoney.p1.map((slot) => ({
        ...slot,
        answerIndex: undefined,
        points: 0,
        hidden: true,
      }));
    }
    return view;
  }

  return {
    FAST_MONEY_GOAL,
    MAX_STRIKES,
    SCORING_ROUND_COUNT,
    createInitialState,
    createGame,
    reduce,
    pickQuestions,
    opposite,
    publicView,
    revealedPoints,
    roundValue,
    canAcceptGuess,
  };
});
