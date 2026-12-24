// version-compare.js — bot version X vs version Y on identical tasks.
// Both versions face the same three opponents on the same seed set; the
// report lists every order whose winner or score changed between versions,
// with the reason each version's duel recorded for that order.
import { runDuel } from "./engine.js";
import { botById, taktikVariant } from "./bots.js";

export const VERSION_X = taktikVariant("taktik-v1", "Taktik v1", 0.55, 1.55);
export const VERSION_Y = taktikVariant("taktik-v2", "Taktik v2", 1.12, 0.45, 0.1);
export const VERSION_OPPONENTS = ["sprint", "marge", "zufall"];
export const VERSION_SEEDS = Array.from({ length: 12 }, (_, i) => `version-${2000 + i}`);

export function compareVersions(seeds = VERSION_SEEDS) {
  const matches = [];
  const changedOrders = [];
  let xWins = 0, yWins = 0, draws = 0, xScore = 0, yScore = 0;
  for (const opponentId of VERSION_OPPONENTS) {
    const opponent = botById(opponentId);
    let mx = 0, my = 0, md = 0, msx = 0, msy = 0;
    for (const seed of seeds) {
      const logX = runDuel(seed, VERSION_X, opponent);
      const logY = runDuel(seed, VERSION_Y, opponent);
      msx += logX.totals[VERSION_X.id];
      msy += logY.totals[VERSION_Y.id];
      const xWon = logX.winnerBotId === VERSION_X.id;
      const yWon = logY.winnerBotId === VERSION_Y.id;
      if (xWon && !yWon) mx++; else if (yWon && !xWon) my++; else md++;
      for (let p = 0; p < 2; p++) {
        for (let i = 0; i < 30; i++) {
          const rx = logX.plays[p].rows[i];
          const ry = logY.plays[p].rows[i];
          const winnerX = rx.winnerBotId === VERSION_X.id ? "version"
            : rx.winnerBotId === opponentId ? "opponent" : "none";
          const winnerY = ry.winnerBotId === VERSION_Y.id ? "version"
            : ry.winnerBotId === opponentId ? "opponent" : "none";
          if (winnerX !== winnerY || rx.gained !== ry.gained) {
            changedOrders.push({
              opponentId, seed, play: p + 1, index: rx.index,
              size: rx.size, ceiling: rx.ceiling,
              bidX: p === 0 ? rx.bidA : rx.bidB,
              bidY: p === 0 ? ry.bidA : ry.bidB,
              winnerX, winnerY, gainedX: rx.gained, gainedY: ry.gained,
              reasonY: ry.reason,
            });
          }
        }
      }
    }
    matches.push({ opponentId, opponentName: opponent.name,
      xOnlyWins: mx, yOnlyWins: my, sameOutcome: md,
      xScore: msx, yScore: msy, duels: seeds.length });
    xWins += mx; yWins += my; draws += md; xScore += msx; yScore += msy;
  }
  return { matches, changedOrders, xWins, yWins, draws, xScore, yScore,
           seedCount: seeds.length };
}
