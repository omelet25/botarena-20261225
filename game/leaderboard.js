// leaderboard.js — round-robin league of all built-in bots.
// Every pair meets on the same seed set in both seat orders; a duel already
// swaps seats between its two plays, and running both orders also swaps
// which bot holds seat A first. League points: win 3, draw 1, loss 0.
import { runDuel } from "./engine.js";
import { BOTS } from "./bots.js";

export const LEAGUE_SEEDS = Array.from({ length: 24 }, (_, i) => `league-${1000 + i}`);

export function computeLeaderboard(seeds = LEAGUE_SEEDS, bots = BOTS) {
  const table = new Map(bots.map((b) => [b.id, {
    botId: b.id, name: b.name, glyph: b.glyph, color: b.color,
    played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0,
  }]));
  let duels = 0;
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const seed of seeds) {
        for (const [x, y] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
          const log = runDuel(seed, x, y);
          duels++;
          const rx = table.get(x.id), ry = table.get(y.id);
          rx.played++; ry.played++;
          rx.scoreFor += log.totals[x.id];
          ry.scoreFor += log.totals[y.id];
          if (log.winnerBotId === x.id) { rx.wins++; ry.losses++; rx.points += 3; }
          else if (log.winnerBotId === y.id) { ry.wins++; rx.losses++; ry.points += 3; }
          else { rx.draws++; ry.draws++; rx.points += 1; ry.points += 1; }
        }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({
    ...r, averageScore: r.scoreFor / r.played,
    winRate: r.wins / r.played,
  })).sort((a, b) => b.points - a.points || b.averageScore - a.averageScore);
  return { rows, duels, seedCount: seeds.length };
}
