"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const {
  createGame,
  FAST_MONEY_GOAL,
  MAX_STRIKES,
  SCORING_ROUND_COUNT,
  pickQuestions,
  publicView,
  roundValue,
} = require("../survey-night/js/game.js");

const bank = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../survey-night/data/bank.json"), "utf8")
);

function start(extra = {}) {
  const game = createGame();
  game.dispatch({
    type: "START_GAME",
    payload: {
      bank,
      seeded: extra.seeded !== false,
      leftName: extra.leftName || "Left",
      rightName: extra.rightName || "Right",
    },
  });
  return game;
}

function playFaceOffTopAnswer(game, team = "left") {
  game.dispatch({ type: "BUZZ", payload: { team } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  game.dispatch({ type: "PLAY" });
}

test("extracted bank keeps the seeded sheet and host-key questions", () => {
  assert.equal(bank.rounds.length, 37);
  assert.equal(bank.fastMoney.length, 15);
  assert.equal(bank.seeded.rounds.length, SCORING_ROUND_COUNT);
  assert.equal(bank.seeded.fastMoney.length, 5);
  assert.equal(
    bank.seeded.rounds[0].prompt,
    "Name something people lie about on dating profiles"
  );
  assert.deepEqual(
    bank.seeded.rounds[0].answers.map((a) => [a.text, a.points]),
    [
      ["Their age", 28],
      ["Their height", 24],
      ["Their weight", 15],
      ["Their job", 12],
      ["Their photos", 11],
      ["Their income", 7],
    ]
  );
  assert.equal(bank.seeded.rounds[2].multiplier, 2);
  assert.equal(bank.seeded.rounds[3].multiplier, 3);
  assert.equal(bank.seeded.fastMoney[4].prompt, "Name something people always misplace");
});

test("seeded game loads four scoring rounds then five fast-money questions", () => {
  const game = start();
  const state = game.getState();
  assert.equal(state.product, "Survey Night");
  assert.equal(state.phase, "faceoff");
  assert.equal(state.rounds.length, 4);
  assert.equal(state.fastMoneyQuestions.length, 5);
  assert.equal(state.rounds[0].answers.length, 6);
  assert.ok(state.revealed.every((flag) => flag === false));
});

test("face-off: the #1 answer wins control immediately", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "right" } });
  const afterReveal = game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  assert.equal(afterReveal.faceOff.winner, "right");
  assert.equal(afterReveal.faceOff.awaitingPlayPass, true);
  assert.equal(afterReveal.revealed[0], true);
  const playing = game.dispatch({ type: "PLAY" });
  assert.equal(playing.phase, "playing");
  assert.equal(playing.control, "right");
});

test("face-off: higher survey score wins when both teams are on the board", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 2 } }); // 15 points
  assert.equal(game.getState().faceOff.turnTeam, "right");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } }); // 24 points
  const state = game.getState();
  assert.equal(state.faceOff.winner, "right");
  assert.equal(state.phase, "faceoff");
});

test("face-off: first team holds if the second team misses", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 4 } });
  game.dispatch({ type: "MISS" });
  const state = game.getState();
  assert.equal(state.faceOff.winner, "left");
  assert.equal(state.faceOff.awaitingPlayPass, true);
});

test("face-off: a miss then an on-board answer gives the second team the win", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "MISS" });
  assert.equal(game.getState().faceOff.turnTeam, "right");
  game.dispatch({ type: "REVEAL", payload: { index: 3 } });
  assert.equal(game.getState().faceOff.winner, "right");
});

test("face-off: both teams missing keeps the face-off open", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "MISS" });
  game.dispatch({ type: "MISS" });
  const state = game.getState();
  assert.equal(state.phase, "faceoff");
  assert.equal(state.faceOff.winner, null);
  assert.equal(state.faceOff.firstTeam, null);
  assert.equal(state.faceOff.turnTeam, null);
});

test("face-off winner may pass control to the other team", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  const state = game.dispatch({ type: "PASS" });
  assert.equal(state.control, "right");
  assert.equal(state.phase, "playing");
});

