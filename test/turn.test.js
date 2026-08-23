"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const fs = require("fs");
const { createGame, canAcceptGuess } = require("../survey-night/js/game.js");

const bank = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../survey-night/data/bank.json"), "utf8")
);

function start() {
  const game = createGame();
  game.dispatch({
    type: "START_GAME",
    payload: { bank, seeded: true, leftName: "Left", rightName: "Right" },
  });
  return game;
}

test("after a hit, the next reveal is the next guess with no confirm", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  game.dispatch({ type: "PLAY" });
  assert.equal(canAcceptGuess(game.getState()), true);

  const first = game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  assert.equal(first.revealed[1], true);
  assert.equal(first.guessReady, true);
  assert.equal(canAcceptGuess(first), true);
  assert.equal(first.error, null);

  const second = game.dispatch({ type: "REVEAL", payload: { index: 2 } });
  assert.equal(second.revealed[2], true);
  assert.equal(second.error, null);
  assert.equal(second.guessReady, true);
  assert.equal(canAcceptGuess(second), true);
});

test("after a hit, a leftover waiting state still takes the next tap as the next guess", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  game.dispatch({ type: "PLAY" });
  const waiting = game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  waiting.guessReady = false;
  const resumed = createGame(waiting);
  const nextTap = resumed.dispatch({ type: "REVEAL", payload: { index: 2 } });
  assert.equal(nextTap.revealed[2], true);
  assert.equal(nextTap.error, null);
  assert.equal(nextTap.guessReady, true);
});

test("after a hit, a strike is the next guess with no Next guess confirm", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  game.dispatch({ type: "PLAY" });
  game.dispatch({ type: "REVEAL", payload: { index: 1 } });
  const struck = game.dispatch({ type: "STRIKE" });
  assert.equal(struck.error, null);
  assert.equal(struck.strikes, 1);
  assert.equal(struck.phase, "playing");
  assert.equal(struck.guessReady, true);
  assert.equal(canAcceptGuess(struck), true);
});

test("host UI has no Next Guess confirm control", () => {
  const host = fs.readFileSync(path.join(__dirname, "../survey-night/js/host.js"), "utf8");
  const hub = fs.readFileSync(path.join(__dirname, "../survey-night/index.html"), "utf8");
  const tv = fs.readFileSync(path.join(__dirname, "../survey-night/js/tv.js"), "utf8");
  assert.equal(/NEXT_GUESS/.test(host), false);
  assert.equal(/Next guess/i.test(host), false);
  assert.equal(/next-guess/i.test(host), false);
  assert.equal(/next guess/i.test(hub), false);
  assert.equal(/next guess when the host continues/i.test(tv), false);
});

test("steal is a single guess", () => {
  const game = start();
  game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  game.dispatch({ type: "REVEAL", payload: { index: 0 } });
  game.dispatch({ type: "PLAY" });
  game.dispatch({ type: "STRIKE" });
  game.dispatch({ type: "STRIKE" });
  const steal = game.dispatch({ type: "STRIKE" });
  assert.equal(steal.phase, "steal");
  assert.equal(canAcceptGuess(steal), true);
  const miss = game.dispatch({ type: "MISS" });
  assert.equal(miss.phase, "round_over");
  assert.equal(canAcceptGuess(miss), false);
});

test("a family phone rename updates only that team and shows for host/TV state", () => {
  const game = start();
  const left = game.dispatch({ type: "RENAME", payload: { leftName: "Pines" } });
  assert.equal(left.teams.left.name, "Pines");
  assert.equal(left.teams.right.name, "Right");
  const right = game.dispatch({ type: "RENAME", payload: { rightName: "Oaks" } });
  assert.equal(right.teams.left.name, "Pines");
  assert.equal(right.teams.right.name, "Oaks");
});

test("face-off: first buzz wins and the other team cannot steal the turn", () => {
  const game = start();
  const first = game.dispatch({ type: "BUZZ", payload: { team: "right" } });
  assert.equal(first.faceOff.turnTeam, "right");
  assert.equal(first.faceOff.firstTeam, "right");
  assert.equal(first.lastEvent.type, "BUZZ");
  const second = game.dispatch({ type: "BUZZ", payload: { team: "left" } });
  assert.equal(second.faceOff.turnTeam, "right");
  assert.ok(second.error);
  assert.equal(canAcceptGuess(second), true);
});
