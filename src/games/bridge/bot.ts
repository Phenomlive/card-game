import { Card, FULL_RANKS, SUITS, Suit, makeDeck, rankOf, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { isMaster, outstanding } from '../../core/bots';
import { trickWinner, wouldWin } from '../../core/trick';
import type { BridgeView, Call, Strain } from './engine';
import { bidRank, legalCalls, lastBid } from './engine';

/**
 * A plain natural bidding system (five-card majors, 15–17 no trump, strong 2♣, weak twos) and
 * simple card play: the declarer draws trumps and cashes winners, defenders lead partner's suit.
 */

const DECK = makeDeck(FULL_RANKS);
const team = (seat: number) => seat % 2;
const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);
const MAJORS: Suit[] = ['S', 'H'];

export const hcp = (h: Card[]) => h.reduce((n, c) => n + Math.max(0, rankOf(c) - 10), 0);
export function lengths(h: Card[]): Record<Suit, number> {
  const l: Record<Suit, number> = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of h) l[suitOf(c)]++;
  return l;
}
export function balanced(h: Card[]) {
  const l = Object.values(lengths(h)).sort((a, b) => a - b);
  return l[0] >= 2 && l[1] >= 3; // 4-3-3-3, 4-4-3-2, 5-3-3-2
}

export function bridgeBot(v: BridgeView, rand: () => number, level: BotLevel = 'normal'): Action {
  if (v.phase === 'auction') return chooseCall(v);
  const card = chooseCard(v, level);
  return { type: 'play', card };
}

// ======================= bidding =======================

interface Shown { min: number; len: Record<Strain, number> }

const bidOf = (level: number, strain: Strain): Action => ({ type: 'bid', level, strain });
const PASS: Action = { type: 'pass' };

