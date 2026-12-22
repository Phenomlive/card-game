import { DurableObject } from 'cloudflare:workers';
import { ENGINES } from '../src/games';
import { CoreHooks, RoomCore, RoomSnapshot, Sink, newLobby } from '../src/net/core';
import { CODE_RE, ClientMsg, HostMsg } from '../src/net/protocol';
import type { Env } from './env';

/** Batch writes: the free plan allows 100k row writes a day, and bots can move every second. */
const SAVE_DELAY = 3000;
/** An empty room is deleted after this long. */
const EXPIRE_MS = 6 * 60 * 60 * 1000;
/** A player who drops out of the lobby (e.g. a page refresh) keeps their seat this long. */
const LOBBY_GRACE = 30_000;
const MAX_MESSAGE = 16_384;
const MAX_SOCKETS = 12;

interface Attachment {
  id: string;
  code: string;
  token: string | null;
}

/**
 * One game room: one Durable Object per room code. It runs the authoritative game, so players only
 * ever receive their own view. Sockets use the hibernation API, so a room waiting on a human costs
 * nothing; the room is saved to storage so it survives being evicted from memory.
 */
export class GameRoom extends DurableObject<Env> {
  private core: RoomCore | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const snap = await ctx.storage.get<RoomSnapshot>('room');
      if (!snap) return;
      try {
        this.core = RoomCore.restore(snap, this.hooks());
        for (const ws of ctx.getWebSockets()) {
          const a = ws.deserializeAttachment() as Attachment | null;
          if (a?.token) this.core.reattach(a.token, this.sink(ws, a.id));
        }
        this.core.resume();
      } catch (e) {
        // A throw here would reset the object, and it would fail again on the same save at every load.
        // The room can't be brought back: delete it (players see "room not found" and can start a new one).
        console.error('Room could not be restored, deleting it:', e);
        this.core = null;
        await ctx.storage.deleteAll();
      }
    });
  }

  private hooks(): CoreHooks {
    return { changed: () => this.scheduleSave(), lobbyGraceMs: LOBBY_GRACE };
  }

  private sink(ws: WebSocket, id: string): Sink {
    return {
      id,
      send: (m: HostMsg) => {
        try {
          ws.send(JSON.stringify(m));
        } catch {}
      },
      close: () => {
        try {
          ws.close(1000, 'bye');
        } catch {}
      },
    };
  }

  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response('Room is busy', { status: 429 });
    const code = new URL(req.url).pathname.split('/').pop() ?? '';
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), code, token: null } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const a = ws.deserializeAttachment() as Attachment;

    if (msg.t === 'hello') {
      const token = typeof msg.token === 'string' ? msg.token.slice(0, 64) : '';
      if (!token) return;
      // One connection, one player: a second hello as someone else would leave a seat that looks connected forever.
      if (a.token && a.token !== token) return;
      if (!this.core) {
        const c = msg.create;
        if (!c || !CODE_RE.test(a.code)) return this.reject(ws, `Room ${a.code} was not found. Check the code — rooms close a few hours after everyone leaves.`, 'missing');
        const gameId = Object.hasOwn(ENGINES, c.gameId) ? c.gameId : 'callbridge';
        this.core = new RoomCore(newLobby(gameId, c.options, Number(c.turnSeconds), true, a.code), token, this.hooks());
        await this.ctx.storage.setAlarm(Date.now() + EXPIRE_MS);
      } else if (msg.create && this.core.seatOf(token) < 0) {
        return this.reject(ws, 'That room code is already in use.', 'taken');
      }
      ws.serializeAttachment({ ...a, token } satisfies Attachment);
      this.core.hello(token, msg.name, this.sink(ws, a.id));
    } else if (a.token && this.core) {
      this.core.message(a.token, msg);
    }
  }

  private reject(ws: WebSocket, msg: string, reason: 'missing' | 'taken') {
    this.sink(ws, '').send({ t: 'kicked', msg, reason });
    ws.close(1000, reason);
  }

  async webSocketClose(ws: WebSocket) {
    await this.dropSocket(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.dropSocket(ws);
  }

  private async dropSocket(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (a?.token && this.core) this.core.drop(a.token, a.id);
    if (this.core && this.core.conns.size === 0) {
      // Everyone has gone: save now (the game is paused) and start the clock to delete the room.
      await this.saveNow();
      await this.ctx.storage.setAlarm(Date.now() + EXPIRE_MS);
    }
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNow();
    }, SAVE_DELAY);
  }

  private async saveNow() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    if (this.core) await this.ctx.storage.put('room', this.core.snapshot());
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) {
      await this.ctx.storage.setAlarm(Date.now() + EXPIRE_MS);
      return;
    }
    this.core?.closeAll('This room has closed.');
    this.core = null;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await this.ctx.storage.deleteAll();
  }
}