test("three strikes open a steal for the other team", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  const two = game.getState();
  assert.equal(two.strikes, 2);
  assert.equal(two.phase, "playing");
  const three = game.dispatch({ type: "STRIKE" });
  assert.equal(three.strikes, MAX_STRIKES);
  assert.equal(three.phase, "steal");
  assert.equal(three.control, "left");
});

test("a successful steal awards the board (including the steal answer) to the stealing team", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  const stolen = game.dispatch({ type: "REVEAL", payload: { index: 2 } });
  assert.equal(stolen.phase, "round_over");
  assert.equal(stolen.winnerTeamThisRound, "right");
  const expected = (28 + 24 + 15) * 1;
  assert.equal(stolen.teams.right.score, expected);
  assert.equal(stolen.teams.left.score, 0);
});

test("an already-revealed or out-of-range steal attempt does not flip the board", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  const open = game.getState();
  assert.equal(open.phase, "steal");
  assert.equal(open.revealed[0], true);
  assert.equal(open.teams.left.score, 0);
  assert.equal(open.teams.right.score, 0);

  const alreadyUp = game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  assert.equal(alreadyUp.phase, "steal");
  assert.equal(alreadyUp.awarded, false);
  assert.equal(alreadyUp.teams.left.score, 0);
  assert.equal(alreadyUp.teams.right.score, 0);
  assert.ok(alreadyUp.error);

  const outOfRange = game.dispatch({ type: "REVEAL", payload: { index: 8 } });
  assert.equal(outOfRange.phase, "steal");
  assert.equal(outOfRange.awarded, false);
  assert.equal(outOfRange.teams.left.score, 0);
  assert.equal(outOfRange.teams.right.score, 0);
  assert.ok(outOfRange.error);

  const stolen = game.dispatch({ type: "REVEAL", payload: { index: 2 } });
  assert.equal(stolen.phase, "round_over");
  assert.equal(stolen.winnerTeamThisRound, "right");
  assert.equal(stolen.teams.right.score, (28 + 24 + 15) * 1);
  assert.equal(stolen.teams.left.score, 0);
});

test("a failed steal awards the board to the team that was playing", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  const failed = game.dispatch({ type: "MISS" });
  assert.equal(failed.phase, "round_over");
  assert.equal(failed.winnerTeamThisRound, "left");
  assert.equal(failed.teams.left.score, (28 + 24) * 1);
  assert.equal(failed.teams.right.score, 0);
});

test("clearing the board awards the controlling team without a steal", () => {
  const game = start();
  playFaceOffTopAnswer(game, "right");
  for (let i = 1; i < 6; i++) {
    game.dispatch({ type: "REVEAL", payload: { index: i } });
  }
  const state = game.getState();
  assert.equal(state.phase, "round_over");
  assert.equal(state.winnerTeamThisRound, "right");
  assert.equal(state.teams.right.score, 28 + 24 + 15 + 12 + 11 + 7);
});

test("double and triple multipliers apply to the revealed board", () => {
  const game = start();
  // finish round 1 quickly
  playFaceOffTopAnswer(game, "left");
  for (let i = 1; i < 6; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
  game.dispatch({ type: "NEXT_ROUND" });
  playFaceOffTopAnswer(game, "left");
  for (let i = 1; i < 6; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
  game.dispatch({ type: "NEXT_ROUND" });
  assert.equal(game.getState().rounds[2].multiplier, 2);
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "MISS" });
  const doubleRound = game.getState();
  assert.equal(doubleRound.roundIndex, 2);
  assert.equal(roundValue(doubleRound), (30 + 22) * 2);
  assert.equal(doubleRound.teams.left.score - (97 + 98), (30 + 22) * 2);

  game.dispatch({ type: "NEXT_ROUND" });
  playFaceOffTopAnswer(game, "right");
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "MISS" });
  const triple = game.getState();
  assert.equal(triple.rounds[3].multiplier, 3);
  assert.equal(triple.teams.right.score, 38 * 3);
});