/** What partner's calls have shown so far: a minimum point count and suit lengths. */
function partnerShown(calls: Call[], partner: number, me: number): Shown {
  const s: Shown = { min: 0, len: { C: 0, D: 0, H: 0, S: 0, N: 0 } };
  const show = (st: Strain, n: number) => (s.len[st] = Math.max(s.len[st], n));
  for (let i = 0; i < calls.length; i++) {
    const c = calls[i];
    if (c.seat !== partner) continue;
    const before = calls.slice(0, i);
    const firstBid = before.find(x => x.kind === 'bid');
    const ourEarlier = before.filter(x => x.kind === 'bid' && team(x.seat) === team(partner));
    const myBids = before.filter(x => x.kind === 'bid' && x.seat === me) as Extract<Call, { kind: 'bid' }>[];
    const theirs = before.filter(x => x.kind === 'bid' && team(x.seat) !== team(partner));
    if (c.kind === 'double') {
      // A double of their low bid before we have bid is for takeout: opening values, support for the rest.
      const lb = lastBid(before);
      if (!ourEarlier.length && lb && lb.level <= 2) {
        s.min = Math.max(s.min, 12);
        for (const su of SUITS) if (!theirs.some(x => x.kind === 'bid' && x.strain === su)) show(su, 3);
      }
      continue;
    }
    if (c.kind !== 'bid') continue;
    const { level, strain } = c;
    if (!firstBid) {
      // Partner opened.
      if (strain === 'N') s.min = Math.max(s.min, level === 1 ? 15 : level === 2 ? 20 : 25);
      else if (level === 1) {
        s.min = Math.max(s.min, 12);
        show(strain, strain === 'H' || strain === 'S' ? 5 : 3);
      } else if (level === 2 && strain === 'C') s.min = Math.max(s.min, 22);
      else {
        s.min = Math.max(s.min, 6);
        show(strain, level === 2 ? 6 : 7);
      }
      continue;
    }
    const myOpening = firstBid.kind === 'bid' && firstBid.seat === me ? firstBid : null;
    const myLast = [...before].reverse().find(x => x.seat === me);
    if (!myBids.length && myLast?.kind === 'double') {
      // Answering my takeout double: forced, so it shows a suit but not values (unless it jumps).
      show(strain, 4);
      const lb = lastBid(before);
      const cheapestLevel = lb ? (bidRank(lb.level, strain) > bidRank(lb.level, lb.strain) ? lb.level : lb.level + 1) : 1;
      if (level > cheapestLevel) s.min = Math.max(s.min, 9);
      continue;
    }
    if (myOpening && myOpening.level === 2 && myOpening.strain === 'C') {
      // After my strong 2♣: 2♦ waiting shows nothing; a first answer in a suit shows 8+ and five cards.
      // Later bids only place the contract.
      if (myBids.length === 1 && !(level === 2 && strain === 'D')) {
        if (strain !== 'N') show(strain, 5);
        s.min = Math.max(s.min, 8);
      } else if (strain !== 'N') show(strain, myBids.some(b => b.strain === strain) ? 3 : 4);
      continue;
    }
    if (myBids.length === 1 && myBids[0].strain === 'N' && myBids[0].level <= 2) {
      // Answers to my no trump (opening or overcall) are counted from its range.
      const base = myBids[0].level === 1 ? 15 : 20;
      if (strain === 'N') s.min = Math.max(s.min, (level === 2 ? 23 : level === 3 ? 25 : 31) - base);
      else {
        show(strain, level >= 4 ? 6 : 5);
        s.min = Math.max(s.min, level >= 4 ? 25 - base : 0);
      }
      continue;
    }
    if (myBids.length && !theirsOpened(before, partner)) {
      // Responding to (or continuing after) my bids.
      const mine = myBids.map(b => b.strain);
      if (strain === 'N') s.min = Math.max(s.min, level === 1 ? 6 : level === 2 ? 11 : 13);
      else if (mine.includes(strain)) {
        show(strain, 3);
        s.min = Math.max(s.min, level >= 3 ? 10 : 6);
      } else {
        show(strain, 4);
        s.min = Math.max(s.min, level === 1 ? 6 : 10);
      }
      continue;
    }
    if (strain === 'N') s.min = Math.max(s.min, 15);
    else {
      // An overcall, or a bid of a suit already shown.
      const rebid = ourEarlier.some(x => x.seat === partner && x.kind === 'bid' && x.strain === strain);
      show(strain, rebid ? 6 : 5);
      s.min = Math.max(s.min, level >= 2 ? 10 : 8);
    }
  }
  return s;
}

const theirsOpened = (before: Call[], seat: number) => {
  const first = before.find(x => x.kind === 'bid');
  return !!first && team(first.seat) !== team(seat);
};

