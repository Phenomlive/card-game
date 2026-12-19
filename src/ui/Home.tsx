import { useEffect, useState } from 'react';
import { GameId } from '../core/types';
import { GAME_LIST } from '../games';
import { useApp } from '../store';
import { Rules } from './Rules';

export function Home() {
  const { startLocal, createOnline, join, notice, clearNotice, serverMode } = useApp();
  const [name, setName] = useState(() => localStorage.getItem('cardtable-name') || '');
  const [game, setGame] = useState<GameId>(() => (localStorage.getItem('cardtable-game') as GameId) || 'callbridge');
  const [code, setCode] = useState(() => new URL(location.href).searchParams.get('room') || '');
  const [rulesFor, setRulesFor] = useState<GameId | null>(null);

  useEffect(() => localStorage.setItem('cardtable-name', name), [name]);
  useEffect(() => localStorage.setItem('cardtable-game', game), [game]);

  const playerName = name.trim() || 'Player';
  const invited = !!new URL(location.href).searchParams.get('room');

  return (
    <div className="home">
      <h1>
        <span className="red">♥</span> Card Table <span>♠</span>
      </h1>
      <p className="sub">Call Bridge · 29 · Hearts — play with bots or friends online. No sign-up.</p>
      {notice && (
        <div className="notice" onClick={clearNotice}>
          {notice} <button className="link">dismiss</button>
        </div>
      )}

      <label className="field">
        Your name
        <input value={name} maxLength={20} placeholder="Player" onChange={e => setName(e.target.value)} />
      </label>

      {invited && (
        <section className="panel join-panel">
          <h2>You were invited to room {code.toUpperCase()}</h2>
          <button className="primary big" onClick={() => join(code, playerName)}>
            Join game
          </button>
        </section>
      )}

      <section className="panel">
        <h2>Choose a game</h2>
        <div className="game-grid">
          {GAME_LIST.map(g => (
            <div key={g.id} className={'game-tile' + (game === g.id ? ' active' : '')} onClick={() => setGame(g.id)}>
              <div className="game-name">{g.name}</div>
              <div className="game-blurb">{g.blurb}</div>
              <button
                className="link"
                onClick={e => {
                  e.stopPropagation();
                  setRulesFor(g.id);
                }}
              >
                Rules
              </button>
            </div>
          ))}
        </div>
        <div className="row">
          <button className="primary big" onClick={() => startLocal(playerName, game)}>
            Play vs bots
          </button>
          <button className="big" onClick={() => createOnline(playerName, game)}>
            Create online room
          </button>
        </div>
      </section>

      {!invited && (
        <section className="panel">
          <h2>Join a friend's room</h2>
          <div className="row">
            <input className="code" value={code} maxLength={5} placeholder="CODE" onChange={e => setCode(e.target.value.toUpperCase())} />
            <button disabled={code.trim().length < 5} onClick={() => join(code, playerName)}>
              Join
            </button>
          </div>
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
