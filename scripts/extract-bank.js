#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

function parseQuestions(html) {
  const blocks = html.split(/<div style="break-inside:avoid;margin-bottom:22px">/).slice(1);
  const questions = [];
  for (const block of blocks) {
    const promptMatch = block.match(
      /<span style="font-weight:800;font-size:19px">([^<]+)<\/span>/
    );
    if (!promptMatch) continue;
    const prompt = decode(promptMatch[1].trim());
    const answers = [];
    const answerRe =
      /<span style="width:20px;color:#8a6210;font-weight:800">(\d+)<\/span><span style="flex:1;border-bottom:1px dotted #c9b878;padding-bottom:2px">([^<]+)<\/span><span style="font-weight:800">(\d+)<\/span>/g;
    let m;
    while ((m = answerRe.exec(block))) {
      answers.push({ text: decode(m[2].trim()), points: Number(m[3]) });
    }
    if (answers.length) questions.push({ prompt, answers });
  }
  return questions;
}

function decode(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseSeededGame(html) {
  const roundRe =
    /ROUND (\d+) \((\d+)×\)[\s\S]*?<span style="font-weight:800;font-size:19px">([^<]+)<\/span>/g;
  const rounds = [];
  let m;
  while ((m = roundRe.exec(html))) {
    rounds.push({
      number: Number(m[1]),
      multiplier: Number(m[2]),
      prompt: decode(m[3].trim()),
    });
  }
  const questions = parseQuestions(html);
  const roundQuestions = questions.slice(0, rounds.length).map((q, i) => ({
    ...q,
    multiplier: rounds[i].multiplier,
  }));
  const fastMoney = questions.slice(rounds.length);
  return { rounds: roundQuestions, fastMoney };
}

function main() {
  const root = path.resolve(__dirname, "..");
  const gameSheet = fs.readFileSync(path.join(root, "Game Sheet -phone-.html"), "utf8");
  const hostKey = fs.readFileSync(path.join(root, "Host Answer Key -phone-.html"), "utf8");

  const fastSplit = hostKey.split(/FAST MONEY/);
  const hostRounds = parseQuestions(fastSplit[0]);
  const hostFastMoney = parseQuestions(fastSplit.slice(1).join("FAST MONEY"));
  const seeded = parseSeededGame(gameSheet);

  const bank = {
    source: "Extracted from the existing host answer key and seeded game sheet.",
    rounds: hostRounds,
    fastMoney: hostFastMoney,
    seeded,
  };

  const out = path.join(root, "survey-night", "data", "bank.json");
  fs.writeFileSync(out, JSON.stringify(bank, null, 2) + "\n");
  console.log(
    `Wrote ${out}: ${hostRounds.length} round questions, ${hostFastMoney.length} fast-money questions, seeded ${seeded.rounds.length} rounds + ${seeded.fastMoney.length} FM.`
  );
}

main();