function chooseCall(v: BridgeView): Action {
  const me = v.seat;
  const partner = (me + 2) % 4;
  const calls = v.calls;
  const legal = legalCalls(calls, me);
  const canBid = (level: number, strain: Strain) => level <= 7 && legal.bids.some(b => b.level === level && b.strain === strain);
  const cheapest = (strain: Strain) => legal.bids.find(b => b.strain === strain)?.level ?? 99;
  const h = v.hand;
  const pts = hcp(h);
  const L = lengths(h);
  const bal = balanced(h);
  const longest = (suits: Suit[]) => suits.slice().sort((a, b) => L[b] - L[a] || SUITS.indexOf(a) - SUITS.indexOf(b))[0];

  const bids = calls.filter(c => c.kind === 'bid') as Extract<Call, { kind: 'bid' }>[];
  const myCalls = calls.filter(c => c.seat === me);
  const iHaveBid = myCalls.some(c => c.kind === 'bid');
  const partnerBids = bids.filter(b => b.seat === partner);
  const oppBids = bids.filter(b => team(b.seat) !== team(me));
  const last = lastBid(calls);

  // ---- opening ----
  if (!bids.length) {
    if (bal && pts >= 15 && pts <= 17) return bidOf(1, 'N');
    if (bal && pts >= 20 && pts <= 21) return bidOf(2, 'N');
    if (pts >= 22) return bidOf(2, 'C');
    const two = Object.values(L).sort((a, b) => b - a);
    if (pts >= 12 || pts + two[0] + two[1] >= 20) {
      if (L.S >= 5 || L.H >= 5) return bidOf(1, L.S >= L.H ? 'S' : 'H');
      return bidOf(1, L.D > L.C || (L.D === 4 && L.C === 4) ? 'D' : 'C');
    }
    if (pts >= 5 && pts <= 10) {
      const seven = SUITS.find(su => L[su] >= 7);
      if (seven) return bidOf(3, seven);
      const six = (['S', 'H', 'D'] as Suit[]).find(su => L[su] === 6);
      if (six) return bidOf(2, six);
    }
    return PASS;
  }

  const P = partnerShown(calls, partner, me);
  const opener = bids[0];

  // ---- responding to partner's opening ----
  if (opener.seat === partner && !iHaveBid && myCalls.every(c => c.kind === 'pass')) {
    const o = opener;
    const pick = (level: number, strain: Strain): Action | null => (canBid(level, strain) ? bidOf(level, strain) : null);
    if (o.strain === 'N' && o.level === 1) {
      if (pts >= 18) return pick(6, 'N') ?? PASS;
      if (pts >= 10) return (L.S >= 6 ? pick(4, 'S') : L.H >= 6 ? pick(4, 'H') : null) ?? pick(3, 'N') ?? PASS;
      if (pts >= 8) return pick(2, 'N') ?? PASS;
      return PASS;
    }
    if (o.strain === 'N' && o.level === 2) {
      if (pts >= 13) return pick(6, 'N') ?? PASS;
      if (pts >= 5) return (L.S >= 6 ? pick(4, 'S') : L.H >= 6 ? pick(4, 'H') : null) ?? pick(3, 'N') ?? PASS;
      return PASS;
    }
    if (o.strain === 'C' && o.level === 2) {
      const five = MAJORS.find(su => L[su] >= 5);
      if (pts >= 8 && five) return pick(2, five) ?? PASS;
      return pick(2, 'D') ?? PASS;
    }
    if (o.level >= 2) {
      // Weak two or preempt: raise a major to game with support and a good hand.
      if ((o.strain === 'H' || o.strain === 'S') && L[o.strain] >= 3 && pts >= 15) return pick(4, o.strain) ?? PASS;
      return PASS;
    }
    // One of a suit.
    if (pts < 6) return PASS;
    const X = o.strain as Suit;
    const major = X === 'H' || X === 'S';
    if (L[X] >= (major ? 3 : 5)) {
      const support = pts + Object.values(L).reduce((n, k) => n + (k === 0 ? 3 : k === 1 ? 2 : k === 2 ? 1 : 0), 0);
      if (major) {
        if (support >= 13) return pick(4, X) ?? PASS;
        if (support >= 10) return pick(3, X) ?? pick(4, X) ?? PASS;
        return pick(2, X) ?? PASS;
      }
      if (pts >= 13 && bal) return pick(3, 'N') ?? PASS;
      if (pts >= 10) return pick(3, X) ?? PASS;
      return pick(2, X) ?? PASS;
    }
    // A new suit at the one level: the cheapest 4-card suit, majors up the line.
    const oneLevel = (['D', 'H', 'S'] as Suit[]).filter(su => L[su] >= 4 && canBid(1, su));
    if (oneLevel.length) {
      const fives = oneLevel.filter(su => L[su] >= 5);
      return bidOf(1, fives.length ? longest(fives) : oneLevel[0]);
    }
    if (pts >= 13 && bal) return pick(3, 'N') ?? PASS;
    if (pts >= 10) {
      const two = SUITS.filter(su => su !== X && L[su] >= (su === 'H' ? 5 : 4) && canBid(2, su));
      if (two.length) return bidOf(2, longest(two));
      if (bal) return pick(2, 'N') ?? PASS;
    }
    return pick(1, 'N') ?? PASS;
  }

  // ---- the opponents opened and we haven't bid ----
  if (team(opener.seat) !== team(me) && !iHaveBid && !partnerBids.length && !calls.some(c => c.seat === partner && c.kind === 'double')) {
    const theirSuits = new Set(oppBids.map(b => b.strain));
    if (bal && pts >= 15 && pts <= 18 && canBid(1, 'N')) return bidOf(1, 'N');
    const five = SUITS.filter(su => L[su] >= 5 && !theirSuits.has(su));
    if (five.length && pts >= 8 && pts <= 16) {
      const su = longest(five);
      const lvl = cheapest(su);
      if (lvl === 1 || (lvl === 2 && pts >= 10)) return bidOf(lvl, su);
    }
    const lb = last!;
    const short = lb.strain !== 'N' && L[lb.strain as Suit] <= 2;
    if (legal.double && lb.level <= 2 && team(lb.seat) !== team(me) && ((pts >= 12 && short) || pts >= 17)) return { type: 'double' };
    return PASS;
  }

  // ---- partner doubled for takeout: bid our best unbid suit ----
  const pDouble = [...calls].reverse().find(c => c.seat === partner);
  if (pDouble?.kind === 'double' && !iHaveBid && P.min >= 12 && calls[calls.length - 1].kind === 'pass') {
    const theirSuits = new Set(oppBids.map(b => b.strain));
    const unbid = SUITS.filter(su => !theirSuits.has(su));
    const su = longest(unbid.filter(x => MAJORS.includes(x) && L[x] >= 4).length ? unbid.filter(x => MAJORS.includes(x) && L[x] >= 4) : unbid);
    const lvl = cheapest(su) + (pts >= 10 && cheapest(su) <= 2 ? 1 : 0);
    if (canBid(lvl, su)) return bidOf(lvl, su);
    if (canBid(cheapest(su), su)) return bidOf(cheapest(su), su);
    return PASS;
  }

  // ---- everything later: aim for the right level with partner's shown values ----
  const lengthPts = SUITS.reduce((n, su) => n + Math.max(0, L[su] - 4), 0);
  const combined = pts + lengthPts + P.min;
  const fits = SUITS.filter(su => L[su] + P.len[su] >= 8).sort((a, b) => (MAJORS.includes(b) ? 1 : 0) - (MAJORS.includes(a) ? 1 : 0) || L[b] + P.len[b] - (L[a] + P.len[a]));
  const fit = fits[0] ?? null;
  const ours = !!last && team(last.seat) === team(me);
  const partnerLast = [...calls].reverse().find(c => c.seat === partner);
  const myLastBid = [...bids].reverse().find(b => b.seat === me);
  // Partner named a new suit below game after I bid: don't leave them there.
  const forced = !!partnerLast && partnerLast.kind === 'bid' && last === partnerLast && partnerLast.strain !== 'N' && !!myLastBid &&
    !bids.some(b => (b.seat === me || b.seat === partner) && b !== partnerLast && b.strain === partnerLast.strain) &&
    partnerLast.level <= 3 && bids.indexOf(partnerLast) > bids.indexOf(myLastBid);

  const myBidCount = bids.filter(b => b.seat === me).length;
  const partnerJustBid = !!partnerLast && partnerLast === last;
  if (opener.seat === me && myBidCount === 1 && partnerJustBid) {
    // After my strong 2♣ and partner's answer, describe the hand: no trump with a balanced hand, else my suit.
    if (opener.level === 2 && opener.strain === 'C') {
      if (bal) {
        const lvl = pts >= 25 ? 3 : cheapest('N');
        if (canBid(lvl, 'N')) return bidOf(lvl, 'N');
      }
      const su = longest(SUITS);
      if (canBid(cheapest(su), su) && cheapest(su) <= 4) return bidOf(cheapest(su), su);
    }
  }
  const myFirst = bids.find(b => b.seat === me);
  if (myFirst && myFirst.strain === 'N' && myFirst.level <= 2 && myBidCount === 1 && partnerJustBid) {
    // My no trump showed a narrow range; partner places the contract. Accept an invitation with a maximum.
    const pl = partnerLast as Extract<Call, { kind: 'bid' }>;
    if (myFirst.level === 1 && pl.strain === 'N' && pl.level === 2) return pts >= 16 && canBid(3, 'N') ? bidOf(3, 'N') : PASS;
    return PASS;
  }
  if (opener.seat === me && opener.level === 2 && opener.strain === 'C' && myBidCount >= 2 && partnerJustBid && last!.level >= 3) {
    // After 2♣ and a rebid, partner's game bid is to play unless we have slam values.
    if (pts + P.min < 33) return PASS;
  }

  let target: { level: number; strain: Strain } | null = null;
  // Slams need the high cards: length points only count with a trump fit.
  if (fit && combined >= 33) target = { level: combined >= 37 ? 7 : 6, strain: fit };
  else if (!fit && pts + P.min >= 33) target = { level: pts + P.min >= 37 ? 7 : 6, strain: 'N' };
  else if (combined >= 25) {
    if (fit && MAJORS.includes(fit)) target = { level: 4, strain: fit };
    else if (fit && combined >= 29 && !bal) target = { level: 5, strain: fit };
    else target = { level: 3, strain: 'N' };
  } else if (fit) {
    const total = L[fit] + P.len[fit];
    target = { level: Math.max(1, Math.min(3, total - 6, combined >= 20 ? 3 : 2)), strain: fit };
  }

  if (target) {
    if (ours && last!.level >= target.level && !forced) return PASS;
    if (canBid(target.level, target.strain)) {
      // Games and slams are bid directly; part scores at the cheapest level.
      const lvl = target.level >= 3 && (target.strain === 'N' || target.level >= 4) ? target.level : Math.min(target.level, cheapest(target.strain));
      if (canBid(lvl, target.strain)) return bidOf(lvl, target.strain);
    }
  }

  if (!ours && last) {
    // Their contract: double when it looks like it goes down.
    const theirTrump = last.strain;
    const stack = theirTrump !== 'N' ? L[theirTrump as Suit] : 0;
    if (legal.double && last.level >= 2 && pts >= 11 && (stack >= 4 || (last.level >= 4 && combined >= 22 && !fit))) return { type: 'double' };
  }

  if (forced) {
    const pS = (partnerLast as Extract<Call, { kind: 'bid' }>).strain;
    const tryBid = (su: Strain) => {
      const lvl = cheapest(su);
      return lvl <= 4 && canBid(lvl, su) ? bidOf(lvl, su) : null;
    };
    if (pS !== 'N' && L[pS as Suit] >= 4) {
      const r = tryBid(pS);
      if (r) return r;
    }
    const mine = myLastBid && myLastBid.strain !== 'N' ? (myLastBid.strain as Suit) : null;
    if (mine && L[mine] >= 6) {
      const r = tryBid(mine);
      if (r) return r;
    }
    if (bal) {
      const r = tryBid('N');
      if (r) return r;
    }
    const r = tryBid(longest(SUITS.filter(su => su !== pS)));
    if (r) return r;
  }
  return PASS;
}

