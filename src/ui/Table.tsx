import { useEffect, useState } from 'react';
import { Card, SUIT_SYMBOL, isRed, suitOf } from '../core/cards';
import { Play } from '../core/trick';
import { GAME_LIST } from '../games';
import { useApp } from '../store';
import { CardView } from './CardView';
import { Rules } from './Rules';
import { Modal } from './Modal';
import { useCountdown } from './useCountdown';
import { SuitText } from './SuitText';
import { useMuted, useSounds } from './useSounds';
import { Scoreboard, TrumpInfo } from '../core/types';

const POS = ['bottom', 'left', 'top', 'right'] as const;

export function Table() {
  const { view, names, room, leave, lobby, mySeat, error } = useApp();
  const [selected, setSelected] = useState<Card[]>([]);
  const [showScores, setShowScores] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const msLeft = useCountdown(view);
  const [muted, setMuted] = useMuted();
  const teamsGame = !!view && GAME_LIST.find(g => g.id === view.game)!.teams;
  const myClock = view && msLeft !== null && view.timer?.seats.includes(view.seat) ? Math.ceil(msLeft / 1000) : null;
  useSounds(view, teamsGame, error, myClock);

  const selectKey = view?.prompt?.select ? view.phase + view.hand.length : '';
  useEffect(() => setSelected([]), [selectKey]);

  if (!view || !room) return null;
  const me = view.seat;
  const rel = (seat: number) => (seat - me + 4) % 4;
  const myTurn = view.turn === me;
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
    if (myTurn && view.legal.includes(c)) room.act({ type: 'play', card: c });
  };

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
    return (
      <div key={seat} className={`seat seat-${pos}${view.turn === seat ? ' active' : ''}${out ? ' out' : ''}`}>
        <div className="seat-label">
          {teams && <span className={'team-tag t' + (seat % 2)}>{seat % 2 === 0 ? 'A' : 'B'}</span>}
          <b>{names[seat]}</b>
          {seat === me && ' (you)'}
        </div>
        <div className="seat-info">{out ? 'Sitting out' : <SuitText text={view.seatInfo[seat]} />}</div>
        {clockFor(seat)}
        {seat !== me && !out && (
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

      <div className="felt">
        {view.trump && <TrumpEmblem t={view.trump} />}
        {[0, 1, 2, 3].map(seatBox)}
        <div className="trick">{view.trick.map(trickCard)}</div>
        <div className={'status' + (myTurn || onClock(me) ? ' mine' : '') + (onClock(me) && msLeft! <= 5000 ? ' hurry' : '')}>
          <SuitText text={view.status} />
          {onClock(me) && ` · ${Math.ceil(msLeft! / 1000)}s`}
        </div>
      </div>

      <div className="bottom">
        {view.prompt && (
          <div className="prompt">
            <div className="prompt-title">
              <SuitText text={view.prompt.title} />
            </div>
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
                selected={selected.includes(c)}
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
            <ul>
              {view.roundSummary.map((l, i) => (
                <li key={i}>
                  <SuitText text={l} />
                </li>
              ))}
            </ul>
            <ScoreTable score={view.score} />
            {view.over ? (
              isHost ? (
                <div className="row center">
                  <button className="primary" onClick={() => room.backToLobby?.()}>
                    Back to lobby
                  </button>
                </div>
              ) : (
                <p className="hint">Waiting for the host…</p>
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
      {showRules && <Rules game={view.game} onClose={() => setShowRules(false)} />}
    </div>
  );
}

/** Big, always-visible trump indicator in the corner of the table. */
function TrumpEmblem({ t }: { t: TrumpInfo }) {
  const symbol = t.suit ? SUIT_SYMBOL[t.suit] : t.title === 'Hidden' ? '?' : '–';
  const red = t.suit ? isRed(t.suit + '2') : false;
  return (
    <div className={'trump-emblem' + (t.suit ? '' : ' no-suit')} title={[t.title, t.note].filter(Boolean).join(' · ')}>
      <div className="te-label">Trump</div>
      <div className={'te-suit' + (red ? ' red' : '')}>{symbol}</div>
      <div className="te-title">{t.title}</div>
      {t.note && <div className="te-note">{t.note}</div>}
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

