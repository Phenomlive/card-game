import { useEffect, useState } from 'react';
import { Card } from '../core/cards';
import { Play } from '../core/trick';
import { GAME_LIST } from '../games';
import { useApp } from '../store';
import { CardView } from './CardView';
import { Rules } from './Rules';
import { Modal } from './Modal';
import { useCountdown } from './useCountdown';

const POS = ['bottom', 'left', 'top', 'right'] as const;

export function Table() {
  const { view, names, room, leave, lobby, mySeat } = useApp();
  const [selected, setSelected] = useState<Card[]>([]);
  const [showScores, setShowScores] = useState(false);
  const [showLast, setShowLast] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const msLeft = useCountdown(view);

  const selectKey = view?.prompt?.select ? view.phase + view.hand.length : '';
  useEffect(() => setSelected([]), [selectKey]);

  if (!view || !room) return null;
  const me = view.seat;
  const rel = (seat: number) => (seat - me + 4) % 4;
  const myTurn = view.turn === me;
  const select = view.prompt?.select;
  const isHost = lobby?.owner === mySeat;
  const teams = GAME_LIST.find(g => g.id === view.game)!.teams;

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
        <div className="seat-info">{out ? 'Sitting out' : view.seatInfo[seat]}</div>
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
      <CardView card={p.card} highlight={view.trickWinner === p.seat} />
    </div>
  );

  return (
    <div className="table-wrap">
      <header className="topbar">
        <div className="badges">
          {view.badges.map((b, i) => (
            <span key={i} className="badge">
              {b}
            </span>
          ))}
        </div>
        <div className="actions">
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

      <div className="felt">
        {[0, 1, 2, 3].map(seatBox)}
        <div className="trick">{view.trick.map(trickCard)}</div>
        <div className={'status' + (myTurn || onClock(me) ? ' mine' : '') + (onClock(me) && msLeft! <= 5000 ? ' hurry' : '')}>
          {view.status}
          {onClock(me) && ` · ${Math.ceil(msLeft! / 1000)}s`}
        </div>
      </div>

      <div className="bottom">
        {view.prompt && (
          <div className="prompt">
            <div className="prompt-title">{view.prompt.title}</div>
            <div className="prompt-buttons">
              {view.prompt.buttons.map((b, i) => (
                <button key={i} className={b.primary ? 'primary' : ''} onClick={() => room.act(b.action)}>
                  {b.label}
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
                <li key={i}>{l}</li>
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