// ======================= card play =======================

function chooseCard(v: BridgeView, level: BotLevel): Card {
  const legal = v.legal;
  if (legal.length === 1) return legal[0];
  const c = v.contract!;
  const trump: Suit | null = c.strain === 'N' ? null : (c.strain as Suit);
  const acting = v.actingFor ?? v.seat;
  const declarerSide = team(acting) === team(c.declarer);
  const dummySeat = (c.declarer + 2) % 4;
  const mine = acting === v.seat ? v.hand : v.dummy?.cards ?? [];
  // The declarer sees both hands of the side; dummy is public to everyone.
  const partnerCards = declarerSide ? (acting === v.seat ? v.dummy?.cards ?? [] : v.hand) : [];
  const ours = [...mine, ...partnerCards];
  const played = v.played ?? [];
  const master = (card: Card) => isMaster(card, ours, played, DECK, rankOf);
  const trick = v.trick;
  const lowest = (cards: Card[]) => cards.slice().sort(byRank)[0];
  const highest = (cards: Card[]) => cards.slice().sort(byRank)[cards.length - 1];
  const hard = level === 'hard';

  // ---------- leading ----------
  if (!trick.length) {
    if (!played.length) return openingLead(v, legal, trump);
    if (declarerSide) {
      if (trump) {
        const theirTrumps = outstanding(trump, ours, played, DECK);
        const ourTrumps = ours.filter(x => suitOf(x) === trump).length;
        const myTrumps = legal.filter(x => suitOf(x) === trump);
        if (theirTrumps > 0 && myTrumps.length && ourTrumps > theirTrumps) {
          const top = myTrumps.filter(master);
          return top.length ? highest(top) : lowest(myTrumps);
        }
        const safe = legal.filter(x => suitOf(x) !== trump && master(x));
        if (safe.length && (theirTrumps === 0 || hard)) return highest(safe);
      } else {
        const cash = legal.filter(master);
        if (cash.length) {
          // Cash the suit where we have the most winners first.
          const n = (su: Suit) => cash.filter(x => suitOf(x) === su).length;
          return highest(cash.filter(x => suitOf(x) === SUITS.slice().sort((a, b) => n(b) - n(a))[0]));
        }
      }
      // Lead toward the other hand's high cards.
      const strengthIn = (su: Suit) => partnerCards.filter(x => suitOf(x) === su).reduce((n, x) => n + Math.max(0, rankOf(x) - 10), 0);
      const pool = legal.filter(x => suitOf(x) !== trump);
      const from = pool.length ? pool : legal;
      const best = SUITS.filter(su => from.some(x => suitOf(x) === su)).sort((a, b) => strengthIn(b) - strengthIn(a))[0];
      return lowest(from.filter(x => suitOf(x) === best));
    }
    // Defenders: return partner's suit, cash winners, else lead from length.
    const partner = (acting + 2) % 4;
    const partnerSuits = partnerLeads(v, partner);
    for (const su of partnerSuits) {
      const inSuit = legal.filter(x => suitOf(x) === su);
      if (inSuit.length) return inSuit.some(master) ? highest(inSuit) : lowest(inSuit);
    }
    const theirTrumps = trump ? outstanding(trump, mine, played, DECK) : 0;
    const dummyVoid = (su: Suit) => (v.dummy?.cards ?? []).every(x => suitOf(x) !== su);
    const cash = legal.filter(x => master(x) && suitOf(x) !== trump && (!trump || !dummyVoid(suitOf(x)) || theirTrumps === 0));
    if (cash.length && (hard || rankOf(cash[0]) === 14)) return highest(cash);
    const plain = legal.filter(x => suitOf(x) !== trump && (!hard || !trump || !dummyVoid(suitOf(x))));
    const from = plain.length ? plain : legal;
    const l = lengths(from);
    const su = SUITS.filter(x => l[x] > 0).sort((a, b) => l[b] - l[a])[0];
    return lowest(from.filter(x => suitOf(x) === su));
  }

  // ---------- following ----------
  const led = suitOf(trick[0].card);
  const winnerSeat = trickWinner(trick, trump, rankOf);
  const partnerWinning = team(winnerSeat) === team(acting);
  const winnerCard = trick.find(p => p.seat === winnerSeat)!.card;
  const toWin = legal.filter(x => wouldWin(trick, x, trump, rankOf)).sort(byRank);
  const following = suitOf(legal[0]) === led && legal.every(x => suitOf(x) === led);
  const lastToPlay = trick.length === 3;
  // The declarer knows whether the other hand of the side, still to play, can win.
  const partnerSeat = (acting + 2) % 4;
  const partnerStillToPlay = trick.length < 3 && !trick.some(p => p.seat === partnerSeat);
  const partnerCanWin = declarerSide && partnerStillToPlay && partnerCards.some(x => suitOf(x) === led && wouldWin(trick, x, trump, rankOf) && master(x));

  if (following) {
    if (partnerWinning && (lastToPlay || isMaster(winnerCard, ours, played, DECK, rankOf) || trick.length === 2)) return lowest(legal);
    if (partnerCanWin) return lowest(legal);
    if (trick.length === 1 && !lastToPlay) {
      // Second hand low, unless we hold a sure winner.
      const sure = toWin.filter(master);
      if (sure.length && (hard || declarerSide)) return sure[0];
      return lowest(legal);
    }
    if (toWin.length) {
      const sure = toWin.filter(master);
      return lastToPlay ? toWin[0] : sure[0] ?? toWin[toWin.length - 1];
    }
    return lowest(legal);
  }

  // Can't follow suit: ruff if it helps, else throw the least useful card.
  const trumps = trump ? legal.filter(x => suitOf(x) === trump) : [];
  const ruffs = trumps.filter(x => wouldWin(trick, x, trump, rankOf)).sort(byRank);
  const partnerSafe = partnerWinning && (lastToPlay || isMaster(winnerCard, ours, played, DECK, rankOf));
  if (ruffs.length && !partnerSafe && !partnerCanWin) return ruffs[0];
  const discards = legal.filter(x => suitOf(x) !== trump);
  const pool = discards.length ? discards : legal;
  const keep = (x: Card) => (master(x) ? 100 : 0) + rankOf(x) - lengths(pool)[suitOf(x)];
  return pool.slice().sort((a, b) => keep(a) - keep(b))[0];
}

