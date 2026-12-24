// app.js — BotArena screens, all driven by the real engine in engine.js:
// Arena live duel, Replay by seed, round-robin Leaderboard, Version
// comparison, and the Developer page (bot interface + JSON log export/import).
import { runDuel, ORDERS_PER_PLAY } from "./engine.js";
import { BOTS, botById } from "./bots.js";
import { computeLeaderboard } from "./leaderboard.js";
import { compareVersions, VERSION_X, VERSION_Y } from "./version-compare.js";
import { exportDuelLogJson, importDuelLogJson, totalsFromRows } from "./duel-log-io.js";

const params = new URLSearchParams(location.search);
const state = {
  screen: params.get("screen") || "arena",
  seed: params.get("seed") || "duel-53",
  botA: params.get("a") || "sprint",
  botB: params.get("b") || "taktik",
  step: clampStep(Number(params.get("step") ?? 41)),
  playing: false,
  timer: null,
  replaySeed: params.get("rseed") || "duel-53",
  replayA: params.get("ra") || "sprint",
  replayB: params.get("rb") || "taktik",
  replayStep: clampStep(Number(params.get("rstep") ?? 47)),
  imported: null,
  importNote: "",
};
function clampStep(n) { return Math.max(0, Math.min(60, Number.isFinite(n) ? n : 0)); }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const app = document.getElementById("app");

function botOptions(selected) {
  return BOTS.map((b) =>
    `<option value="${b.id}"${b.id === selected ? " selected" : ""}>${b.glyph} ${esc(b.name)}</option>`).join("");
}
function seedStrip(log, cls) {
  return `<div class="seed-strip ${cls}">
    <span><span class="lbl">Seed</span> <span class="val">${esc(log.seed)}</span></span>
    <span><span class="lbl">Log hash</span> <span class="val">${log.hash}</span></span>
    <span class="muted">${esc(botById(log.botX).name)} vs ${esc(botById(log.botY).name)} ·
      total ${log.totals[log.botX]} : ${log.totals[log.botY]} ·
      ${log.winnerBotId ? esc(botById(log.winnerBotId).name) + " wins" : "draw"}</span>
  </div>`;
}
// Flat row list across both plays; step counts orders already revealed.
function flatRows(log) {
  return log.plays.flatMap((play) => play.rows.map((row) => ({
    ...row,
    seatABot: play.seats[0].botId,
    seatBBot: play.seats[1].botId,
  })));
}
function bidCell(bid, problem) {
  if (bid === null) return `<span class="muted">pass</span>`;
  return problem ? `${bid} <span class="muted">(${esc(problem)})</span>` : `<b>${bid}</b>`;
}
function ledgerTable(log, step, focusPlay) {
  const rows = flatRows(log).filter((r) => r.play === focusPlay);
  const body = rows.map((r) => {
    const globalIndex = (r.play - 1) * ORDERS_PER_PLAY + r.index;
    const cls = globalIndex === step ? "current" : globalIndex > step ? "future" : "";
    const winner = r.winnerBotId
      ? `${botById(r.winnerBotId).glyph} ${esc(botById(r.winnerBotId).name)} +${r.gained}`
      : "— unfilled";
    return `<tr class="${cls}">
      <td>${r.index}</td><td>${r.size}u</td><td>${r.ceiling}</td><td>${r.cost}</td>
      <td>${bidCell(r.bidA, r.problemA)}</td><td>${bidCell(r.bidB, r.problemB)}</td>
      <td class="l winner">${winner}</td>
      <td>${r.capacityA}/${r.capacityB}</td><td>${r.scoreA}:${r.scoreB}</td>
      <td class="reason">${esc(r.reason)}</td></tr>`;
  }).join("");
  const seatA = botById(rows[0].seatABot), seatB = botById(rows[0].seatBBot);
  return `<table aria-label="Order ledger, play ${focusPlay}">
    <thead><tr><th>#</th><th>Size</th><th>Ceil</th><th>Cost</th>
    <th>Bid A · ${esc(seatA.name)}</th><th>Bid B · ${esc(seatB.name)}</th>
    <th class="l">Winner</th><th>Cap A/B</th><th>Score A:B</th>
    <th class="l">Why</th></tr></thead><tbody>${body}</tbody></table>`;
}
function scoreChart(log, step) {
  const rows = flatRows(log).slice(0, step);
  const cumulative = { [log.botX]: [0], [log.botY]: [0] };
  for (const r of rows) {
    cumulative[log.botX].push(cumulative[log.botX].at(-1) +
      (r.winnerBotId === log.botX ? r.gained : 0));
    cumulative[log.botY].push(cumulative[log.botY].at(-1) +
      (r.winnerBotId === log.botY ? r.gained : 0));
  }
  const max = Math.max(20, ...cumulative[log.botX], ...cumulative[log.botY]);
  const pts = (id) => cumulative[id].map((v, i) =>
    `${(i / 60 * 340).toFixed(1)},${(70 - v / max * 58).toFixed(1)}`).join(" ");
  const a = botById(log.botX), b = botById(log.botY);
  return `<svg class="score-chart" viewBox="0 0 340 74" role="img"
      aria-label="Running total score per bot across both plays">
    <polyline points="${pts(log.botX)}" fill="none" stroke="${a.color}" stroke-width="2.5"/>
    <polyline points="${pts(log.botY)}" fill="none" stroke="${b.color}" stroke-width="2.5"/>
    <text x="2" y="12" fill="${a.color}" font-size="11">${esc(a.name)} total</text>
    <text x="338" y="12" fill="${b.color}" font-size="11" text-anchor="end">${esc(b.name)} total</text>
  </svg>`;
}

