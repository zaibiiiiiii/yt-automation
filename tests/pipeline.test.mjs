import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ROOT_DIR, readJson, writeJson } from "../src/core/env.mjs";
import {
  canUploadToday,
  checkKillSwitch,
  recordApiResult,
  recordQaResult,
  recordRetentionMetric,
  recordStrike,
  recordUploadQuota,
} from "../src/core/guardrails.mjs";
import { classifyComment } from "../src/modules/moderate.mjs";
import { routeForApproval } from "../src/modules/router.mjs";
import { scoreAndSelectTopics } from "../src/modules/scorer.mjs";
import { enforceClaimSourcing } from "../src/modules/script.mjs";
import { validateImagesManifest } from "../src/modules/visuals.mjs";

test("scorer filters blocklist, dedupes, and respects 14-day buffer", () => {
  const origHistory = readJson("state/history.json", null);
  writeJson("state/history.json", {
    published: [
      {
        id: "old1",
        title: "Already Covered Finance Collapse",
        url: "https://example.com/old1",
        ts: new Date().toISOString(),
      },
    ],
  });

  const selected = scoreAndSelectTopics([
    {
      id: "bad1",
      title: "Clickbait giveaway free money",
      url: "https://example.com/bad1",
      source: "rss",
      publishedAt: new Date().toISOString(),
      engagement: 999,
    },
    {
      id: "dup1",
      title: "Already Covered Finance Collapse",
      url: "https://example.com/old1",
      source: "hn",
      publishedAt: new Date().toISOString(),
      engagement: 500,
    },
    {
      id: "good1",
      title: "1914 Border Crisis Reshapes Geopolitics",
      url: "https://example.com/good1",
      source: "hn",
      publishedAt: new Date().toISOString(),
      engagement: 300,
    },
    {
      id: "good1b",
      title: "1914 Border Crisis Reshapes Geopolitics",
      url: "https://example.com/good1b",
      source: "rss",
      publishedAt: new Date().toISOString(),
      engagement: 250,
    },
  ]);

  assert.equal(selected.length, 1);
  assert.equal(selected[0].id, "good1");
  assert.equal(selected[0].sourceCount, 2);

  if (origHistory) writeJson("state/history.json", origHistory);
  else fs.rmSync(path.join(ROOT_DIR, "state/history.json"), { force: true });
});

test("script drops unsourced claims", () => {
  const sources = [{ id: "SRC-1", name: "hn", url: "https://example.com" }];
  const kept = enforceClaimSourcing(
    [
      { text: "Verified claim", sourceId: "SRC-1" },
      { text: "Hallucinated claim", sourceId: "SRC-99" },
      { text: "No source at all" },
    ],
    sources,
    "test_vid"
  );
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, "Verified claim");
});

test("visuals rejects year > sceneYear, bad license, missing source, or modern people", () => {
  assert.throws(() =>
    validateImagesManifest(
      [
        {
          id: "bad",
          year: 2024,
          sceneYear: 1914,
          license: "unknown",
          source: "",
          noModernIdentifiablePeople: false,
        },
      ],
      "test_vid"
    )
  );

  const ok = validateImagesManifest(
    [
      {
        id: "good",
        year: 1914,
        sceneYear: 1914,
        license: "PDM",
        source: "https://openverse.org/1914",
        noModernIdentifiablePeople: true,
      },
    ],
    "test_vid"
  );
  assert.equal(ok.length, 1);
});

test("router holds sensitive topics until approved.flag exists", () => {
  const vid = "test_sensitive_1";
  const queueDir = path.join(ROOT_DIR, "queue", vid);
  fs.rmSync(queueDir, { recursive: true, force: true });

  const held = routeForApproval({
    videoId: vid,
    scriptObj: { title: "1941 Eastern Front War", fullNarration: "Hitler invaded in 1941." },
    renderResult: {},
    visuals: [],
  });
  assert.equal(held.approved, false);

  fs.writeFileSync(path.join(queueDir, "approved.flag"), "ok");
  const approved = routeForApproval({
    videoId: vid,
    scriptObj: { title: "1941 Eastern Front War", fullNarration: "Hitler invaded in 1941." },
    renderResult: {},
    visuals: [],
  });
  assert.equal(approved.approved, true);
  fs.rmSync(queueDir, { recursive: true, force: true });
});

test("moderate holds spam/links/slurs, skips hostile/political, replies low-risk", () => {
  assert.equal(classifyComment("Free crypto https://bit.ly/x").action, "hold");
  assert.equal(classifyComment("This is political propaganda").action, "skip");
  assert.equal(classifyComment("Great map animation!").action, "reply");
});

test("kill switch trips on strikes, QA streak, API error streak, retention collapse, and quota cap", () => {
  const gPath = path.join(ROOT_DIR, "state/guardrails.json");
  const qPath = path.join(ROOT_DIR, "state/quota.json");
  fs.rmSync(gPath, { force: true });
  fs.rmSync(qPath, { force: true });

  assert.equal(checkKillSwitch().tripped, false);

  recordQaResult(false);
  recordQaResult(false);
  recordQaResult(false);
  assert.equal(checkKillSwitch().tripped, true);
  recordQaResult(true);
  assert.equal(checkKillSwitch().tripped, false);

  for (let i = 0; i < 5; i++) recordApiResult(false);
  assert.equal(checkKillSwitch().tripped, true);
  recordApiResult(true);

  recordRetentionMetric(12.0);
  assert.equal(checkKillSwitch().tripped, true);
  recordRetentionMetric(55.0);

  recordStrike(1);
  assert.equal(checkKillSwitch().tripped, true);

  assert.equal(canUploadToday().allowed, true);
  recordUploadQuota();
  recordUploadQuota();
  assert.equal(canUploadToday().allowed, false);

  fs.rmSync(gPath, { force: true });
  fs.rmSync(qPath, { force: true });
});