/** Suits partner has led this deal (from the last trick back), as far as the view tells: their lead to the trick in progress. */
function partnerLeads(v: BridgeView, partner: number): Suit[] {
  const out: Suit[] = [];
  if (v.lastTrick && v.lastTrick[0]?.seat === partner) out.push(suitOf(v.lastTrick[0].card));
  // Partner's bid suits are worth leading too.
  for (const c of v.calls) if (c.seat === partner && c.kind === 'bid' && c.strain !== 'N' && !out.includes(c.strain as Suit)) out.push(c.strain as Suit);
  return out.filter(su => su !== (v.contract!.strain === 'N' ? null : v.contract!.strain));
}

function openingLead(v: BridgeView, legal: Card[], trump: Suit | null): Card {
  const partner = (v.seat + 2) % 4;
  const l = lengths(legal);
  const inSuit = (su: Suit) => legal.filter(x => suitOf(x) === su).sort((a, b) => rankOf(b) - rankOf(a));
  // Partner's suit: top of a doubleton, otherwise low.
  for (const su of partnerLeads(v, partner)) {
    const cards = inSuit(su);
    if (cards.length) return cards.length <= 2 ? cards[0] : cards[cards.length - 1];
  }
  // Top of a sequence: A-K, K-Q, Q-J, J-10.
  for (const su of SUITS) {
    if (su === trump) continue;
    const cards = inSuit(su);
    if (cards.length >= 2 && rankOf(cards[0]) >= 11 && rankOf(cards[0]) - rankOf(cards[1]) === 1) return cards[0];
  }
  if (trump && legal.some(x => suitOf(x) === trump)) {
    const single = SUITS.find(su => su !== trump && l[su] === 1);
    if (single) return inSuit(single)[0];
  }
  // Fourth best from the longest suit, not leading away from an ace.
  const suits = SUITS.filter(su => su !== trump && l[su] > 0).sort((a, b) => l[b] - l[a]);
  const choice = suits.find(su => !(inSuit(su)[0] && rankOf(inSuit(su)[0]) === 14)) ?? suits[0];
  if (!choice) return legal.slice().sort(byRank)[0];
  const cards = inSuit(choice);
  return cards.length >= 4 ? cards[3] : cards[cards.length - 1];
}