function botCard(bot, seatLabel, capacity, score, won) {
  return `<div class="bot-card" style="--c:${bot.color}">
    <div class="name"><span class="glyph">${bot.glyph}</span>${esc(bot.name)}
      <span class="muted" style="font-size:13px">${seatLabel}</span></div>
    <div class="muted" style="font-size:13px">${esc(bot.personality)}</div>
    <div class="nums"><span>score <b>${score}</b></span>
      <span>capacity <b>${capacity}</b>/24</span><span>orders won <b>${won}</b></span></div>
    <div class="gauge"><div style="width:${capacity / 24 * 100}%"></div></div>
  </div>`;
}
function standingsAt(log, step) {
  const rows = flatRows(log).slice(0, step);
  const play = step > 30 ? 2 : 1;
  const current = rows.filter((r) => r.play === play);
  const last = current[current.length - 1];
  const seatA = botById(play === 1 ? log.botX : log.botY);
  const seatB = botById(play === 1 ? log.botY : log.botX);
  const won = (id) => current.filter((r) => r.winnerBotId === id).length;
  return { play, seatA, seatB,
    capA: last ? last.capacityA : 24, capB: last ? last.capacityB : 24,
    scoreA: last ? last.scoreA : 0, scoreB: last ? last.scoreB : 0,
    wonA: won(seatA.id), wonB: won(seatB.id), last };
}

