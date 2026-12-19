/**
 * WebRTC ICE servers. Public STUN works for most home/mobile networks.
 * For players behind strict firewalls, add a free TURN server here
 * (for example from metered.ca "Open Relay" — free signup, no card) like:
 *   { urls: 'turn:YOUR-HOST:80', username: '...', credential: '...' }
 */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
