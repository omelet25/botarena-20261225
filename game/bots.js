// bots.js — eight deterministic built-in bots behind one interface.
// Bot interface: bid(visibleState) -> integer bid | null (pass).
// visibleState = { seed, play, orderIndex, ordersLeft, size, ceiling, cost,
//   capacityLeft, myScore, opponentScore, seat, tiePrioritySeat, random }.
// `random` is a seeded value in [0,1): same seed, same value, every replay.
// Every bot thinks in surplus per unit above cost (bid shading): a smaller
// target surplus wins more orders but earns less on each. Coefficients were
// tuned by round-robin simulation (200 seeds per pair, both seat orders)
// so no bot wins everything and none is winless; see the tuning table in
// the repository notes. Personalities differ in how the target moves.

function bidForSurplus(state, surplusPerUnit, offset = 0) {
  if (state.capacityLeft < state.size) return null;
  const maxSurplus = state.ceiling - state.cost;
  if (maxSurplus < 1) return null;
  const wanted = Math.round(surplusPerUnit * state.size + offset);
  if (wanted > maxSurplus) {
    // Margin target unreachable: pass, unless capacity would otherwise go
    // unused — late in a play, taking the ceiling beats an empty van.
    const capacityPlentiful = state.capacityLeft > state.ordersLeft * 0.95;
    return capacityPlentiful ? state.ceiling : null;
  }
  return state.cost + Math.max(1, wanted);
}

// Each bot carries a small fixed offset so identical surplus targets do not
// collapse into constant equal bids; ties still happen and seat A decides.
function makeBot(id, name, glyph, color, personality, surplusFn, offset = 0) {
  return { id, name, glyph, color, personality,
           bid: (state) => bidForSurplus(state, surplusFn(state), offset) };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// Shadow price of capacity: how much surplus per unit to demand given
// remaining capacity against the share of remaining demand one bot can
// expect to contest. Scarce capacity -> demand more; plentiful -> fill up.
export function shadowSurplus(state, base, slope) {
  const contestable = Math.max(1, state.ordersLeft * 1.5); // half of mean demand
  const ratio = state.capacityLeft / contestable;
  return clamp(base + slope * (1 - ratio), 0.25, 2.4);
}

export const BOTS = [
  makeBot("sprint", "Sprint", "»", "#38bdf8",
    "Volume first: the lowest surplus target in the field, takes orders others pass.",
    () => 1.38, -0.85),
  makeBot("marge", "Marge", "◆", "#f59e0b",
    "Margin first: demands a fat surplus per unit and passes on thin orders.",
    () => 1.55, 0.6),
  makeBot("taktik", "Taktik", "♞", "#34d399",
    "Shadow-price pacer: surplus target rises as capacity grows scarce.",
    (s) => shadowSurplus(s, 1.12, 0.45), -0.1),
  makeBot("zufall", "Zufall-fix", "⚄", "#f472b6",
    "Seeded pseudo-random shading: unpredictable, but replays exactly.",
    (s) => 1.22 + s.random * 0.35),
  makeBot("closer", "Closer", "⌛", "#a78bfa",
    "Patient early, hungry late: drops its target as orders run out.",
    (s) => (s.ordersLeft > 14 ? 1.47 : s.ordersLeft > 7 ? 1.32 : 1.07), 0.35),
  makeBot("sniper", "Seat Sniper", "◎", "#facc15",
    "Tie-aware: shades harder from seat B, where equal bids lose.",
    (s) => (s.seat === s.tiePrioritySeat ? 1.42 : 1.22), -0.6),
  makeBot("hunter", "Value Hunter", "⌖", "#fb7185",
    "Only hunts rich orders: passes unless the ceiling leaves real surplus.",
    (s) => ((s.ceiling - s.cost) / s.size >= 1.35 ? 1.3 : 99), 0.85),
  makeBot("pacer", "Pace Keeper", "▦", "#2dd4bf",
    "Capacity metronome: spends capacity evenly across the 30 orders.",
    (s) => {
      const paceCapacity = 24 * (s.ordersLeft / 30);
      return s.capacityLeft > paceCapacity + 2 ? 1.08
        : s.capacityLeft < paceCapacity - 3 ? 1.43 : 1.28;
    }, -0.35),
];

export function botById(id) {
  return BOTS.find((b) => b.id === id) || BOTS[0];
}

// A parameterised Taktik for the version-comparison screen: same brain,
// different shadow-price coefficients (v1 cautious, v2 tuned).
export function taktikVariant(id, name, base, slope, offset = 0) {
  return makeBot(id, name, "♞", "#34d399",
    `Shadow-price pacer, base ${base}, slope ${slope}.`,
    (s) => shadowSurplus(s, base, slope), offset);
}
