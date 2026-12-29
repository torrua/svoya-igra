import { io, type Socket } from 'socket.io-client';

let sharedSocket: Socket | null = null;

export function getSocket(): Socket {
  if (!sharedSocket) {
    sharedSocket = io({
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 3000,
    });
  }
  return sharedSocket;
}

const SESSION_PREFIX = 'svoya_room_session_';

export interface StoredRoomSession {
  role: 'host' | 'player' | 'spectator';
  name: string;
  token?: string;
  playerId?: string;
}

export function saveRoomSession(code: string, session: StoredRoomSession): void {
  try {
    localStorage.setItem(SESSION_PREFIX + code.toUpperCase(), JSON.stringify(session));
  } catch {
    // ignore storage quota errors
  }
}

export function loadRoomSession(code: string): StoredRoomSession | null {
  try {
    const raw = localStorage.getItem(SESSION_PREFIX + code.toUpperCase());
    if (!raw) return null;
    return JSON.parse(raw) as StoredRoomSession;
  } catch {
    return null;
  }
}