function renderArena() {
  const log = runDuel(state.seed, botById(state.botA), botById(state.botB));
  const st = standingsAt(log, state.step);
  const focus = flatRows(log)[Math.max(0, state.step - 1)];
  app.innerHTML = `
  <section class="panel">
    <h2>Arena — live duel</h2>
    <div class="controls">
      <label>Bot A (seat A in play 1)<select id="botA">${botOptions(state.botA)}</select></label>
      <label>Bot B<select id="botB">${botOptions(state.botB)}</select></label>
      <label>Seed<input id="seed" value="${esc(state.seed)}" size="14"></label>
      <button id="apply" class="primary">Run duel</button>
      <button id="back">◀ Step</button>
      <button id="play">${state.playing ? "⏸ Pause" : "▶ Play"}</button>
      <button id="fwd">Step ▶</button>
      <span class="badge">order ${state.step}/60 · play ${st.play}/2 swapped</span>
      <span class="badge warn">equal bids → seat A</span>
    </div>
    ${seedStrip(log, "cover")}
    <div class="arena-grid">
      <div class="stack">
        ${botCard(st.seatA, `· seat A, play ${st.play}`, st.capA, st.scoreA, st.wonA)}
        ${botCard(st.seatB, `· seat B, play ${st.play}`, st.capB, st.scoreB, st.wonB)}
        <div class="panel" style="padding:10px 14px">
          <h3>Running score</h3>${scoreChart(log, state.step)}
          <div class="muted" style="font-size:13px">Play 1 finished
            ${log.plays[0].seats[0].score}:${log.plays[0].seats[1].score}
            (${esc(botById(log.botX).name)} : ${esc(botById(log.botY).name)}).
            Every number on this screen comes from the same duel log the
            replay screen reopens from the seed.</div>
        </div>
      </div>
      <div>
        <div class="big-order">Play ${st.play} ledger — 30 orders, sealed bids revealed
          ${focus ? `· latest: order <b>#${focus.index}</b> ${focus.size}u, ceiling ${focus.ceiling},
            ${focus.winnerBotId ? esc(botById(focus.winnerBotId).name) + " +" + focus.gained : "unfilled"}
            <span class="muted">(${esc(focus.reason)})</span>` : ""}</div>
        ${ledgerTable(log, state.step, st.play)}
      </div>
    </div>
  </section>`;
  document.getElementById("apply").onclick = () => {
    state.botA = document.getElementById("botA").value;
    state.botB = document.getElementById("botB").value;
    state.seed = document.getElementById("seed").value || "duel-53";
    state.step = 0; render();
  };
  document.getElementById("back").onclick = () => { state.step = clampStep(state.step - 1); render(); };
  document.getElementById("fwd").onclick = () => { state.step = clampStep(state.step + 1); render(); };
  document.getElementById("play").onclick = togglePlay;
}
function togglePlay() {
  state.playing = !state.playing;
  clearInterval(state.timer);
  if (state.playing) {
    if (state.step >= 60) state.step = 0;
    state.timer = setInterval(() => {
      state.step = clampStep(state.step + 1);
      if (state.step >= 60) { state.playing = false; clearInterval(state.timer); }
      render();
    }, 650);
  }
  render();
}

function renderReplay() {
  const log = runDuel(state.replaySeed, botById(state.replayA), botById(state.replayB));
  const rows = flatRows(log);
  const focus = rows[Math.max(0, state.replayStep - 1)];
  const winner = focus.winnerBotId ? botById(focus.winnerBotId) : null;
  app.innerHTML = `
  <section class="panel">
    <h2>Replay — reopen a finished duel from its seed</h2>
    <div class="controls">
      <label>Bot A<select id="ra">${botOptions(state.replayA)}</select></label>
      <label>Bot B<select id="rb">${botOptions(state.replayB)}</select></label>
      <label>Seed<input id="rseed" value="${esc(state.replaySeed)}" size="14"></label>
      <button id="rapply" class="primary">Open replay</button>
      <button id="rback">◀ Order</button>
      <button id="rfwd">Order ▶</button>
      <span class="badge">order ${state.replayStep} / 60 · play ${focus.play}</span>
    </div>
    ${seedStrip(log, "big")}
    <div class="arena-grid">
      <div class="stack">
        <div class="panel" style="padding:12px 16px">
          <div class="big-order">Order <b>#${focus.index}</b> of 30 · play ${focus.play}
            (${esc(botById(focus.seatABot).name)} in seat A)</div>
          <dl class="kv">
            <dt>Size / ceiling / cost</dt><dd>${focus.size} units / ${focus.ceiling} / ${focus.cost}</dd>
            <dt>Bid A · ${esc(botById(focus.seatABot).name)}</dt><dd>${focus.bidA ?? "pass"}${focus.problemA ? " (" + esc(focus.problemA) + ")" : ""}</dd>
            <dt>Bid B · ${esc(botById(focus.seatBBot).name)}</dt><dd>${focus.bidB ?? "pass"}${focus.problemB ? " (" + esc(focus.problemB) + ")" : ""}</dd>
            <dt>Winner</dt><dd>${winner ? winner.glyph + " " + esc(winner.name) + " earns +" + focus.gained : "nobody — order unfilled"}</dd>
            <dt>Why</dt><dd>${esc(focus.reason)}</dd>
            <dt>Capacity after</dt><dd>A ${focus.capacityA}/24 · B ${focus.capacityB}/24</dd>
            <dt>Score after</dt><dd>A ${focus.scoreA} · B ${focus.scoreB}</dd>
          </dl>
        </div>
        <div class="panel" style="padding:10px 14px">
          <h3>Determinism check</h3>
          <div class="muted">Re-running seed <span class="mono">${esc(log.seed)}</span> with
          ${esc(botById(log.botX).name)} vs ${esc(botById(log.botY).name)} regenerates this
          exact log and hash <span class="mono">${log.hash}</span> — in this browser,
          after reload, and in the exported JSON. Change the seed and the
          order sequence changes with it.</div>
        </div>
      </div>
      <div>${ledgerTable(log, state.replayStep, focus.play)}</div>
    </div>
  </section>`;
  document.getElementById("rapply").onclick = () => {
    state.replayA = document.getElementById("ra").value;
    state.replayB = document.getElementById("rb").value;
    state.replaySeed = document.getElementById("rseed").value || "duel-53";
    state.replayStep = 1; render();
  };
  document.getElementById("rback").onclick = () => { state.replayStep = Math.max(1, state.replayStep - 1); render(); };
  document.getElementById("rfwd").onclick = () => { state.replayStep = clampStep(state.replayStep + 1); render(); };
}

