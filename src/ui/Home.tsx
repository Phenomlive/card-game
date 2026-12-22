import { useEffect, useState } from 'react';
import { GameId } from '../core/types';
import { GAME_LIST, GameMeta } from '../games';
import { useApp } from '../store';
import { CODE_RE } from '../net/protocol';
import { CardView } from './CardView';
import { Rules } from './Rules';
import { useTwoTap } from './prefs';
import { storage } from './storage';

const HERO = ['S14', 'H13', 'C12', 'D11'];

export function Home() {
  const { startLocal, resumeLocal, discardSaved, saved, createOnline, join, notice, clearNotice, serverMode } = useApp();
  const [name, setName] = useState(() => storage.local.get('cardtable-name') || '');
  const [game, setGame] = useState<GameId>(() => {
    const g = storage.local.get('cardtable-game') as GameId;
    return GAME_LIST.some(x => x.id === g) ? g : 'callbridge';
  });
  const [badChar, setBadChar] = useState(false);
  const [code, setCode] = useState(() => new URL(location.href).searchParams.get('room') || '');
  const [rulesFor, setRulesFor] = useState<GameId | null>(null);
  const [twoTap, setTwoTap] = useTwoTap();

  useEffect(() => storage.local.set('cardtable-name', name), [name]);
  useEffect(() => storage.local.set('cardtable-game', game), [game]);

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

      {saved && (
        <section className="panel resume-panel">
          <div>
            <h2>Resume your game of {saved.gameName}</h2>
            <p className="hint">Against bots, saved {timeAgo(saved.savedAt)}. It carries on right where you left it.</p>
          </div>
          <div className="row">
            <button className="primary big" onClick={() => resumeLocal(playerName)}>
              Resume
            </button>
            <button
              onClick={() => {
                if (confirm('Throw away the saved game?')) discardSaved();
              }}
            >
              Discard
            </button>
          </div>
        </section>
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
            <p className="hint" id="code-hint">
              {badChar ? 'Room codes never use 0, O, 1 or I — check the code you were sent.' : 'Enter the 5-letter code they sent you.'}
            </p>
          </div>
          <form
            className="join-form"
            onSubmit={e => {
              e.preventDefault();
              if (CODE_RE.test(code)) join(code, playerName);
            }}
          >
            <input
              className="code"
              value={code}
              maxLength={5}
              placeholder="CODE"
              aria-label="Room code"
              aria-describedby="code-hint"
              onChange={e => {
                const typed = e.target.value.toUpperCase().replace(/\s/g, '');
                // Codes never use 0, O, 1 or I (easy to mix up), nor other symbols.
                const kept = typed.replace(/[^ABCDEFGHJKLMNPQRSTUVWXYZ2-9]/g, '');
                setBadChar(kept.length < typed.length);
                setCode(kept);
              }}
            />
            <button className="primary" disabled={!CODE_RE.test(code)}>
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

/** e.g. "just now", "5 minutes ago", "yesterday". */
function timeAgo(t: number): string {
  const min = Math.round((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return ` minute${min === 1 ? '' : 's'} ago`;
  const h = Math.round(min / 60);
  if (h < 24) return ` hour${h === 1 ? '' : 's'} ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : ` days ago`;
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