test("fast money records hits, misses, blocks duplicates, and uses the 200-point goal", () => {
  const game = start();
  for (let round = 0; round < 4; round++) {
    playFaceOffTopAnswer(game, "left");
    const n = game.getState().rounds[round].answers.length;
    for (let i = 1; i < n; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
    if (round < 3) game.dispatch({ type: "NEXT_ROUND" });
  }
  const mainOver = game.dispatch({ type: "NEXT_ROUND" });
  assert.equal(mainOver.phase, "main_over");
  assert.equal(mainOver.winner, "left");

  game.dispatch({ type: "START_FAST_MONEY" });
  // Player 1: top answers on all five
  for (let q = 0; q < 5; q++) {
    game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  }
  assert.equal(game.getState().fastMoney.stage, "reveal");
  for (let q = 0; q < 4; q++) {
    game.dispatch({ type: "FM_REVEAL" });
  }
  const lastP1 = game.dispatch({ type: "FM_REVEAL" });
  assert.equal(lastP1.fastMoney.player, 1);
  assert.equal(lastP1.fastMoney.stage, "p1_done");
  assert.equal(lastP1.lastEvent.type, "FM_REVEAL_HIT");
  assert.equal(lastP1.lastEvent.detail.player, 1);
  assert.equal(lastP1.lastEvent.detail.qIndex, 4);

  game.dispatch({ type: "FM_START_P2" });
  assert.equal(game.getState().fastMoney.player, 2);
  assert.equal(game.getState().fastMoney.stage, "answer");

  // Player 2: duplicate on Q1, miss on Q2, then answers 1,1,1
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  const dup = game.getState().fastMoney.p2[0];
  assert.equal(dup.duplicate, true);
  assert.equal(dup.points, 0);
  game.dispatch({ type: "MISS" });
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });

  for (let q = 0; q < 5; q++) {
    game.dispatch({ type: "FM_REVEAL" });
  }
  const done = game.getState();
  assert.equal(done.phase, "game_over");
  const p1 = 26 + 29 + 33 + 28 + 34;
  const p2 = 0 + 0 + 28 + 22 + 26;
  assert.equal(done.fastMoney.total, p1 + p2);
  assert.equal(done.fastMoney.won, p1 + p2 >= FAST_MONEY_GOAL);
  assert.ok(p1 + p2 >= FAST_MONEY_GOAL);
});

test("fast money under 200 is a loss", () => {
  const game = start();
  for (let round = 0; round < 4; round++) {
    playFaceOffTopAnswer(game, "right");
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "MISS" });
    if (round < 3) game.dispatch({ type: "NEXT_ROUND" });
    else game.dispatch({ type: "NEXT_ROUND" });
  }
  game.dispatch({ type: "START_FAST_MONEY", payload: { team: "right" } });
  for (let q = 0; q < 5; q++) game.dispatch({ type: "MISS" });
  for (let q = 0; q < 5; q++) game.dispatch({ type: "FM_REVEAL" });
  game.dispatch({ type: "FM_START_P2" });
  for (let q = 0; q < 5; q++) game.dispatch({ type: "MISS" });
  for (let q = 0; q < 5; q++) game.dispatch({ type: "FM_REVEAL" });
  const done = game.getState();
  assert.equal(done.fastMoney.total, 0);
  assert.equal(done.fastMoney.won, false);
  assert.equal(done.phase, "game_over");
});

