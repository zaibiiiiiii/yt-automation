import fs from "node:fs";
import path from "node:path";
import { ROOT_DIR, getSettings, readJson, todayIsoDate, writeJson } from "./env.mjs";

const GUARDRAILS_PATH = "state/guardrails.json";
const QUOTA_PATH = "state/quota.json";

export function getGuardrailsState() {
  return readJson(GUARDRAILS_PATH, {
    strikes: 0,
    qaFailStreak: 0,
    apiErrorStreak: 0,
    lastAvgRetentionPct: null,
    trippedReason: null,
    updatedAt: null,
  });
}

export function checkKillSwitch() {
  if (process.env.KILL_SWITCH === "true") {
    return { tripped: true, reason: "KILL_SWITCH env var is true" };
  }
  if (fs.existsSync(path.join(ROOT_DIR, "state", "KILL_SWITCH.flag"))) {
    return { tripped: true, reason: "state/KILL_SWITCH.flag file exists" };
  }

  const settings = getSettings();
  const ks = settings.killSwitch || {};
  const state = getGuardrailsState();

  if (state.strikes > 0) {
    return { tripped: true, reason: `Channel strikes detected (${state.strikes})` };
  }
  if (state.qaFailStreak >= (ks.maxQaFailStreak ?? 3)) {
    return { tripped: true, reason: `QA fail streak reached ${state.qaFailStreak}` };
  }
  if (state.apiErrorStreak >= (ks.maxApiErrorStreak ?? 5)) {
    return { tripped: true, reason: `API error streak reached ${state.apiErrorStreak}` };
  }
  if (
    state.lastAvgRetentionPct !== null &&
    state.lastAvgRetentionPct < (ks.minAvgRetentionPct ?? 25.0)
  ) {
    return {
      tripped: true,
      reason: `Retention collapse (${state.lastAvgRetentionPct}% < ${ks.minAvgRetentionPct}%)`,
    };
  }
  return { tripped: false, reason: null };
}

/** Explicit operator reset after the cause of a trip has been fixed (clears streaks, not strikes). */
export function resetGuardrails({ clearStrikes = false } = {}) {
  const state = getGuardrailsState();
  state.qaFailStreak = 0;
  state.apiErrorStreak = 0;
  state.trippedReason = null;
  if (clearStrikes) state.strikes = 0;
  state.updatedAt = new Date().toISOString();
  writeJson(GUARDRAILS_PATH, state);
  return state;
}

export function recordQaResult(passed) {
  const state = getGuardrailsState();
  state.qaFailStreak = passed ? 0 : state.qaFailStreak + 1;
  state.updatedAt = new Date().toISOString();
  writeJson(GUARDRAILS_PATH, state);
  return state;
}

export function recordApiResult(ok) {
  const state = getGuardrailsState();
  state.apiErrorStreak = ok ? 0 : state.apiErrorStreak + 1;
  state.updatedAt = new Date().toISOString();
  writeJson(GUARDRAILS_PATH, state);
  return state;
}

export function recordRetentionMetric(avgRetentionPct) {
  const state = getGuardrailsState();
  state.lastAvgRetentionPct = avgRetentionPct;
  state.updatedAt = new Date().toISOString();
  writeJson(GUARDRAILS_PATH, state);
  return state;
}

export function recordStrike(count = 1) {
  const state = getGuardrailsState();
  state.strikes = Math.max(state.strikes, count);
  state.updatedAt = new Date().toISOString();
  writeJson(GUARDRAILS_PATH, state);
  return state;
}

export function getQuotaState() {
  const today = todayIsoDate();
  const q = readJson(QUOTA_PATH, { date: today, uploadsToday: 0, quotaUsedToday: 0, repliesToday: 0 });
  if (q.date !== today) {
    return { date: today, uploadsToday: 0, quotaUsedToday: 0, repliesToday: 0 };
  }
  return q;
}

export function canUploadToday() {
  const settings = getSettings();
  const q = getQuotaState();
  const cap = settings.dailyUploadCap ?? 2;
  const maxQuota = settings.youtubeDailyQuotaLimit ?? 10000;
  const cost = settings.uploadQuotaCost ?? 1600;
  if (q.uploadsToday >= cap) {
    return { allowed: false, reason: `Daily upload cap reached (${q.uploadsToday}/${cap})` };
  }
  if (q.quotaUsedToday + cost > maxQuota) {
    return { allowed: false, reason: `YouTube quota limit would be exceeded (${q.quotaUsedToday}+${cost} > ${maxQuota})` };
  }
  return { allowed: true, reason: null };
}

export function recordUploadQuota(units = 1600) {
  const q = getQuotaState();
  q.uploadsToday += 1;
  q.quotaUsedToday += units;
  writeJson(QUOTA_PATH, q);
  return q;
}

export function canReplyToday() {
  const settings = getSettings();
  const q = getQuotaState();
  const cap = settings.maxDailyReplies ?? 15;
  return q.repliesToday < cap;
}

export function recordReplyQuota(units = 50) {
  const q = getQuotaState();
  q.repliesToday += 1;
  q.quotaUsedToday += units;
  writeJson(QUOTA_PATH, q);
  return q;
}