let leagueCache = null;
function renderLeaderboard() {
  leagueCache = leagueCache || computeLeaderboard();
  const { rows, duels, seedCount } = leagueCache;
  const body = rows.map((r, i) => `<tr>
    <td>${i + 1}</td>
    <td class="l"><span style="color:${r.color};font-size:18px">${r.glyph}</span> <b>${esc(r.name)}</b></td>
    <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
    <td><b>${r.points}</b></td><td>${r.averageScore.toFixed(1)}</td>
    <td>${(r.winRate * 100).toFixed(0)}%</td>
    <td class="reason">${esc(botById(r.botId).personality)}</td></tr>`).join("");
  app.innerHTML = `
  <section class="panel">
    <h2>Leaderboard — round-robin of all ${rows.length} built-in bots</h2>
    <p class="muted">Every pair meets on the same ${seedCount} seeds
      (<span class="mono">league-1000…league-${999 + seedCount}</span>) in both seat orders:
      ${duels} duels, each 30 orders × 2 plays with seats swapped.
      League points: win 3 · draw 1 · loss 0. Computed live by the engine
      when this screen opens — no stored results.</p>
    <table aria-label="Leaderboard" class="league">
      <thead><tr><th>#</th><th class="l">Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>
      <th>Points</th><th>Avg score</th><th>Win rate</th><th class="l">Personality</th></tr></thead>
      <tbody>${body}</tbody></table>
    <p class="muted">Coefficients were tuned by simulation (200 seeds per pair,
      both seat orders) so the strongest bot stays under an 85% win rate and
      no bot is winless: personalities differ, outcomes stay contested,
      and draws are a real result, not an error.</p>
    <div class="bot-cards">${rows.map((r) => `<div class="bot-card" style="--c:${r.color}">
      <div class="name"><span class="glyph">${r.glyph}</span>${esc(r.name)}</div>
      <div class="muted" style="font-size:13px">${esc(botById(r.botId).personality)}</div>
      <div class="nums"><span>points <b>${r.points}</b></span>
      <span>W${r.wins} D${r.draws} L${r.losses}</span></div></div>`).join("")}</div>
  </section>`;
}