test("the last P1 fast-money reveal stays public until the host continues to P2", () => {
  const game = start();
  for (let round = 0; round < 4; round++) {
    playFaceOffTopAnswer(game, "left");
    const n = game.getState().rounds[round].answers.length;
    for (let i = 1; i < n; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
    if (round < 3) game.dispatch({ type: "NEXT_ROUND" });
  }
  game.dispatch({ type: "NEXT_ROUND" });
  game.dispatch({ type: "START_FAST_MONEY" });
  for (let q = 0; q < 5; q++) game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  for (let q = 0; q < 4; q++) game.dispatch({ type: "FM_REVEAL" });

  const lastP1 = game.dispatch({ type: "FM_REVEAL" });
  assert.equal(lastP1.fastMoney.player, 1);
  assert.equal(lastP1.fastMoney.stage, "p1_done");
  assert.ok(lastP1.fastMoney.p1.every((slot) => slot.revealed));
  const shown = publicView(lastP1, { host: false }).fastMoney;
  shown.p1.forEach((slot, i) => {
    assert.notEqual(slot.hidden, true);
    assert.equal(slot.revealed, true);
    assert.equal(slot.answerIndex, 0);
    assert.equal(slot.points, lastP1.fastMoney.p1[i].points);
  });

  const p2 = game.dispatch({ type: "FM_START_P2" });
  assert.equal(p2.fastMoney.player, 2);
  assert.equal(p2.fastMoney.stage, "answer");
  const hidden = publicView(p2, { host: false }).fastMoney;
  hidden.p1.forEach((slot) => {
    assert.equal(slot.hidden, true);
    assert.equal(slot.answerIndex, undefined);
  });
});

test("undo restores the prior board and score after a reveal", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  const shown = game.getState();
  assert.equal(shown.phase, "playing");
  assert.equal(shown.revealed[1], true);
  assert.equal(shown.teams.left.score, 0);

  const undone = game.dispatch({ type: "UNDO" });
  assert.equal(undone.phase, "playing");
  assert.equal(undone.control, "left");
  assert.equal(undone.revealed[0], true);
  assert.equal(undone.revealed[1], false);
  assert.equal(undone.strikes, 0);
  assert.equal(undone.awarded, false);
  assert.equal(undone.teams.left.score, 0);
  assert.equal(undone.teams.right.score, 0);
});

test("a failed already-up or out-of-range reveal leaves undo of the last good reveal", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  const afterGood = game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  assert.equal(afterGood.phase, "playing");
  assert.equal(afterGood.revealed[1], true);
  assert.ok(afterGood.undoOf);

  const alreadyUp = game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  assert.ok(alreadyUp.error);
  assert.equal(alreadyUp.revealed[1], true);
  assert.ok(alreadyUp.undoOf);

  const outOfRange = game.dispatch({ type: "REVEAL", payload: { index: 8 } });
  assert.ok(outOfRange.error);
  assert.equal(outOfRange.revealed[1], true);
  assert.ok(outOfRange.undoOf);

  const undone = game.dispatch({ type: "UNDO" });
  assert.equal(undone.phase, "playing");
  assert.equal(undone.revealed[0], true);
  assert.equal(undone.revealed[1], false);
  assert.equal(undone.error, null);
});

test("undo restores the prior strikes after a strike", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  const struck = game.getState();
  assert.equal(struck.strikes, 1);
  assert.equal(struck.phase, "playing");
  assert.equal(struck.revealed[1], true);

  const undone = game.dispatch({ type: "UNDO" });
  assert.equal(undone.phase, "playing");
  assert.equal(undone.strikes, 0);
  assert.equal(undone.revealed[1], true);
  assert.equal(undone.teams.left.score, 0);
  assert.equal(undone.teams.right.score, 0);
});

test("undo takes back a steal that was the last action", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  assert.equal(game.getState().phase, "steal");
  game.dispatch({ type: "REVEAL", payload: { index: 2 } });
  const stolen = game.getState();
  assert.equal(stolen.phase, "round_over");
  assert.equal(stolen.teams.right.score, (28 + 24 + 15) * 1);

  const undone = game.dispatch({ type: "UNDO" });
  assert.equal(undone.phase, "steal");
  assert.equal(undone.awarded, false);
  assert.equal(undone.revealed[2], false);
  assert.equal(undone.revealed[1], true);
  assert.equal(undone.strikes, 3);
  assert.equal(undone.teams.left.score, 0);
  assert.equal(undone.teams.right.score, 0);
});

