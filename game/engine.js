// engine.js — deterministic sealed-bid duel engine: seed -> orders -> log + hash.
// Pure functions only: integer PRNG, no clock, no Math.random, no timers.
// A duel is 30 delivery orders played twice with seats swapped; seat A has
// fixed priority on equal bids. Cost is 3 points per capacity unit, each bot
// starts each play with 24 capacity, a valid bid is an integer above cost,
// at or below the ceiling, with enough capacity left. Lowest valid bid wins.

export const ORDERS_PER_PLAY = 30;
export const PLAYS_PER_DUEL = 2;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = "A";

// mulberry32: small integer PRNG, identical results in every JS engine.
export function mulberry32(state) {
  let a = state >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// FNV-1a over UTF-16 code units: turns any seed text into a uint32.
export function seedToUint32(seedText) {
  const text = String(seedText);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const SIZE_WEIGHTS = [5, 4, 2, 1, 1]; // sizes 1..5, mean about 1.92 units

// Order generation is size-linked: the ceiling scales with size
// (unit price 3.4..4.9 points), clamped to the brief's 8..28 range.
// Independent size/ceiling draws would make small high-ceiling orders
// dominate the economy; size-linking keeps surplus per unit in a
// narrow band so bot personalities, not lottery orders, decide duels.
export function generateOrders(seedText) {
  const rand = mulberry32(seedToUint32(seedText));
  const orders = [];
  for (let i = 0; i < ORDERS_PER_PLAY; i++) {
    const roll = rand() * 13;
    let size = 5;
    let acc = 0;
    for (let s = 0; s < SIZE_WEIGHTS.length; s++) {
      acc += SIZE_WEIGHTS[s];
      if (roll < acc) { size = s + 1; break; }
    }
    const unitPrice = 3.4 + rand() * 1.5;
    const ceiling = Math.max(8, Math.min(28, Math.round(size * unitPrice)));
    orders.push({ index: i + 1, size, ceiling });
  }
  return orders;
}

// Why a bid did not count, or null when it is valid. Pass is null bid.
export function bidProblem(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return "pass";
  if (!Number.isInteger(bid)) return "not an integer";
  if (capacityLeft < order.size) return "not enough capacity";
  if (bid <= COST_PER_UNIT * order.size) return "at or below cost";
  if (bid > order.ceiling) return "above ceiling";
  return null;
}

// One play of the 30 orders. Bots are functions (visibleState) -> bid|null.
// The visible state carries a deterministic `random` in [0,1) derived from
// seed+play+order+seat, so even a pseudo-random bot replays exactly.
export function runPlay(orders, botSeatA, botSeatB, seedText, playNumber) {
  const seats = [
    { seat: "A", bot: botSeatA, capacity: START_CAPACITY, score: 0, won: 0 },
    { seat: "B", bot: botSeatB, capacity: START_CAPACITY, score: 0, won: 0 },
  ];
  const rows = [];
  for (let i = 0; i < orders.length; i++) {
    const order = orders[i];
    const bids = seats.map((s, seatIdx) => {
      const rng = mulberry32(seedToUint32(
        `${seedText}|play${playNumber}|order${order.index}|seat${s.seat}|${s.bot.id}`));
      const state = {
        seed: seedText,
        play: playNumber,
        orderIndex: order.index,
        ordersLeft: orders.length - i,
        size: order.size,
        ceiling: order.ceiling,
        cost: COST_PER_UNIT * order.size,
        capacityLeft: s.capacity,
        myScore: s.score,
        opponentScore: seats[1 - seatIdx].score,
        seat: s.seat,
        tiePrioritySeat: TIE_PRIORITY_SEAT,
        random: rng(),
      };
      const bid = s.bot.bid(state);
      return { seat: s.seat, botId: s.bot.id, bid: bid ?? null,
               problem: bidProblem(bid, order, s.capacity) };
    });
    const valid = bids.filter((b) => b.problem === null);
    let winner = null;
    let reason;
    if (valid.length === 0) {
      reason = "no valid bid — order unfilled";
    } else if (valid.length === 1) {
      winner = valid[0];
      const other = bids.find((b) => b.seat !== winner.seat);
      reason = other.problem === "pass"
        ? `only valid bid (seat ${other.seat} passed)`
        : `only valid bid (seat ${other.seat}: ${other.problem})`;
    } else if (bids[0].bid === bids[1].bid) {
      winner = bids[0]; // seat A, the fixed tie priority
      reason = `equal bids ${bids[0].bid} — seat A priority`;
    } else {
      winner = bids[0].bid < bids[1].bid ? bids[0] : bids[1];
      reason = `lower bid ${winner.bid} beats ${bids.find((b) => b.seat !== winner.seat).bid}`;
    }
    let gained = 0;
    if (winner) {
      const w = seats[winner.seat === "A" ? 0 : 1];
      gained = winner.bid - COST_PER_UNIT * order.size;
      w.capacity -= order.size;
      w.score += gained;
      w.won += 1;
    }
    rows.push({
      play: playNumber,
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: COST_PER_UNIT * order.size,
      bidA: bids[0].bid, problemA: bids[0].problem,
      bidB: bids[1].bid, problemB: bids[1].problem,
      winnerSeat: winner ? winner.seat : null,
      winnerBotId: winner ? winner.botId : null,
      gained,
      reason,
      capacityA: seats[0].capacity, capacityB: seats[1].capacity,
      scoreA: seats[0].score, scoreB: seats[1].score,
    });
  }
  return { rows, seats: seats.map((s) => ({
    seat: s.seat, botId: s.bot.id, capacityLeft: s.capacity,
    score: s.score, ordersWon: s.won })) };
}

// Full duel: same 30 orders twice, seats swapped in play 2, so each bot
// holds seat A (and its tie priority) for exactly one play.
export function runDuel(seedText, botX, botY) {
  const orders = generateOrders(seedText);
  const play1 = runPlay(orders, botX, botY, seedText, 1);
  const play2 = runPlay(orders, botY, botX, seedText, 2);
  const totalX = play1.seats[0].score + play2.seats[1].score;
  const totalY = play1.seats[1].score + play2.seats[0].score;
  const log = {
    format: "botarena/duel-log/v1",
    seed: String(seedText),
    botX: botX.id,
    botY: botY.id,
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    orders,
    plays: [play1, play2],
    totals: { [botX.id]: totalX, [botY.id]: totalY },
    winnerBotId: totalX === totalY ? null : (totalX > totalY ? botX.id : botY.id),
  };
  log.hash = logHash(log);
  return log;
}

// Short stable hash of the canonical log text (hash field excluded).
export function logHash(log) {
  const copy = { ...log };
  delete copy.hash;
  const text = canonicalText(copy);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  const hex = (n) => (n >>> 0).toString(16).padStart(8, "0");
  return hex(h1) + "-" + hex(h2).slice(0, 4);
}

// Canonical JSON: sorted keys, no spaces — one spelling per value.
export function canonicalText(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalText).join(",") + "]";
  const keys = Object.keys(value).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalText(value[k])).join(",") + "}";
}
