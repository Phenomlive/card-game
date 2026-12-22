import { useEffect, useRef, useState } from 'react';
import { Card, SUIT_NAME, SUIT_SYMBOL, Suit, cardLabel, isRed, rankLabel, rankOf, suitOf } from '../core/cards';
import { layOff, meldShape } from '../games/rummy500/melds';
import { Play } from '../core/trick';
import { GAME_LIST } from '../games';
import { useApp } from '../store';
import { CardView } from './CardView';
import { Rules } from './Rules';
import { Modal } from './Modal';
import { useCountdown } from './useCountdown';
import { SuitText } from './SuitText';
import { useMuted, useSounds } from './useSounds';
import { useTwoTap } from './prefs';
import { Action, AuctionView, PokerTableView, PromptButton, RummyTableView, Scoreboard, Splash, TrumpInfo } from '../core/types';

const POS = ['bottom', 'left', 'top', 'right'] as const;

export function Table() {
  const { view, names, room, leave, lobby, mySeat, error } = useApp();
  const [selected, setSelected] = useState<Card[]>([]);
  const [showScores, setShowScores] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showAuction, setShowAuction] = useState(false);
  const [showRanks, setShowRanks] = useState(false);
  const msLeft = useCountdown(view);
  const [muted, setMuted] = useMuted();
  const teamsGame = !!view && GAME_LIST.find(g => g.id === view.game)!.teams;
  const myClock = view && msLeft !== null && view.timer?.seats.includes(view.seat) ? Math.ceil(msLeft / 1000) : null;
  useSounds(view, teamsGame, error, myClock);

  const selectKey = view?.prompt?.select ? view.phase + view.hand.length : '';
  useEffect(() => setSelected([]), [selectKey]);

  // A new table moment (trump revealed, pair, hearts broken): splash it in the middle for a few seconds.
  // Not on the first view, so refreshing or rejoining mid-hand doesn't replay an old one.
  const [splash, setSplash] = useState<Splash | null>(null);
  const prevSplashKey = useRef<string | null | undefined>(undefined);
  const splashNow = view?.splash ?? null;
  const splashKey = view ? splashNow?.key ?? null : undefined;
  useEffect(() => {
    const was = prevSplashKey.current;
    prevSplashKey.current = splashKey;
    if (was !== undefined && splashKey && splashKey !== was && splashNow) {
      setSplash(splashNow);
      const t = setTimeout(() => setSplash(null), 3200);
      return () => clearTimeout(t);
    }
    if (!splashKey) setSplash(null);
  }, [splashKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Speech bubbles: each new bid/call/pass shows at the speaker's seat for a moment.
  const [bubbles, setBubbles] = useState<Record<number, { text: string; n: number } | undefined>>({});
  const prevSpeechN = useRef<number | null | undefined>(undefined);
  const bubbleTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const speech = view?.speech ?? null;
  const speechN = view ? speech?.n ?? null : undefined;
  useEffect(() => {
    const was = prevSpeechN.current;
    prevSpeechN.current = speechN;
    if (was === undefined || !speech || speechN === was) return;
    const seat = speech.seat;
    setBubbles(m => ({ ...m, [seat]: { text: speech.text, n: speech.n } }));
    clearTimeout(bubbleTimers.current[seat]);
    bubbleTimers.current[seat] = setTimeout(() => setBubbles(m => ({ ...m, [seat]: undefined })), 2600);
  }, [speechN]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => Object.values(bubbleTimers.current).forEach(clearTimeout), []);

  // Tap twice to play: the first tap lifts the card.
  const [twoTap] = useTwoTap();
  const [lifted, setLifted] = useState<Card | null>(null);
  const liftKey = view ? `${view.turn}:${view.hand.length}:${view.phase}:${view.dummy?.cards.length ?? ''}` : '';
  useEffect(() => setLifted(null), [liftKey]);

  // Rummy: cards chosen in hand for a meld, lay-off or discard; a discard pile position to take from.
  const [rsel, setRsel] = useState<Card[]>([]);
  const [pick, setPick] = useState<number | null>(null);
  const rStage = view?.rummy?.stage ?? null;
  const rKey = view?.rummy ? `${rStage}:${view.hand.join()}:${view.rummy.discard.length}` : '';
  useEffect(() => {
    setRsel(sel => sel.filter(c => view?.hand.includes(c)));
    setPick(null);
  }, [rKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // During an online game, ask before the page is closed or reloaded: your seat would go to a bot
  // (and a peer-to-peer host's tab runs the whole game). Games against bots are saved, so no need there.
  const guardUnload = !!view && !view.over && !!room && room.role !== 'local';
  useEffect(() => {
    if (!guardUnload) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [guardUnload]);

  // When opponents scroll sideways (rummy on a phone), keep the player on turn in view.
  const oppRowRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = oppRowRef.current;
    const active = row?.querySelector<HTMLElement>('.seat.active');
    if (row && active && row.scrollWidth > row.clientWidth) {
      row.scrollTo({ left: active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
    }
  }, [view?.turn]);

  if (!view || !room) return null;
  const me = view.seat;
  const nSeats = view.handCounts.length;
  const rel = (seat: number) => (seat - me + nSeats) % nSeats;
  const myTurn = view.turn === me;
  /** Bridge: the declarer plays dummy's cards when dummy is on turn. */
  const playingDummy = view.actingFor != null && view.dummy?.seat === view.actingFor;
  const myMove = myTurn || playingDummy;
  const select = view.prompt?.select;
  const isHost = lobby?.owner === mySeat;
  const teams = GAME_LIST.find(g => g.id === view.game)!.teams;
  const trumpSuit = view.trump?.suit ?? null;
  const isTrump = (c: Card) => trumpSuit !== null && suitOf(c) === trumpSuit;

  const rummy = view.rummy ?? null;
  const poker = view.poker ?? null;
  /** Rummy and poker seat any number of players: opponents in a row along the top. */
  const rowLayout = !!(rummy || poker);
  const onCard = (c: Card) => {
    if (rummy) {
      if (rummy.stage === 'meld') setRsel(sel => (sel.includes(c) ? sel.filter(x => x !== c) : [...sel, c]));
      return;
    }
    if (select) {
      setSelected(sel => (sel.includes(c) ? sel.filter(x => x !== c) : sel.length < select.count ? [...sel, c] : sel));
      return;
    }
    // `legal` only holds cards of the hand this seat plays now: its own, or dummy's.
    if (!myMove || !view.legal.includes(c)) return;
    if (twoTap && lifted !== c) {
      setLifted(c);
      return;
    }
    setLifted(null);
    room.act({ type: 'play', card: c });
  };

  /** A human whose connection dropped: the runner marks the name, and a bot plays for them meanwhile. */
  const AWAY = ' (away)';
  const isAway = (seat: number) => !!names[seat]?.endsWith(AWAY);
  const shownName = (seat: number) => (isAway(seat) ? names[seat].slice(0, -AWAY.length) : names[seat]);
  const awayTurn = view.turn !== null && view.turn !== me && isAway(view.turn);

  const onClock = (seat: number) => msLeft !== null && !!view.timer?.seats.includes(seat);
  const clockFor = (seat: number) => {
    if (!onClock(seat)) return null;
    const pct = Math.max(0, Math.min(100, (msLeft! / view.timer!.total) * 100));
    return (
      <div className={'clock' + (msLeft! <= 5000 ? ' hurry' : '')} title="Time left for this turn">
        <div className="clock-bar" style={{ width: pct + '%' }} />
        <span>{Math.ceil(msLeft! / 1000)}s</span>
      </div>
    );
  };

  /** `inRow`: rummy lays out every opponent in a row above the board, whatever their number. */
  const seatBox = (seat: number, inRow = false) => {
    const pos = inRow ? 'opp' : POS[rel(seat)];
    const out = view.sitOut === seat;
    const away = isAway(seat);
    const bubble = bubbles[seat];
    const dummy = view.dummy && view.dummy.seat === seat && seat !== me ? view.dummy : null;
    const pk = view.poker;
    const pkGone = !!pk && (pk.folded[seat] || pk.out[seat]);
    const pkShown = pk?.shown[seat] ?? null;
    const pkWon = pk?.winners?.find(w => w.seat === seat);
    return (
      <div key={seat} className={`seat seat-${pos}${view.turn === seat ? ' active' : ''}${out || pkGone ? ' out' : ''}${away ? ' away' : ''}${dummy ? ' has-dummy' : ''}${pkWon ? ' won' : ''}`}>
        {pk && pk.button === seat && !pk.out[seat] && <span className="pk-button" title="Dealer button">D</span>}
        {bubble && (
          <div key={bubble.n} className="bubble" role="status">
            <SuitText text={bubble.text} />
          </div>
        )}
        <div className="seat-label">
          {teams && <span className={'team-tag t' + (seat % 2)}>{seat % 2 === 0 ? 'A' : 'B'}</span>}
          <b>{shownName(seat)}</b>
          {seat === me && ' (you)'}
          {pkWon && <span className="pk-won">+{pkWon.amount}</span>}
        </div>
        {away && (
          <div className="away-tag" title="Their connection dropped. A bot plays for them until they come back.">
            <span className="away-dot" /> Reconnecting… bot playing
          </div>
        )}
        <div className="seat-info">{out ? 'Sitting out' : <SuitText text={view.seatInfo[seat]} />}</div>
        {seat !== me && !!view.offSuits?.[seat]?.length && <OffChips suits={view.offSuits[seat]} who={`${names[seat]} has`} />}
        {clockFor(seat)}
        {dummy && (
          <DummyHand
            cards={dummy.cards}
            legal={playingDummy ? view.legal : []}
            lifted={lifted}
            trumpSuit={trumpSuit}
            vertical={pos === 'left' || pos === 'right'}
            onCard={onCard}
          />
        )}
        {pk && pk.bets[seat] > 0 && <div className="pk-bet">{pk.bets[seat]}</div>}
        {seat !== me && pkShown && (
          <div className="opp-hand shown">
            {pkShown.map(c => (
              <CardView key={c} card={c} small />
            ))}
          </div>
        )}
        {seat !== me && !out && !dummy && !pkShown && (
          <div className="opp-hand">
            {Array.from({ length: view.handCounts[seat] }).map((_, i) => (
              <CardView key={i} back small />
            ))}
          </div>
        )}
      </div>
    );
  };

  const trickCard = (p: Play) => (
    <div key={p.seat} className={`trick-card from-${POS[rel(p.seat)]}`}>
      <CardView card={p.card} highlight={view.trickWinner === p.seat} trump={isTrump(p.card)} />
    </div>
  );

  return (
    <div className="table-wrap">
      <header className="topbar">
        <div className="badges">
          {view.badges.map((b, i) => (
            <span key={i} className="badge">
              <SuitText text={b} />
            </span>
          ))}
        </div>
        <div className="actions">
          <button className="icon" title={muted ? 'Sound off' : 'Sound on'} aria-label={muted ? 'Turn sound on' : 'Turn sound off'} onClick={() => setMuted(!muted)}>
            <SpeakerIcon muted={muted} />
          </button>
          {view.auction && view.phase !== 'auction' && view.auction.calls.length > 0 && <button onClick={() => setShowAuction(true)}>Bidding</button>}
          {view.poker && <button onClick={() => setShowRanks(true)}>Hand ranks</button>}
          {view.lastTrick && <button onClick={() => setShowLast(true)}>Last trick</button>}
          <button onClick={() => setShowScores(true)}>Scores</button>
          <button onClick={() => setShowRules(true)}>Rules</button>
          <button
            onClick={() => {
              const msg = room.role === 'host' ? 'Leave and close the room for everyone?' : room.role === 'local' ? 'Leave the game? It stays saved: you can resume it from the home screen.' : 'Leave the game? A bot will take your seat.';
              if (confirm(msg)) leave();
            }}
          >
            Leave
          </button>
        </div>
      </header>

      {view.scoreboard && <ScoreStrip board={view.scoreboard} me={me} teams={teams} onOpen={() => setShowScores(true)} />}

      <div className={'felt' + (view.dummy && view.dummy.seat !== me ? ' dummy-' + POS[rel(view.dummy.seat)] : '') + (rummy ? ' rummy' : '') + (poker ? ' poker' : '') + (rowLayout ? ' rowlayout' : '')}>
        {view.trump && <TrumpEmblem t={view.trump} flash={!!splash?.trump} />}
        {splash && (
          <div key={splash.key} className={'reveal-splash' + (splash.red ? ' red' : '')} role="status" onClick={() => setSplash(null)}>
            <div className="rs-label">{splash.label}</div>
            <div className="rs-suit">{splash.symbol}</div>
            <div className="rs-title">
              <SuitText text={splash.title} />
            </div>
            {splash.detail && <div className="rs-by">{splash.detail}</div>}
          </div>
        )}
        {rowLayout ? (
          <>
            <div className="opp-row" ref={oppRowRef}>{Array.from({ length: nSeats - 1 }, (_, k) => seatBox((me + 1 + k) % nSeats, true))}</div>
            {seatBox(me)}
          </>
        ) : (
          [0, 1, 2, 3].map(s => seatBox(s))
        )}
        {poker ? (
          <PokerBoard p={poker} />
        ) : rummy ? (
          <RummyBoard
            t={rummy}
            names={names}
            me={me}
            sel={rsel}
            pick={pick}
            onStock={() => room.act({ type: 'drawStock' })}
            onDiscard={i => {
              // The top card is an ordinary draw; deeper ones take a confirming tap on the button below.
              if (i === rummy.discard.length - 1) room.act({ type: 'takeDiscard', index: i });
              else setPick(pick === i ? null : i);
            }}
            onMeld={id => room.act({ type: 'layoff', meld: id, cards: rsel })}
          />
        ) : (
          <div className={'trick' + (view.trickWinner !== null ? ' sweep-' + POS[rel(view.trickWinner)] : '')}>{view.trick.map(trickCard)}</div>
        )}
        {view.phase === 'call' && view.trick.length === 0 && view.offSuits?.some(v => v.length > 0) && (
          <div className="off-announce" role="status">
            <div className="oa-title">Sides off</div>
            {[0, 1, 2, 3]
              .filter(s => view.offSuits![s].length > 0)
              .map(s => (
                <div key={s} className="oa-row">
                  <span className="oa-name">{s === me ? 'You' : names[s]}</span>
                  <OffChips suits={view.offSuits![s]} who={s === me ? 'You have' : `${names[s]} has`} />
                </div>
              ))}
          </div>
        )}
        {view.auction && (view.phase === 'auction' || view.phase === 'passedOut') && (
          <div className="auction-panel">
            <AuctionTable auction={view.auction} me={me} names={names} />
          </div>
        )}
        <div className={'status' + (myMove || onClock(me) ? ' mine' : '') + (onClock(me) && msLeft! <= 5000 ? ' hurry' : '')}>
          <SuitText text={awayTurn ? `${shownName(view.turn!)} is offline — a bot is playing for them` : view.status} />
          {onClock(me) && ` · ${Math.ceil(msLeft! / 1000)}s`}
        </div>
        {lifted && <div className="tap-hint">Tap the card again to play it</div>}
      </div>

      <div className="bottom">
        {poker && myTurn && (view.phase === 'preflop' || view.phase === 'flop' || view.phase === 'turn' || view.phase === 'river') && (
          <BetBar key={view.phase + poker.pot} p={poker} act={a => room.act(a)} />
        )}
        {poker?.myHand && !poker.folded[me] && (
          <button className="pk-myhand" onClick={() => setShowRanks(true)} title="See how poker hands rank">
            {poker.myHand}
          </button>
        )}
        {rummy?.stage && (
          <RummyControls
            t={rummy}
            sel={rsel}
            pick={pick}
            act={a => room.act(a)}
            clear={() => {
              setRsel([]);
              setPick(null);
            }}
          />
        )}
        {view.prompt && (
          <div className="prompt">
            <div className="prompt-title">
              <SuitText text={view.prompt.title} />
            </div>
            {view.prompt.bidBox ? (
              <BidBox key={view.auction?.calls.length} buttons={view.prompt.buttons} onAct={a => room.act(a)} />
            ) : (
            <div className="prompt-buttons">
              {view.prompt.buttons.map((b, i) => (
                <button key={i} className={b.primary ? 'primary' : ''} onClick={() => room.act(b.action)}>
                  <SuitText text={b.label} />
                </button>
              ))}
              {select && (
                <button
                  className="primary"
                  disabled={selected.length !== select.count}
                  onClick={() => room.act({ type: select.actionType, cards: selected })}
                >
                  {select.label} ({selected.length}/{select.count})
                </button>
              )}
            </div>
            )}
          </div>
        )}
        <div className={'hand' + (myTurn ? ' my-turn' : '')} style={{ ['--n' as any]: view.hand.length }}>
          {view.hand.map(c => {
            const playable = select || rummy?.stage === 'meld' ? true : myTurn && view.legal.includes(c);
            return (
              <CardView
                key={c}
                card={c}
                playable={playable}
                dim={!select && !rummy && myTurn && view.legal.length > 0 && !playable}
                highlight={!!rummy?.mustUse && rummy.mustUse === c}
                selected={selected.includes(c) || lifted === c || rsel.includes(c)}
                trump={isTrump(c)}
                onClick={() => onCard(c)}
              />
            );
          })}
        </div>
      </div>

      {(view.phase === 'roundDone' || view.over) && view.roundSummary && (
        <div className="overlay">
          <div className="modal">
            <h2>{view.over ? 'Game over' : 'Hand complete'}</h2>
            {view.result && <p className="result">{view.result}</p>}
            {view.scoreboard && <HandResult board={view.scoreboard} score={view.score} me={me} teams={teams} />}
            <ul className="summary">
              {view.roundSummary.map((l, i) => (
                <li key={i}>
                  <SuitText text={l} />
                </li>
              ))}
            </ul>
            <details className="sheet">
              <summary>Score sheet</summary>
              <ScoreTable score={view.score} />
            </details>
            {view.over ? (
              isHost ? (
                <div className="row center">
                  {room.rematch && (
                    <button className="primary" onClick={() => room.rematch?.()}>
                      Rematch
                    </button>
                  )}
                  <button onClick={() => room.backToLobby?.()}>Back to lobby</button>
                </div>
              ) : (
                <p className="hint">Waiting for the host to start a rematch or go back to the lobby…</p>
              )
            ) : (
              <p className="hint">Next hand starts shortly…</p>
            )}
          </div>
        </div>
      )}

      {showScores && (
        <Modal onClose={() => setShowScores(false)} title="Scores">
          <ScoreTable score={view.score} />
        </Modal>
      )}
      {showLast && view.lastTrick && (
        <Modal onClose={() => setShowLast(false)} title="Last trick">
          <div className="row center">
            {view.lastTrick.map(p => (
              <div key={p.seat} className="last-card">
                <CardView card={p.card} />
                <small>{names[p.seat]}</small>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {showAuction && view.auction && (
        <Modal onClose={() => setShowAuction(false)} title="Bidding">
          <AuctionTable auction={view.auction} me={me} names={names} light />
          {view.auction.final && (
            <p className="auction-final">
              Contract: <SuitText text={view.auction.final} />
            </p>
          )}
        </Modal>
      )}
      {showRanks && (
        <Modal onClose={() => setShowRanks(false)} title="Poker hands, best first">
          <HandRanks mine={view.poker && !view.poker.folded[me] ? view.poker.myRank : null} />
        </Modal>
      )}
      {showRules && <Rules game={view.game} onClose={() => setShowRules(false)} />}
    </div>
  );
}

/**
 * The auction so far, one column per player as seated (left, across, right, you), starting in the
 * dealer's column. Vulnerable players' names are red, as on a bridge board.
 */
function AuctionTable({ auction, me, names, light }: { auction: AuctionView; me: number; names: string[]; light?: boolean }) {
  const cols = [1, 2, 3, 0].map(k => (me + k) % 4);
  const cells: (string | null)[] = Array(cols.indexOf(auction.dealer)).fill(null);
  for (const c of auction.calls) cells.push(c.text);
  if (!light && cells.length % 4 !== 0) cells.push('?'); // whose call it is
  const rows: (string | null)[][] = [];
  for (let i = 0; i < Math.max(cells.length, 1); i += 4) rows.push(cells.slice(i, i + 4));
  return (
    <table className={'auction' + (light ? ' light' : '')}>
      <thead>
        <tr>
          {cols.map(s => (
            <th key={s} className={auction.vul[s % 2] ? 'vul' : ''} title={auction.vul[s % 2] ? 'Vulnerable' : 'Not vulnerable'}>
              {s === me ? 'You' : names[s]?.replace(/ \(away\)$/, '')}
              {s === auction.dealer && <span className="dealer-mark" title="Dealer">D</span>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {[0, 1, 2, 3].map(j => (
              <td key={j} className={r[j] === '?' ? 'next' : r[j] === 'Pass' ? 'pass' : r[j] === 'X' || r[j] === 'XX' ? 'dbl' : ''}>
                {r[j] && r[j] !== '?' ? <SuitText text={r[j]!} /> : r[j] === '?' ? '…' : ''}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A bidding box: pick the level, then the strain. Pass, Double and Redouble sit alongside. */
function BidBox({ buttons, onAct }: { buttons: PromptButton[]; onAct: (a: Action) => void }) {
  const bids = buttons.filter(b => b.action.type === 'bid');
  const others = buttons.filter(b => b.action.type !== 'bid');
  const levels = [1, 2, 3, 4, 5, 6, 7];
  const minLevel = bids.length ? Math.min(...bids.map(b => b.action.level)) : 0;
  const [level, setLevel] = useState(minLevel);
  const strains = ['C', 'D', 'H', 'S', 'N'];
  return (
    <div className="bidbox">
      {bids.length > 0 && (
        <>
          <div className="bb-levels" role="radiogroup" aria-label="Level">
            {levels.map(l => (
              <button key={l} role="radio" aria-checked={level === l} className={level === l ? 'on' : ''} disabled={l < minLevel} onClick={() => setLevel(l)}>
                {l}
              </button>
            ))}
          </div>
          <div className="bb-strains">
            {strains.map(st => {
              const b = bids.find(x => x.action.level === level && x.action.strain === st);
              const sym = st === 'N' ? 'NT' : SUIT_SYMBOL[st as Suit];
              return (
                <button key={st} className={'bb-strain' + (st === 'H' || st === 'D' ? ' red' : '')} disabled={!b} onClick={() => b && onAct(b.action)} aria-label={`Bid ${level} ${st === 'N' ? 'no trump' : SUIT_NAME[st as Suit]}`}>
                  <span className="bb-l">{level}</span>
                  <span className="bb-s">{sym}</span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="bb-calls">
        {others.map((b, i) => (
          <button key={i} className={'bb-call ' + b.action.type} onClick={() => onAct(b.action)}>
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Every poker hand from best to worst, with an example and what it takes; your current hand is marked. */
const HAND_RANKS: { rank: number; name: string; example: Card[]; what: string }[] = [
  { rank: 9, name: 'Royal flush', example: ['S14', 'S13', 'S12', 'S11', 'S10'], what: 'A K Q J 10, all one suit' },
  { rank: 8, name: 'Straight flush', example: ['H9', 'H8', 'H7', 'H6', 'H5'], what: 'Five in a row, all one suit' },
  { rank: 7, name: 'Four of a kind', example: ['C13', 'D13', 'H13', 'S13', 'D7'], what: 'Four cards of one rank' },
  { rank: 6, name: 'Full house', example: ['S10', 'H10', 'D10', 'C4', 'S4'], what: 'Three of a kind plus a pair' },
  { rank: 5, name: 'Flush', example: ['D14', 'D11', 'D8', 'D6', 'D2'], what: 'Five of one suit, not in a row' },
  { rank: 4, name: 'Straight', example: ['C9', 'D8', 'S7', 'H6', 'C5'], what: 'Five in a row, mixed suits (A-2-3-4-5 counts too)' },
  { rank: 3, name: 'Three of a kind', example: ['S7', 'H7', 'C7', 'D13', 'S3'], what: 'Three cards of one rank' },
  { rank: 2, name: 'Two pair', example: ['H12', 'C12', 'S5', 'D5', 'H14'], what: 'Two different pairs' },
  { rank: 1, name: 'Pair', example: ['S11', 'D11', 'C9', 'H6', 'S2'], what: 'Two cards of one rank' },
  { rank: 0, name: 'High card', example: ['H14', 'S10', 'D8', 'C5', 'H3'], what: 'Nothing else: the highest card plays' },
];

function HandRanks({ mine }: { mine: number | null }) {
  return (
    <div className="hand-ranks">
      <ol>
        {HAND_RANKS.map(h => (
          <li key={h.rank} className={h.rank === mine ? 'mine' : ''}>
            <span className="hr-no">{10 - h.rank}</span>
            <div className="hr-text">
              <b>{h.name}</b>
              {h.rank === mine && <span className="hr-you">You have this</span>}
              <small>{h.what}</small>
            </div>
            <span className="hr-cards">
              {h.example.map(c => (
                <Mini key={c} card={c} />
              ))}
            </span>
          </li>
        ))}
      </ol>
      <p className="hint">Your hand is the best five cards from your two and the five on the board. If two hands are the same kind, the higher cards win (then the next highest, the “kicker”). Exactly equal hands split the pot. Suits never rank.</p>
    </div>
  );
}

/** Poker: the pot and the five community cards. */
function PokerBoard({ p }: { p: PokerTableView }) {
  const label = p.street === 'showdown' ? 'Showdown' : p.street ? p.street[0].toUpperCase() + p.street.slice(1) : '';
  return (
    <div className="poker-board">
      <div className="pk-pot">
        <span className="pk-chip" aria-hidden="true" /> Pot <b>{p.pot}</b>
        {label && <span className="pk-street">{label}</span>}
      </div>
      <div className="pk-cards">
        {[0, 1, 2, 3, 4].map(i => (p.board[i] ? <CardView key={p.board[i]} card={p.board[i]} /> : <div key={i} className="pk-slot" />))}
      </div>
    </div>
  );
}

/** Poker: Fold, Check/Call, and a raise with a slider and quick sizes. */
function BetBar({ p, act }: { p: PokerTableView; act: (a: Action) => void }) {
  const canRaise = p.canRaise;
  const bet = Math.max(...p.bets);
  const [to, setTo] = useState(Math.min(p.maxRaiseTo, p.minRaiseTo));
  const clamp = (n: number) => Math.round(Math.max(Math.min(p.minRaiseTo, p.maxRaiseTo), Math.min(p.maxRaiseTo, n)));
  const word = bet === 0 ? 'Bet' : 'Raise to';
  const allIn = to >= p.maxRaiseTo;
  // A "pot" raise: call, then raise by the pot after the call.
  const potTo = bet + p.pot + p.toCall;
  // You can always fold; when checking costs nothing, a second tap confirms it.
  const [confirmFold, setConfirmFold] = useState(false);
  const fold = () => {
    if (p.canCheck && !confirmFold) setConfirmFold(true);
    else act({ type: 'fold' });
  };
  return (
    <div className="prompt betbar">
      {confirmFold && <div className="prompt-title fold-warn">Checking is free. Tap Fold again to give up the hand anyway.</div>}
      <div className="prompt-buttons">
        <button className={'fold' + (confirmFold ? ' confirm' : '')} onClick={fold}>
          {confirmFold ? 'Fold anyway' : 'Fold'}
        </button>
        {p.canCheck ? (
          <button className="primary" onClick={() => act({ type: 'check' })}>
            Check
          </button>
        ) : (
          <button className="primary" onClick={() => act({ type: 'call' })}>
            {p.maxRaiseTo <= bet ? 'All in' : 'Call'} {p.toCall}
          </button>
        )}
        {canRaise && (
          <button className="raise" onClick={() => act(allIn ? { type: 'allIn' } : { type: 'raise', to })}>
            {allIn ? `All in ${p.maxRaiseTo}` : `${word} ${to}`}
          </button>
        )}
      </div>
      {canRaise && p.minRaiseTo < p.maxRaiseTo && (
        <div className="bb-raise">
          <input type="range" min={p.minRaiseTo} max={p.maxRaiseTo} step={1} value={to} onChange={e => setTo(clamp(Number(e.target.value)))} aria-label={`${word} amount`} />
          <div className="bb-quick">
            <button className="small" onClick={() => setTo(clamp(p.minRaiseTo))}>Min</button>
            <button className="small" onClick={() => setTo(clamp(bet + (p.pot + p.toCall) / 2))}>½ pot</button>
            <button className="small" onClick={() => setTo(clamp(potTo))}>Pot</button>
            <button className="small" onClick={() => setTo(p.maxRaiseTo)}>All in</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A small face-up card: rank over suit. */
function Mini({ card, className = '', onClick, title }: { card: Card; className?: string; onClick?: () => void; title?: string }) {
  const su = suitOf(card);
  return (
    <span className={'rm-card' + (isRed(card) ? ' red' : '') + (className ? ' ' + className : '')} onClick={onClick} title={title} role={onClick ? 'button' : undefined}>
      <span className="rm-r">{rankLabel(rankOf(card))}</span>
      <span className="rm-s">{SUIT_SYMBOL[su]}</span>
    </span>
  );
}

/**
 * Rummy: the piles on top (stock, and the discard pile spread out), then a "Melds on the table" area
 * with one row per player who has put cards down: you first, then in turn order.
 */
function RummyBoard({ t, names, me, sel, pick, onStock, onDiscard, onMeld }: {
  t: RummyTableView; names: string[]; me: number; sel: Card[]; pick: number | null;
  onStock: () => void; onDiscard: (i: number) => void; onMeld: (id: number) => void;
}) {
  const drawing = t.stage === 'draw';
  const melding = t.stage === 'meld';
  const n = names.length || 1;
  const order = Array.from({ length: n }, (_, k) => (me + k) % n);
  const rows = order.map(seat => ({ seat, melds: t.melds.filter(m => m.by === seat) })).filter(r => r.melds.length > 0);
  const nameOf = (seat: number) => (seat === me ? 'You' : names[seat]?.replace(/ \(away\)$/, '') ?? `Seat ${seat + 1}`);
  const canLayOff = melding && sel.length > 0 && t.melds.some(m => layOff(m, sel));
  // When the selected cards fit a meld, bring the first one that fits into view (the area scrolls on phones).
  const boardRef = useRef<HTMLDivElement>(null);
  const selKey = sel.join();
  useEffect(() => {
    boardRef.current?.querySelector<HTMLElement>('.rm-meld.fits')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selKey]);
  return (
    <div className="rummy-board" ref={boardRef}>
      <div className="rm-piles">
        <div className="rm-pile">
          <div className="rm-label">Stock</div>
          <button className={'rm-stock' + (drawing && t.stock ? ' live' : '')} disabled={!drawing || !t.stock} onClick={onStock} title="Draw the top card of the stock">
            {t.stock ? <CardView back /> : <div className="rm-empty">Empty</div>}
            <span className="rm-count">{t.stock}</span>
          </button>
        </div>
        <div className="rm-pile rm-pile-discard">
          <div className="rm-label">
            Discard pile
            <span className="rm-sub">{drawing && t.discard.length > 1 ? 'tap a card: you take it and every card to its right' : 'newest on the right'}</span>
          </div>
          <div className={'rm-discard' + (drawing ? ' live' : '')} aria-label="Discard pile">
            {t.discard.length === 0 && <span className="rm-hint">Empty</span>}
            {t.discard.map((c, i) => {
              const ok = drawing && t.takeable.includes(i);
              const taking = pick !== null && i >= pick;
              return (
                <Mini
                  key={c}
                  card={c}
                  className={(ok ? 'takeable' : drawing ? 'locked' : '') + (taking ? ' taking' : '') + (i === t.discard.length - 1 ? ' top' : '')}
                  onClick={ok ? () => onDiscard(i) : undefined}
                  title={ok ? (i === t.discard.length - 1 ? 'Take this card' : `Take this and the ${t.discard.length - 1 - i} to its right`) : undefined}
                />
              );
            })}
          </div>
        </div>
      </div>

      <section className={'rm-table' + (canLayOff ? ' laying' : '')} aria-label="Melds on the table">
        <div className="rm-table-head">
          <span className="rm-table-title">Melds on the table</span>
          {canLayOff && <span className="rm-table-tip">Tap a glowing meld to add your selected cards</span>}
        </div>
        {rows.length === 0 ? (
          <div className="rm-table-empty">
            Nobody has laid anything down yet. Sets (3 or more of a kind) and runs (3 or more in a row of one suit) go here, and anyone can add cards to them.
          </div>
        ) : (
          <div className="rm-rows">
          {rows.map(r => (
            <div key={r.seat} className={'rm-owner-row' + (r.seat === me ? ' me' : '')}>
              <div className="rm-owner">
                <b>{nameOf(r.seat)}</b>
                <span>{t.points[r.seat] ?? 0} pts</span>
              </div>
              <div className="rm-owner-melds">
                {r.melds.map(m => {
                  const fits = melding && sel.length > 0 && !!layOff(m, sel);
                  return (
                    <div
                      key={m.id}
                      className={'rm-meld' + (fits ? ' fits' : '')}
                      onClick={fits ? () => onMeld(m.id) : undefined}
                      role={fits ? 'button' : undefined}
                      title={fits ? 'Lay off the selected cards here' : m.kind === 'set' ? 'A set: same rank' : 'A run: in a row, one suit'}
                    >
                      <span className={'rm-kind ' + m.kind}>{m.kind === 'set' ? 'Set' : 'Run'}</span>
                      <div className="rm-meld-cards">
                        {m.cards.map(c => (
                          <Mini key={c} card={c} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** Rummy turn controls: draw or take, then meld / discard with the cards selected in hand. */
function RummyControls({ t, sel, pick, act, clear }: { t: RummyTableView; sel: Card[]; pick: number | null; act: (a: Action) => void; clear: () => void }) {
  if (t.stage === 'draw') {
    const n = pick !== null ? t.discard.length - pick : 0;
    return (
      <div className="prompt">
        <div className="prompt-title">{t.stock ? 'Draw from the stock, or tap a card in the discard pile' : 'The stock is empty: take a card you can use, or end the hand'}</div>
        <div className="prompt-buttons">
          {pick !== null ? (
            <>
              <button className="primary" onClick={() => act({ type: 'takeDiscard', index: pick })}>
                Take {n} cards <SuitText text={`(from ${cardLabel(t.discard[pick])} up)`} />
              </button>
              <button onClick={clear}>Cancel</button>
            </>
          ) : (
            t.stock > 0 && (
              <button className="primary" onClick={() => act({ type: 'drawStock' })}>
                Draw from stock
              </button>
            )
          )}
          {t.canEnd && <button onClick={() => act({ type: 'endRound' })}>End the hand</button>}
        </div>
      </div>
    );
  }
  const shape = sel.length >= 3 ? meldShape(sel) : null;
  const canDiscard = sel.length === 1 && !t.mustUse && (sel[0] !== t.noDiscard);
  const fitsSomewhere = sel.length > 0 && t.melds.some(m => layOff(m, sel));
  let title = t.mustUse ? `Use the ${cardLabel(t.mustUse)} you took: meld it or lay it off` : 'Select cards to meld or lay off, then select one to discard';
  if (sel.length && fitsSomewhere) title = 'Tap a glowing meld to lay off the selected cards';
  // What the selected cards make, so you know before pressing anything.
  const verdict = shape
    ? { ok: true, text: shape.kind === 'set' ? 'a set ✓' : 'a run ✓' }
    : fitsSomewhere
      ? { ok: true, text: 'fits a meld on the table ✓' }
      : sel.length === 1
        ? { ok: false, text: canDiscard ? 'ready to discard' : t.mustUse ? 'meld the card you took first' : 'you can’t discard this one now' }
        : { ok: false, text: 'not a set or run yet' };
  return (
    <div className="prompt">
      <div className="prompt-title">
        <SuitText text={title} />
      </div>
      {sel.length > 0 && (
        <div className="rm-selection">
          <span className="rm-sel-label">Selected</span>
          <span className="rm-sel-cards">
            {sel.map(c => (
              <Mini key={c} card={c} />
            ))}
          </span>
          <span className={'rm-verdict' + (verdict.ok ? ' ok' : '')}>{verdict.text}</span>
        </div>
      )}
      <div className="prompt-buttons">
        <button className="primary" disabled={!shape} onClick={() => act({ type: 'meld', cards: sel })}>
          Meld{shape ? ` (${shape.kind})` : ''}
        </button>
        <button disabled={!canDiscard} onClick={() => act({ type: 'discard', card: sel[0] })}>
          Discard{sel.length === 1 ? ' ' : ''}
          {sel.length === 1 && <SuitText text={cardLabel(sel[0])} />}
        </button>
        {sel.length > 0 && <button onClick={clear}>Clear</button>}
      </div>
    </div>
  );
}

/** Bridge dummy: face-up cards in suit rows, playable by the declarer when dummy is on turn. */
function DummyHand({ cards, legal, lifted, trumpSuit, vertical, onCard }: { cards: Card[]; legal: Card[]; lifted: Card | null; trumpSuit: Suit | null; vertical: boolean; onCard: (c: Card) => void }) {
  const order: Suit[] = [];
  for (const c of cards) if (!order.includes(suitOf(c))) order.push(suitOf(c));
  const active = legal.length > 0;
  return (
    <div className={'dummy-hand' + (vertical ? ' vertical' : '') + (active ? ' active' : '')} aria-label="Dummy">
      {order.map(su => (
        <div key={su} className={'dm-row' + (isRed(su + '2') ? ' red' : '') + (su === trumpSuit ? ' trump' : '')}>
          <span className="dm-suit">{SUIT_SYMBOL[su]}</span>
          {cards
            .filter(c => suitOf(c) === su)
            .map(c => {
              const ok = legal.includes(c);
              return (
                <button
                  key={c}
                  className={'dm-card' + (ok ? ' playable' : '') + (active && !ok ? ' dim' : '') + (lifted === c ? ' lifted' : '')}
                  disabled={!ok}
                  onClick={() => onCard(c)}
                  aria-label={`${rankLabel(rankOf(c))} of ${SUIT_NAME[su]}`}
                >
                  {rankLabel(rankOf(c))}
                </button>
              );
            })}
        </div>
      ))}
    </div>
  );
}

/** Big, always-visible trump indicator in the corner of the table. */
function TrumpEmblem({ t, flash }: { t: TrumpInfo; flash: boolean }) {
  const symbol = t.suit ? SUIT_SYMBOL[t.suit] : t.title === 'Hidden' ? '?' : '–';
  const red = t.suit ? isRed(t.suit + '2') : false;
  return (
    <div className={'trump-emblem' + (t.suit ? '' : ' no-suit') + (flash ? ' flash' : '')} title={[t.title, t.note].filter(Boolean).join(' · ')}>
      <div className="te-label">Trump</div>
      <div className={'te-suit' + (red ? ' red' : '')}>{symbol}</div>
      <div className="te-title">{t.title}</div>
      {t.note && <div className="te-note">{t.note}</div>}
    </div>
  );
}

/** "Side off" chips: each suit the seat holds none of, struck through. */
function OffChips({ suits, who }: { suits: Suit[]; who: string }) {
  return (
    <div className="off-chips" title={`${who} no ${suits.map(s => SUIT_NAME[s].toLowerCase()).join(' or ')}`}>
      {suits.map(s => (
        <span key={s} className={'off-chip' + (isRed(s + '2') ? ' red' : '')}>
          <span className="oc-sym">{SUIT_SYMBOL[s]}</span>
          <span className="oc-off">off</span>
        </span>
      ))}
    </div>
  );
}

function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" />
      {muted ? (
        <path d="M17 9l5 6M22 9l-5 6" />
      ) : (
        <>
          <path d="M16.5 8.5a5 5 0 0 1 0 7" />
          <path d="M19 6a8.5 8.5 0 0 1 0 12" />
        </>
      )}
    </svg>
  );
}

/** Always-visible scores: one chip per player or team, with this hand's progress. */
function ScoreStrip({ board, me, teams, onOpen }: { board: Scoreboard; me: number; teams: boolean; onOpen: () => void }) {
  return (
    <div className="scorestrip" onClick={onOpen} title="Show the full score sheet">
      <div className="ss-title">{board.title}</div>
      {board.lines.map((l, i) => (
        <div key={i} className={'ss-line' + (l.seats.includes(me) ? ' me' : '') + (l.leading ? ' lead' : '')}>
          <div className="ss-head">
            {teams && <span className={'team-tag t' + (l.seats[0] % 2)}>{l.seats[0] % 2 === 0 ? 'A' : 'B'}</span>}
            <span className="ss-name">
              {l.label}
              {l.seats.includes(me) && !teams && ' (you)'}
            </span>
            {l.leading && <span className="ss-lead" title="Leading">★</span>}
            <span className="ss-total">{l.total}</span>
          </div>
          {l.members && <div className="ss-members">{l.members}</div>}
          {l.detail && <div className="ss-detail">
              <SuitText text={l.detail} />
            </div>}
          {l.bar && (
            <div className={'ss-bar ' + l.bar.tone}>
              <div style={{ width: (l.bar.max ? Math.min(100, (l.bar.value / l.bar.max) * 100) : 0) + '%' }} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * End of a hand: each player's or team's progress bar fills up, this hand's change pops in, and the
 * game total counts up to its new value.
 */
function HandResult({ board, score, me, teams }: { board: Scoreboard; score: { headers: string[]; rows: (string | number)[][] }; me: number; teams: boolean }) {
  // The score sheet's last row is the total; the one before it is the hand just played.
  const handRow = score.rows.length >= 2 ? score.rows[score.rows.length - 2] : null;
  const deltaFor = (label: string) => {
    const col = score.headers.findIndex(h => h === label || h.startsWith(label + ' ('));
    if (!handRow || col < 1) return null;
    const n = Number(handRow[col]);
    return Number.isFinite(n) ? n : null;
  };
  return (
    <div className="hand-result">
      {board.lines.map((l, i) => {
        const delta = deltaFor(l.label);
        const pct = l.bar && l.bar.max ? Math.min(100, (l.bar.value / l.bar.max) * 100) : 0;
        const tone = delta === null || delta === 0 ? 'neutral' : l.bar?.tone ?? (delta > 0 ? 'good' : 'bad');
        return (
          <div key={i} className={'hr-line' + (l.seats.includes(me) ? ' me' : '') + (l.leading ? ' lead' : '')} style={{ animationDelay: i * 90 + 'ms' }}>
            <div className="hr-head">
              {teams && <span className={'team-tag t' + (l.seats[0] % 2)}>{l.seats[0] % 2 === 0 ? 'A' : 'B'}</span>}
              <span className="hr-name">
                {l.label}
                {l.seats.includes(me) && !teams && ' (you)'}
              </span>
              {l.leading && <span className="ss-lead" title="Leading">★</span>}
              {delta !== null && (
                <span className={'hr-delta ' + tone} style={{ animationDelay: 500 + i * 90 + 'ms' }}>
                  {delta > 0 ? '+' : ''}
                  {delta}
                </span>
              )}
              <span className="hr-total">
                <CountUp to={l.total} from={delta} />
              </span>
            </div>
            {l.members && <div className="hr-members">{l.members}</div>}
            {l.detail && (
              <div className="hr-detail">
                <SuitText text={l.detail} />
              </div>
            )}
            {l.bar && (
              <div className={'ss-bar hr-bar ' + l.bar.tone}>
                <div style={{ ['--w' as any]: pct + '%', animationDelay: 150 + i * 90 + 'ms' }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Counts a total up (or down) from before this hand's change to its new value. */
function CountUp({ to, from }: { to: string; from: number | null }) {
  const end = Number(to);
  const decimals = (to.split('.')[1] ?? '').length;
  const start = from !== null && Number.isFinite(end) ? end - from : end;
  const [v, setV] = useState(start);
  useEffect(() => {
    if (!Number.isFinite(end) || start === end || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setV(end);
      return;
    }
    let raf = 0;
    const t0 = performance.now() + 500;
    const tick = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / 700));
      setV(start + (end - start) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{Number.isFinite(end) ? v.toFixed(decimals) : to}</>;
}

function ScoreTable({ score }: { score: { headers: string[]; rows: (string | number)[][] } }) {
  return (
    <div className="score-wrap">
      <table className="score">
        <thead>
          <tr>
            {score.headers.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {score.rows.map((r, i) => (
            <tr key={i} className={i === score.rows.length - 1 ? 'total' : ''}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