test("undo is cleared after NEXT_ROUND and START_FAST_MONEY", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  for (let i = 1; i < 6; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
  assert.ok(game.getState().undoOf);
  assert.equal(game.getState().phase, "round_over");
  assert.equal(game.getState().roundIndex, 0);

  const advanced = game.dispatch({ type: "NEXT_ROUND" });
  assert.equal(advanced.phase, "faceoff");
  assert.equal(advanced.roundIndex, 1);
  assert.equal(advanced.undoOf, null);
  const noRewind = game.dispatch({ type: "UNDO" });
  assert.equal(noRewind.roundIndex, 1);
  assert.equal(noRewind.phase, "faceoff");
  assert.equal(noRewind.undoOf, null);
  assert.ok(noRewind.error);

  for (let round = 1; round < 4; round++) {
    playFaceOffTopAnswer(game, "left");
    const n = game.getState().rounds[round].answers.length;
    for (let i = 1; i < n; i++) game.dispatch({ type: "REVEAL", payload: { index: i } });
    game.dispatch({ type: "NEXT_ROUND" });
  }
  const fm = game.dispatch({ type: "START_FAST_MONEY" });
  assert.equal(fm.phase, "fast_money");
  assert.equal(fm.undoOf, null);
  assert.ok(fm.fastMoney);
  const noWipe = game.dispatch({ type: "UNDO" });
  assert.equal(noWipe.phase, "fast_money");
  assert.ok(noWipe.fastMoney);
  assert.equal(noWipe.undoOf, null);
  assert.ok(noWipe.error);
});

test("reset from mid-game returns to a fresh setup without requiring game_over", () => {
  const game = start();
  playFaceOffTopAnswer(game, "left");
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  game.dispatch({ type: "STRIKE" });
  assert.notEqual(game.getState().phase, "game_over");
  assert.notEqual(game.getState().phase, "idle");

  const reset = game.dispatch({ type: "RESET" });
  assert.equal(reset.phase, "idle");
  assert.equal(reset.teams.left.score, 0);
  assert.equal(reset.teams.right.score, 0);
  assert.equal(reset.strikes, 0);
  assert.deepEqual(reset.rounds, []);
  assert.equal(reset.undoOf, null);

  const restarted = game.dispatch({
    type: "START_GAME",
    payload: { bank, seeded: true, leftName: "Left", rightName: "Right" },
  });
  assert.equal(restarted.phase, "faceoff");
  assert.equal(restarted.teams.left.score, 0);
});

test("a tied main game waits for the host to pick who plays fast money", () => {
  const answers = [
    { text: "First", points: 10 },
    { text: "Second", points: 5 },
  ];
  const custom = {
    seeded: {
      rounds: [1, 2, 3, 4].map((n) => ({
        prompt: "Round " + n,
        multiplier: 1,
        answers: answers.map((a) => ({ text: a.text, points: a.points })),
      })),
      fastMoney: [1, 2, 3, 4, 5].map((n) => ({
        prompt: "Fast money " + n,
        answers: [{ text: "Hit", points: 40 }],
      })),
    },
  };
  const game = createGame();
  game.dispatch({
    type: "START_GAME",
    payload: { bank: custom, seeded: true, leftName: "Left", rightName: "Right" },
  });
  for (let round = 0; round < 4; round++) {
    playFaceOffTopAnswer(game, round % 2 === 0 ? "left" : "right");
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "STRIKE" });
    game.dispatch({ type: "MISS" });
    game.dispatch({ type: "NEXT_ROUND" });
  }
  const tied = game.getState();
  assert.equal(tied.phase, "main_over");
  assert.equal(tied.winner, "tie");
  assert.equal(tied.teams.left.score, tied.teams.right.score);

  const withoutPick = game.dispatch({ type: "START_FAST_MONEY" });
  assert.equal(withoutPick.phase, "main_over");
  assert.equal(withoutPick.winner, "tie");
  assert.equal(withoutPick.fastMoney, null);
  assert.ok(withoutPick.error);

  const picked = game.dispatch({
    type: "START_FAST_MONEY",
    payload: { team: "right" },
  });
  assert.equal(picked.phase, "fast_money");
  assert.equal(picked.fastMoney.team, "right");
  assert.equal(picked.error, null);
});

test("random bank draw still yields three or more scoring rounds plus fast money", () => {
  let n = 0;
  const rng = () => {
    n += 1;
    return (n * 0.37) % 1;
  };
  const picked = pickQuestions(bank, { seeded: false, rng });
  assert.ok(picked.rounds.length >= 3);
  assert.equal(picked.rounds.length, 4);
  assert.equal(picked.fastMoney.length, 5);
  assert.deepEqual(
    picked.rounds.map((r) => r.multiplier),
    [1, 1, 2, 3]
  );
  picked.rounds.forEach((round) => {
    assert.ok(round.prompt.startsWith("Name"));
    assert.ok(round.answers.length >= 4);
  });
});