let versionCache = null;
function renderVersion() {
  versionCache = versionCache || compareVersions();
  const v = versionCache;
  const matchRows = v.matches.map((m) => `<tr>
    <td class="l">${esc(m.opponentName)}</td><td>${m.duels}</td>
    <td>${m.xScore}</td><td>${m.yScore}</td>
    <td>${m.yScore - m.xScore >= 0 ? "+" : ""}${m.yScore - m.xScore}</td>
    <td>${m.xOnlyWins}</td><td>${m.yOnlyWins}</td><td>${m.sameOutcome}</td></tr>`).join("");
  const changed = v.changedOrders.slice(0, 9).map((c) => `<tr>
    <td class="l mono">${esc(c.seed)}</td><td class="l">${esc(botById(c.opponentId).name)}</td>
    <td>play ${c.play} #${c.index}</td><td>${c.size}u / ceil ${c.ceiling}</td>
    <td>${c.bidX ?? "pass"}</td><td>${c.bidY ?? "pass"}</td>
    <td class="l">${c.winnerX} → ${c.winnerY}</td>
    <td>+${c.gainedX} → +${c.gainedY}</td>
    <td class="reason">${esc(c.reasonY)}</td></tr>`).join("");
  app.innerHTML = `
  <section class="panel">
    <h2>Version comparison — ${esc(VERSION_X.name)} vs ${esc(VERSION_Y.name)}</h2>
    <p class="muted">Same brain, different shadow-price coefficients:
      <b>v1</b> base 0.55, slope 1.55 (cautious) → <b>v2</b> base 1.12, slope 0.45 (tuned).
      Both face the same 3 opponents on the same ${v.seedCount} seeds
      (<span class="mono">version-2000…version-${1999 + v.seedCount}</span>).
      Totals: v1 score ${v.xScore} · v2 score ${v.yScore}
      (<b>${v.yScore - v.xScore >= 0 ? "+" : ""}${v.yScore - v.xScore}</b>) ·
      duels only v1 won ${v.xWins} · only v2 won ${v.yWins} · same outcome ${v.draws} ·
      ${v.changedOrders.length} orders changed winner or gain.</p>
    <table aria-label="Version matches">
      <thead><tr><th class="l">Opponent</th><th>Duels each</th><th>v1 score</th><th>v2 score</th>
      <th>Δ score</th><th>Only v1 won</th><th>Only v2 won</th><th>Same outcome</th></tr></thead>
      <tbody>${matchRows}</tbody></table>
    <h3 style="margin-top:14px">Orders where the result changed (first 9 of ${v.changedOrders.length})</h3>
    <table aria-label="Changed orders">
      <thead><tr><th class="l">Seed</th><th class="l">Opponent</th><th>Order</th><th>Size/ceil</th>
      <th>v1 bid</th><th>v2 bid</th><th class="l">Winner</th><th>Gain</th><th class="l">Why (v2 duel)</th></tr></thead>
      <tbody>${changed}</tbody></table>
    <div class="dev-strip">
      <span><b>Developer:</b> a bot is <code>bid(visibleState) → integer | null</code></span>
      <span class="mono" style="font-size:12.5px">state = { size, ceiling, cost, capacityLeft, ordersLeft, seat, random, … }</span>
      <button id="goto-dev">Open developer page</button>
      <span class="muted">JSON log export / import with hash verification lives there.</span>
    </div>
  </section>`;
  document.getElementById("goto-dev").onclick = () => { state.screen = "developer"; render(); };
}

