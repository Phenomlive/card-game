import { CODE_RE } from '../src/net/protocol';
import type { Env } from './env';

export { GameRoom } from './room';

/**
 * Only /api/* reaches this code (see run_worker_first in wrangler.jsonc). Everything else is the
 * static site, served by Cloudflare straight from ./dist without running the Worker.
 */
export default {
  async fetch(req, env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/health') {
      return new Response('ok', { headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    }
    const m = url.pathname.match(/^\/api\/room\/([A-Z0-9]+)$/);
    if (m && CODE_RE.test(m[1])) {
      if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
    }
    if (url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
