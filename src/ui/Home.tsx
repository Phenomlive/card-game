import { useEffect, useState } from 'react';
import { GameId } from '../core/types';
import { GAME_LIST, GameMeta } from '../games';
import { useApp } from '../store';
import { CardView } from './CardView';
import { Rules } from './Rules';
import { useTwoTap } from './prefs';

const HERO = ['S14', 'H13', 'C12', 'D11'];

export function Home() {
  const { startLocal, createOnline, join, notice, clearNotice, serverMode } = useApp();
  const [name, setName] = useState(() => localStorage.getItem('cardtable-name') || '');
  const [game, setGame] = useState<GameId>(() => (localStorage.getItem('cardtable-game') as GameId) || 'callbridge');
  const [code, setCode] = useState(() => new URL(location.href).searchParams.get('room') || '');
  const [rulesFor, setRulesFor] = useState<GameId | null>(null);
  const [twoTap, setTwoTap] = useTwoTap();

  useEffect(() => localStorage.setItem('cardtable-name', name), [name]);
  useEffect(() => localStorage.setItem('cardtable-game', game), [game]);

  const playerName = name.trim() || 'Player';
  const invited = !!new URL(location.href).searchParams.get('room');
  const chosen = GAME_LIST.find(g => g.id === game)!;

  return (
    <div className="landing">
      <header className="hero">
        <div className="hero-fan" aria-hidden="true">
          {HERO.map((c, i) => (
            <div key={c} className="hero-card" style={{ ['--i' as any]: i - (HERO.length - 1) / 2 }}>
              <CardView card={c} />
            </div>
          ))}
        </div>
        <h1>Card Table</h1>
        <p className="tagline">Call Bridge, 29, Hearts, Bridge, Rummy 500 and Texas Hold'em. Play against bots, or invite friends with a link. No sign-up.</p>
      </header>

      {notice && (
        <div className="notice" onClick={clearNotice}>
          {notice} <button className="link">dismiss</button>
        </div>
      )}

      <section className="panel name-panel">
        <div className="avatar" aria-hidden="true">
          {(name.trim()[0] || '?').toUpperCase()}
        </div>
        <label className="name-field">
          <span>Your name</span>
          <input value={name} maxLength={20} placeholder="Player" onChange={e => setName(e.target.value)} />
        </label>
        <label className="pref-row" title="The first tap lifts a card, the second plays it">
          <input type="checkbox" className="switch" role="switch" checked={twoTap} onChange={e => setTwoTap(e.target.checked)} />
          <span>Tap a card twice to play it</span>
        </label>
      </section>

      {invited && (
        <section className="panel invite">
          <div>
            <h2>You’re invited to room {code.toUpperCase()}</h2>
            <p className="hint">Join as {playerName}. You can change your name above first.</p>
          </div>
          <button className="primary big" onClick={() => join(code, playerName)}>
            Join game
          </button>
        </section>
      )}

      <section className="panel">
        <h2>Choose a game</h2>
        <div className="game-grid" role="radiogroup" aria-label="Game">
          {GAME_LIST.map(g => (
            <GameTile key={g.id} g={g} active={game === g.id} onPick={() => setGame(g.id)} onRules={() => setRulesFor(g.id)} />
          ))}
        </div>

        <div className="play-choices">
          <button className="choice primary" onClick={() => startLocal(playerName, game)}>
            <span className="choice-title">Play vs bots</span>
            <span className="choice-sub">You and bots: pick the rules, then deal</span>
          </button>
          <button className="choice" onClick={() => createOnline(playerName, game)}>
            <span className="choice-title">Create online room</span>
            <span className="choice-sub">Get a link for friends; bots fill empty seats</span>
          </button>
        </div>
        <p className="hint center">Selected: {chosen.name}</p>
      </section>

      {!invited && (
        <section className="panel join-panel">
          <div>
            <h2>Join a friend’s room</h2>
            <p className="hint">Enter the 5-letter code they sent you.</p>
          </div>
          <form
            className="join-form"
            onSubmit={e => {
              e.preventDefault();
              if (code.trim().length === 5) join(code, playerName);
            }}
          >
            <input className="code" value={code} maxLength={5} placeholder="CODE" aria-label="Room code" onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            <button className="primary" disabled={code.trim().length < 5}>
              Join
            </button>
          </form>
        </section>
      )}

      <footer>
        {serverMode === false
          ? "Online play is peer-to-peer: the host's browser runs the game, so keep the host tab open."
          : serverMode
            ? 'Online games run on the server: nobody, not even the host, can see your cards.'
            : ''}
      </footer>
      {rulesFor && <Rules game={rulesFor} onClose={() => setRulesFor(null)} />}
    </div>
  );
}

export function GameTile({ g, active, onPick, onRules, compact }: { g: GameMeta; active: boolean; onPick: () => void; onRules?: () => void; compact?: boolean }) {
  return (
    <div
      className={'game-tile' + (active ? ' active' : '') + (compact ? ' compact' : '')}
      role="radio"
      aria-checked={active}
      tabIndex={0}
      onClick={onPick}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onPick())}
    >
      <div className="tile-art" aria-hidden="true">
        {g.art.map((c, i) => (
          <div key={c} className="tile-card" style={{ ['--i' as any]: i - 1 }}>
            <CardView card={c} />
          </div>
        ))}
      </div>
      <div className="tile-body">
        <div className="game-name">
          {g.name}
          {active && <span className="tick">✓</span>}
        </div>
        {!compact && <div className="game-blurb">{g.blurb}</div>}
        {!compact && (
          <div className="tags">
            {g.tags.map(t => (
              <span key={t} className="tag">
                {t}
              </span>
            ))}
          </div>
        )}
        {onRules && (
          <button
            className="link rules-link"
            onClick={e => {
              e.stopPropagation();
              onRules();
            }}
          >
            How to play
          </button>
        )}
      </div>
    </div>
  );
}
