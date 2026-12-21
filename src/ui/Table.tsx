import { useEffect, useRef, useState } from 'react';
import { Card, SUIT_NAME, SUIT_SYMBOL, Suit, isRed, rankLabel, rankOf, suitOf } from '../core/cards';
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
import { Action, AuctionView, PromptButton, Scoreboard, Splash, TrumpInfo } from '../core/types';

const POS = ['bottom', 'left', 'top', 'right'] as const;

export function Table() {
  const { view, names, room, leave, lobby, mySeat, error } = useApp();
  const [selected, setSelected] = useState<Card[]>([]);
  const [showScores, setShowScores] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showAuction, setShowAuction] = useState(false);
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

  if (!view || !room) return null;
  const me = view.seat;
  const rel = (seat: number) => (seat - me + 4) % 4;
  const myTurn = view.turn === me;
  /** Bridge: the declarer plays dummy's cards when dummy is on turn. */
  const playingDummy = view.actingFor != null && view.dummy?.seat === view.actingFor;
  const myMove = myTurn || playingDummy;
  const select = view.prompt?.select;
  const isHost = lobby?.owner === mySeat;
  const teams = GAME_LIST.find(g => g.id === view.game)!.teams;
  const trumpSuit = view.trump?.suit ?? null;
  const isTrump = (c: Card) => trumpSuit !== null && suitOf(c) === trumpSuit;

  const onCard = (c: Card) => {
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

  const seatBox = (seat: number) => {
    const pos = POS[rel(seat)];
    const out = view.sitOut === seat;
    const away = isAway(seat);
    const bubble = bubbles[seat];
    const dummy = view.dummy && view.dummy.seat === seat && seat !== me ? view.dummy : null;
    return (
      <div key={seat} className={`seat seat-${pos}${view.turn === seat ? ' active' : ''}${out ? ' out' : ''}${away ? ' away' : ''}${dummy ? ' has-dummy' : ''}`}>
        {bubble && (
          <div key={bubble.n} className="bubble" role="status">
            <SuitText text={bubble.text} />
          </div>
        )}
        <div className="seat-label">
          {teams && <span className={'team-tag t' + (seat % 2)}>{seat % 2 === 0 ? 'A' : 'B'}</span>}
          <b>{shownName(seat)}</b>
          {seat === me && ' (you)'}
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
        {seat !== me && !out && !dummy && (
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
          {view.lastTrick && <button onClick={() => setShowLast(true)}>Last trick</button>}
          <button onClick={() => setShowScores(true)}>Scores</button>
          <button onClick={() => setShowRules(true)}>Rules</button>
          <button
            onClick={() => {
              if (confirm(room.role === 'host' ? 'Leave and close the room for everyone?' : 'Leave the game?')) leave();
            }}
          >
            Leave
          </button>
        </div>
      </header>

      {view.scoreboard && <ScoreStrip board={view.scoreboard} me={me} teams={teams} onOpen={() => setShowScores(true)} />}

      <div className={'felt' + (view.dummy && view.dummy.seat !== me ? ' dummy-' + POS[rel(view.dummy.seat)] : '')}>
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
        {[0, 1, 2, 3].map(seatBox)}
        <div className={'trick' + (view.trickWinner !== null ? ' sweep-' + POS[rel(view.trickWinner)] : '')}>{view.trick.map(trickCard)}</div>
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
            const playable = select ? true : myTurn && view.legal.includes(c);
            return (
              <CardView
                key={c}
                card={c}
                playable={playable}
                dim={!select && myTurn && view.legal.length > 0 && !playable}
                selected={selected.includes(c) || lifted === c}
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

