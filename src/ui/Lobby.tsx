import { useEffect, useRef, useState } from 'react';
import { OptionField } from '../core/types';
import { ENGINES, GAME_LIST } from '../games';
import { useApp } from '../store';
import { GameTile } from './Home';
import { Rules } from './Rules';
import { SuitText } from './SuitText';

const TIMER_CHOICES = [0, 15, 20, 30, 45, 60, 90];

export function Lobby() {
  const { room, lobby, mySeat, leave } = useApp();
  const [copied, setCopied] = useState(false);
  const [showRules, setShowRules] = useState(false);
  // On a phone the game picker scrolls sideways: keep the chosen game in view.
  const gridRef = useRef<HTMLDivElement>(null);
  const gameId = lobby?.gameId;
  useEffect(() => {
    const grid = gridRef.current;
    const tile = grid?.querySelector<HTMLElement>('.game-tile.active');
    if (grid && tile) grid.scrollLeft = tile.offsetLeft - grid.offsetLeft - (grid.clientWidth - tile.offsetWidth) / 2;
  }, [gameId]);
  if (!room) return null;
  if (!lobby)
    return (
      <div className="landing">
        <section className="panel center">
          <h2>Connecting…</h2>
          <button onClick={leave}>Cancel</button>
        </section>
      </div>
    );
  const isHost = lobby.owner === mySeat;
  const engine = ENGINES[lobby.gameId];
  const meta = GAME_LIST.find(g => g.id === lobby.gameId)!;
  const link = lobby.code ? `${location.origin}${location.pathname}?room=${lobby.code}` : '';
  const opts = lobby.options;

  const copy = () => {
    navigator.clipboard?.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  // Options grouped into sections, hiding those that don't apply (e.g. "number of hands" when playing to a score).
  const visible = engine.optionFields.filter(f => !f.showIf || opts[f.showIf.key] === f.showIf.is);
  const groups: { name: string; fields: OptionField[] }[] = [];
  for (const f of visible) {
    if (f.group === 'Table') continue; // shown in the Table section with the timer
    const name = f.group ?? 'Rules';
    let g = groups.find(x => x.name === name);
    if (!g) groups.push((g = { name, fields: [] }));
    g.fields.push(f);
  }
  const changed = engine.optionFields.some(f => opts[f.key] !== engine.defaultOptions[f.key]);
  const set = (key: string, v: any) => room.setOptions?.({ [key]: v });

  return (
    <div className="landing lobby">
      <div className="lobby-head">
        <div>
          <div className="eyebrow">{room.role === 'local' ? 'Play vs bots' : 'Online room'}</div>
          <h1>{meta.name}</h1>
        </div>
        <button onClick={leave}>Leave</button>
      </div>

      {lobby.online && (
        <section className="panel invite-panel">
          {lobby.code ? (
            <>
              <div className="code-big">
                <span className="hint">Room code</span>
                <span className="room-code">{lobby.code}</span>
              </div>
              <div className="invite-link">
                <input readOnly value={link} onFocus={e => e.target.select()} aria-label="Invite link" />
                <button className="primary" onClick={copy}>
                  {copied ? 'Copied!' : 'Copy invite link'}
                </button>
              </div>
              <p className="hint">Send the link to friends. Empty seats are filled with bots when the game starts.</p>
            </>
          ) : (
            <h2>Creating room…</h2>
          )}
        </section>
      )}

      <section className="panel">
        <div className="section-head">
          <h2>Game</h2>
          <button className="link" onClick={() => setShowRules(true)}>
            How to play {meta.name}
          </button>
        </div>
        {isHost ? (
          <div className="game-grid compact" ref={gridRef}>
            {GAME_LIST.map(g => (
              <GameTile key={g.id} g={g} compact active={g.id === lobby.gameId} onPick={() => room.setGame?.(g.id)} />
            ))}
          </div>
        ) : (
          <p className="game-blurb">{meta.blurb}</p>
        )}
      </section>

      <section className="panel">
        <div className="section-head">
          <h2>Seats</h2>
          {meta.teams && <span className="hint">Partners sit across: seats 1 & 3 are Team A, 2 & 4 are Team B</span>}
        </div>
        <div className="seats">
          {lobby.seats.map((s, i) => (
            <div key={i} className={'seat-row' + (i === mySeat ? ' me' : '')}>
              <span className="seat-no">{i + 1}</span>
              {meta.teams && <span className={'team-tag t' + (i % 2)}>{i % 2 === 0 ? 'A' : 'B'}</span>}
              <span className="seat-name">
                {s.kind === 'open' ? <i>Open seat</i> : s.name}
                {i === mySeat && ' (you)'}
                {i === lobby.owner && lobby.online && <span className="host-tag">host</span>}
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
        <div className="section-head">
          <h2>Rules</h2>
          {isHost && changed && (
            <button className="link" onClick={() => room.setOptions?.({ ...engine.defaultOptions })}>
              Reset to standard rules
            </button>
          )}
          {!isHost && <span className="hint">Set by the host</span>}
        </div>

        <div className="opt-groups">
          <div className="opt-group">
            <h3>Table</h3>
            <div className="opt-row">
              <div className="opt-text">
                <span className="opt-label">Turn timer</span>
                <small>If a player doesn’t act in time, a bot makes the move for them.</small>
              </div>
            </div>
            <div className="segmented" role="radiogroup" aria-label="Turn timer">
              {TIMER_CHOICES.map(sec => (
                <button
                  key={sec}
                  role="radio"
                  aria-checked={lobby.turnSeconds === sec}
                  className={lobby.turnSeconds === sec ? 'on' : ''}
                  disabled={!isHost}
                  onClick={() => room.setTurnSeconds?.(sec)}
                >
                  {sec ? `${sec}s` : 'Off'}
                </button>
              ))}
            </div>
            {visible
              .filter(f => f.group === 'Table' && f.type === 'select')
              .map(f => (
                <div key={f.key} className="opt-sub">
                  <div className="opt-row">
                    <div className="opt-text">
                      <span className="opt-label">
                        {f.label}
                        {opts[f.key] !== engine.defaultOptions[f.key] && <span className="changed" title="Changed from the standard rules" />}
                      </span>
                      {f.help && <small>{f.help}</small>}
                    </div>
                  </div>
                  <div className="segmented" role="radiogroup" aria-label={f.label}>
                    {f.choices!.map(c => (
                      <button
                        key={c.value}
                        role="radio"
                        aria-checked={opts[f.key] === c.value}
                        className={opts[f.key] === c.value ? 'on' : ''}
                        disabled={!isHost}
                        onClick={() => set(f.key, c.value)}
                      >
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>

          {groups.map(g => (
            <div key={g.name} className="opt-group">
              <h3>{g.name}</h3>
              {g.fields.map(f => (
                <OptionRow key={f.key} field={f} value={opts[f.key]} isDefault={opts[f.key] === engine.defaultOptions[f.key]} disabled={!isHost} onChange={v => set(f.key, v)} />
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="start-bar">
        {isHost ? (
          <button className="primary big start" disabled={lobby.online && !lobby.code} onClick={() => room.start?.()}>
            Deal the cards
          </button>
        ) : (
          <p className="hint center">Waiting for {lobby.owner >= 0 ? lobby.seats[lobby.owner].name : 'the host'} to start…</p>
        )}
      </div>
      {showRules && <Rules game={lobby.gameId} onClose={() => setShowRules(false)} />}
    </div>
  );
}

function OptionRow({ field, value, isDefault, disabled, onChange }: { field: OptionField; value: any; isDefault: boolean; disabled: boolean; onChange: (v: any) => void }) {
  const text = (
    <div className="opt-text">
      <span className="opt-label">
        <span>
          <SuitText text={field.label} />
        </span>
        {!isDefault && <span className="changed" title="Changed from the standard rules" />}
      </span>
      {field.help && (
        <small>
          <SuitText text={field.help} />
        </small>
      )}
    </div>
  );
  if (field.type === 'bool')
    return (
      <label className={'opt-row clickable' + (disabled ? ' disabled' : '')}>
        {text}
        <input type="checkbox" className="switch" role="switch" checked={!!value} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      </label>
    );
  if (field.type === 'select')
    return (
      <div className="opt-row">
        {text}
        <select value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
          {field.choices!.map(c => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
    );
  return (
    <div className="opt-row">
      {text}
      <NumberStepper field={field} value={value} disabled={disabled} onChange={onChange} />
    </div>
  );
}

/**
 * − [ value ] +. Typing is kept as typed and only applied when you leave the box or press Enter,
 * rounded to the option's step and range (so "50" can be typed without passing through "5").
 */
function NumberStepper({ field, value, disabled, onChange }: { field: OptionField; value: number; disabled: boolean; onChange: (v: number) => void }) {
  const step = field.step ?? 1;
  const min = field.min ?? -Infinity;
  const max = field.max ?? Infinity;
  const fit = (n: number) => {
    const base = Number.isFinite(min) ? min : 0;
    return Math.max(min, Math.min(max, base + Math.round((n - base) / step) * step));
  };
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);
  const commit = () => {
    setEditing(false);
    const n = Number(text);
    if (text.trim() === '' || !Number.isFinite(n)) return setText(String(value));
    const v = fit(n);
    setText(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <div className="stepper">
      <button aria-label={`Less ${field.label}`} disabled={disabled || value <= min} onClick={() => onChange(fit(value - step))}>
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        disabled={disabled}
        aria-label={field.label}
        onFocus={() => setEditing(true)}
        onChange={e => {
          setEditing(true);
          setText(e.target.value.replace(/[^0-9]/g, ''));
        }}
        onBlur={commit}
        onKeyDown={e => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setEditing(false);
            setText(String(value));
          }
        }}
      />
      <button aria-label={`More ${field.label}`} disabled={disabled || value >= max} onClick={() => onChange(fit(value + step))}>
        +
      </button>
    </div>
  );
}
