import { useApp } from '../store';
import { Home } from './Home';
import { Lobby } from './Lobby';
import { Table } from './Table';

export function App() {
  const { room, lobby, view, error, status } = useApp();
  let screen = <Home />;
  if (room && lobby?.started && view) screen = <Table />;
  else if (room) screen = <Lobby />;
  return (
    <>
      {screen}
      {status && <div className="toast info">{status}</div>}
      {error && <div className="toast error">{error}</div>}
    </>
  );
}
