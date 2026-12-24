// duel-log-io.js — JSON export/import of a full duel log with hash check.
// Export is the canonical log text; import parses, validates the shape,
// recomputes the log hash, and reports whether it matches the stored hash,
// so a replayed or shared log can be verified before it is trusted.
import { canonicalText, logHash } from "./engine.js";

export function exportDuelLogJson(log) {
  return canonicalText(log);
}

export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Not valid JSON: ${err.message}` };
  }
  const problems = validateDuelLog(log);
  if (problems.length) return { ok: false, error: problems.join("; ") };
  const recomputed = logHash(log);
  return {
    ok: true,
    log,
    storedHash: log.hash || null,
    recomputedHash: recomputed,
    hashMatches: log.hash === recomputed,
  };
}

export function validateDuelLog(log) {
  const problems = [];
  if (!log || typeof log !== "object") return ["log is not an object"];
  if (log.format !== "botarena/duel-log/v1") problems.push("unknown format tag");
  if (typeof log.seed !== "string") problems.push("seed missing");
  if (!Array.isArray(log.orders) || log.orders.length !== 30)
    problems.push("orders must be 30 entries");
  if (!Array.isArray(log.plays) || log.plays.length !== 2)
    problems.push("plays must be 2 entries");
  else for (const play of log.plays)
    if (!Array.isArray(play.rows) || play.rows.length !== 30)
      problems.push("each play must have 30 rows");
  if (!log.totals || typeof log.totals !== "object") problems.push("totals missing");
  return problems;
}

// Recompute totals from the rows alone: an independent consistency check
// that the imported log's headline numbers follow from its orders.
export function totalsFromRows(log) {
  const totals = {};
  for (const play of log.plays) {
    for (const row of play.rows) {
      if (row.winnerBotId) totals[row.winnerBotId] = (totals[row.winnerBotId] || 0) + row.gained;
    }
  }
  return totals;
}