function renderDeveloper() {
  const log = runDuel(state.seed, botById(state.botA), botById(state.botB));
  const exported = exportDuelLogJson(log);
  app.innerHTML = `
  <section class="panel">
    <h2>Developer — bot interface and duel-log JSON</h2>
    <div class="arena-grid">
      <div class="stack">
        <div>
          <h3>The bot interface</h3>
          <p class="muted">A bot is a JavaScript function (or module exporting one)
            that receives the visible state for one order and returns an integer
            bid, or <code>null</code> to pass. It never sees the opponent's bid.
            A bid counts only if it is above cost (3/unit), at or below the
            ceiling, and the bot has capacity left; lowest valid bid wins,
            equal bids go to seat A.</p>
          <pre>// my-bot.js — add to bots.js BOTS to enter the league
export const myBot = {
  id: "my-bot", name: "My Bot", glyph: "✦", color: "#ffffff",
  personality: "One line shown in the arena and leaderboard.",
  bid(state) {
    // state: { seed, play, orderIndex, ordersLeft, size,
    //   ceiling, cost, capacityLeft, myScore, opponentScore,
    //   seat, tiePrioritySeat, random }  // random: seeded [0,1)
    if (state.capacityLeft &lt; state.size) return null;
    const target = state.cost + Math.round(1.2 * state.size);
    return target &lt;= state.ceiling ? target : null;
  },
};</pre>
          <p class="muted">Determinism contract: use only the state you are given
            (including its seeded <code>random</code>). No clock, no
            <code>Math.random</code>, no network — then your bot replays
            exactly from the seed, like the eight built-ins.</p>
        </div>
        <div>
          <h3>Order generation</h3>
          <p class="muted">Sizes 1–5 (mean 1.92 units, so 30 orders contest 48 capacity); the ceiling is size-linked
            (unit price 3.4–4.9, clamped to 8–28) so surplus per unit stays in
            a narrow band and personalities, not lottery orders, decide duels.</p>
        </div>
      </div>
      <div class="stack">
        <div>
          <h3>Export duel log (JSON)</h3>
          <p class="muted">Current arena duel: seed <span class="mono">${esc(log.seed)}</span>,
            hash <span class="mono">${log.hash}</span>, ${exported.length} bytes canonical JSON.</p>
          <textarea id="export-box" readonly>${esc(exported)}</textarea>
          <div class="controls" style="margin-top:8px">
            <button id="download" class="primary">Download JSON</button>
            <button id="copy">Copy</button>
          </div>
        </div>
        <div>
          <h3>Import and verify a duel log</h3>
          <textarea id="import-box" placeholder="Paste a duel-log JSON here…"></textarea>
          <div class="controls" style="margin-top:8px">
            <button id="import" class="primary">Import + verify hash</button>
            <span id="import-note">${esc(state.importNote)}</span>
          </div>
          <div id="import-result"></div>
        </div>
      </div>
    </div>
  </section>`;
  document.getElementById("download").onclick = () => {
    const blob = new Blob([exported], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `botarena-duel-${log.seed}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  document.getElementById("copy").onclick = () =>
    navigator.clipboard && navigator.clipboard.writeText(exported);
  document.getElementById("import").onclick = () => {
    const result = importDuelLogJson(document.getElementById("import-box").value);
    const box = document.getElementById("import-result");
    if (!result.ok) {
      box.innerHTML = `<p><span class="badge warn">import failed</span> ${esc(result.error)}</p>`;
      return;
    }
    const totals = totalsFromRows(result.log);
    const totalsOk = Object.keys(result.log.totals)
      .every((k) => (totals[k] || 0) === result.log.totals[k]);
    box.innerHTML = `<p>
      <span class="badge ${result.hashMatches ? "good" : "warn"}">
        hash ${result.hashMatches ? "matches" : "MISMATCH"}</span>
      stored <span class="mono">${esc(result.storedHash || "—")}</span> ·
      recomputed <span class="mono">${result.recomputedHash}</span><br>
      seed <span class="mono">${esc(result.log.seed)}</span> ·
      totals from rows ${totalsOk ? "agree with" : "DISAGREE with"} the headline totals ·
      winner ${result.log.winnerBotId ? esc(result.log.winnerBotId) : "draw"}</p>`;
  };
}

const RENDERERS = { arena: renderArena, replay: renderReplay,
  leaderboard: renderLeaderboard, version: renderVersion, developer: renderDeveloper };
function render() {
  document.querySelectorAll(".tab").forEach((t) =>
    t.classList.toggle("active", t.dataset.screen === state.screen));
  (RENDERERS[state.screen] || renderArena)();
}
document.getElementById("tabs").addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  state.screen = tab.dataset.screen;
  render();
});
render();
