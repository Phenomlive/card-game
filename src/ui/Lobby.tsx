import { useState } from 'react';
import { OptionField } from '../core/types';
import { ENGINES, GAME_LIST } from '../games';
import { useApp } from '../store';
import { Rules } from './Rules';

export function Lobby() {
  const { room, lobby, mySeat, leave } = useApp();
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  if (!room) return null;
  if (!lobby)
    return (
      <div className="home">
        <h2>Connecting…</h2>
        <button onClick={leave}>Cancel</button>
      </div>
    );
  const isHost = room.role !== 'client';
  const engine = ENGINES[lobby.gameId];
  const meta = GAME_LIST.find(g => g.id === lobby.gameId)!;
  const link = lobby.code ? `${location.origin}${location.pathname}?room=${lobby.code}` : '';

  const copy = () => {
    navigator.clipboard?.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="home lobby">
      <div className="row spread">
        <h1>{room.role === 'local' ? 'Play vs bots' : 'Game room'}</h1>
        <button onClick={leave}>Leave</button>
      </div>

      {lobby.online && (
        <section className="panel">
          {lobby.code ? (
            <>
              <h2>
                Room code: <span className="room-code">{lobby.code}</span>
              </h2>
              {isHost && (
                <div className="row">
                  <input readOnly value={link} onFocus={e => e.target.select()} />
                  <button onClick={copy}>{copied ? 'Copied!' : 'Copy invite link'}</button>
                </div>
              )}
              {isHost && <p className="hint">Send the link to friends. Empty seats are filled with bots when you start.</p>}
            </>
          ) : (
            <h2>Creating room…</h2>
          )}
        </section>
      )}

      <section className="panel">
        <h2>Game</h2>
        {isHost ? (
          <div className="row wrap">
            {GAME_LIST.map(g => (
              <button key={g.id} className={g.id === lobby.gameId ? 'primary' : ''} onClick={() => room.setGame?.(g.id)}>
                {g.name}
              </button>
            ))}
            <button className="link" onClick={() => setShowRules(true)}>
              Rules
            </button>
          </div>
        ) : (
          <p>
            <b>{meta.name}</b> — {meta.blurb}{' '}
            <button className="link" onClick={() => setShowRules(true)}>
              Rules
            </button>
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Seats {meta.teams && <span className="hint">(across = partners: seats 1 & 3 are Team A, 2 & 4 are Team B)</span>}</h2>
        <div className="seats">
          {lobby.seats.map((s, i) => (
            <div key={i} className={'seat-row' + (i === mySeat ? ' me' : '')}>
              <span className="seat-no">{i + 1}</span>
              {meta.teams && <span className={'team-tag t' + (i % 2)}>{i % 2 === 0 ? 'A' : 'B'}</span>}
              <span className="seat-name">
                {s.kind === 'open' ? <i>Open seat</i> : s.name}
                {i === mySeat && ' (you)'}
                {s.kind === 'human' && s.connected === false && ' — disconnected'}
              </span>
              <span className="seat-actions">
                {s.kind !== 'human' && lobby.online && mySeat >= 0 && (
                  <button className="small" onClick={() => room.sit(i)}>
                    Sit here
                  </button>
                )}
                {isHost && lobby.online && i !== mySeat && (
                  <>
                    {s.kind !== 'bot' && (
                      <button className="small" onClick={() => room.setSeatKind?.(i, 'bot')}>
                        {s.kind === 'human' ? 'Kick → bot' : 'Bot'}
                      </button>
                    )}
                    {s.kind !== 'open' && (
                      <button className="small" onClick={() => room.setSeatKind?.(i, 'open')}>
                        {s.kind === 'human' ? 'Kick' : 'Open'}
                      </button>
                    )}
                  </>
                )}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="panel">
        <h2>Options</h2>
        <div className="options">
          <label className="opt" title="If a player doesn't act in time, a bot moves for them">
            <span>Turn timer</span>
            <select value={lobby.turnSeconds} disabled={!isHost} onChange={e => room.setTurnSeconds?.(Number(e.target.value))}>
              {[0, 15, 20, 30, 45, 60, 90].map(s => (
                <option key={s} value={s}>
                  {s ? `${s} seconds` : 'Off'}
                </option>
              ))}
            </select>
            <small>When time runs out, a bot makes the move for that player.</small>
          </label>
          {engine.optionFields.map(f => (
            <OptionInput key={f.key} field={f} value={lobby.options[f.key]} disabled={!isHost} onChange={v => room.setOptions?.({ [f.key]: v })} />
          ))}
        </div>
      </section>

      {isHost ? (
        <button className="primary big start" disabled={lobby.online && !lobby.code} onClick={() => room.start?.()}>
          Start game
        </button>
      ) : (
        <p className="hint center">Waiting for the host to start…</p>
      )}
      {showRules && <Rules game={lobby.gameId} onClose={() => setShowRules(false)} />}
    </div>
  );
}

function OptionInput({ field, value, disabled, onChange }: { field: OptionField; value: any; disabled: boolean; onChange: (v: any) => void }) {
  if (field.type === 'bool')
    return (
      <label className="opt bool" title={field.help}>
        <input type="checkbox" checked={!!value} disabled={disabled} onChange={e => onChange(e.target.checked)} />
        <span>{field.label}</span>
        {field.help && <small>{field.help}</small>}
      </label>
    );
  if (field.type === 'select')
    return (
      <label className="opt" title={field.help}>
        <span>{field.label}</span>
        <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
          {field.choices!.map(c => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <label className="opt" title={field.help}>
      <span>{field.label}</span>
      <input
        type="number"
        value={value}
        min={field.min}
        max={field.max}
        step={field.step ?? 1}
        disabled={disabled}
        onChange={e => {
          const n = Number(e.target.value);
          if (!Number.isNaN(n)) onChange(Math.max(field.min ?? -Infinity, Math.min(field.max ?? Infinity, n)));
        }}
      />
      {field.help && <small>{field.help}</small>}
    </label>
  );
}
