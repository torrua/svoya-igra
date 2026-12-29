import type { Server, Socket } from 'socket.io';
import type { ActionResult, JoinResult } from '../../shared/types.js';
import type { GameEngine } from './gameEngine.js';

interface SocketSession {
  roomCode: string;
  role: 'host' | 'player' | 'spectator';
  playerId: string | null;
  token: string | null;
}

export function registerSocketHandlers(io: Server, engine: GameEngine): void {
  const sessions = new Map<string, SocketSession>();

  const broadcastRoom = (code: string) => {
    const room = engine.getRoom(code);
    if (!room) return;
    const sockets = io.sockets.adapter.rooms.get(code.toUpperCase());
    if (!sockets) return;

    for (const sid of sockets) {
      const s = io.sockets.sockets.get(sid);
      const sess = sessions.get(sid);
      if (!s || !sess) continue;
      s.emit('room:state', engine.buildStateFor(room, sess.role, sess.playerId));
    }
  };

  io.on('connection', (socket: Socket) => {
    socket.on(
      'room:join',
      (
        payload: {
          code?: string;
          name?: string;
          role?: 'host' | 'player' | 'spectator';
          token?: string;
        },
        cb?: (res: JoinResult) => void
      ) => {
        const code = String(payload?.code || '').trim().toUpperCase();
        const role =
          payload?.role === 'host' || payload?.role === 'spectator' ? payload.role : 'player';
        const name = String(payload?.name || '').trim();
        const token = payload?.token ? String(payload.token) : undefined;

        const res = engine.joinRoom({
          code,
          name,
          role,
          token,
          socketId: socket.id,
        });

        if (!res.ok) {
          cb?.(res);
          return;
        }

        // Leave previous room if any
        const prev = sessions.get(socket.id);
        if (prev && prev.roomCode !== code) {
          socket.leave(prev.roomCode);
          engine.disconnectSocket(prev.roomCode, socket.id);
          broadcastRoom(prev.roomCode);
        }

        sessions.set(socket.id, {
          roomCode: code,
          role: res.role ?? 'player',
          playerId: res.playerId ?? null,
          token: res.token ?? null,
        });

        socket.join(code);
        cb?.(res);
        broadcastRoom(code);
      }
    );

    const runAction = (
      fn: (sess: SocketSession) => ActionResult,
      cb?: (res: ActionResult) => void
    ) => {
      const sess = sessions.get(socket.id);
      if (!sess) {
        cb?.({ ok: false, error: 'Вы не в комнате' });
        return;
      }
      const res = fn(sess);
      cb?.(res);
      if (res.ok || sess.roomCode) {
        broadcastRoom(sess.roomCode);
      }
    };

    socket.on('game:start', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.startGame(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on(
      'question:select',
      (
        payload: { themeIndex?: number; questionIndex?: number },
        cb?: (r: ActionResult) => void
      ) => {
        runAction(
          (s) =>
            engine.selectQuestion(
              s.roomCode,
              {
                isHost: s.role === 'host',
                hostToken: s.token ?? undefined,
                playerId: s.playerId ?? undefined,
              },
              Number(payload?.themeIndex),
              Number(payload?.questionIndex)
            ),
          cb
        );
      }
    );

    socket.on(
      'question:assign',
      (
        payload: { targetPlayerId?: string; price?: number },
        cb?: (r: ActionResult) => void
      ) => {
        runAction(
          (s) =>
            engine.assignSpecialQuestion(
              s.roomCode,
              s.token ?? undefined,
              String(payload?.targetPlayerId || ''),
              Number(payload?.price)
            ),
          cb
        );
      }
    );

    socket.on('buzzer:open', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.openBuzzer(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on('buzzer:press', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => {
        if (s.role !== 'player' || !s.playerId) {
          return { ok: false, error: 'Кнопка доступна только игрокам' };
        }
        return engine.buzz(s.roomCode, s.playerId);
      }, cb);
    });

    socket.on(
      'answer:judge',
      (payload: { correct?: boolean }, cb?: (r: ActionResult) => void) => {
        runAction(
          (s) => engine.judgeAnswer(s.roomCode, s.token ?? undefined, Boolean(payload?.correct)),
          cb
        );
      }
    );

    socket.on('answer:reveal', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.revealAnswer(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on('board:back', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.backToBoard(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on('round:next', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.advanceRound(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on(
      'final:toggleTopic',
      (payload: { topicIndex?: number }, cb?: (r: ActionResult) => void) => {
        runAction(
          (s) =>
            engine.toggleFinalTopic(
              s.roomCode,
              s.token ?? undefined,
              Number(payload?.topicIndex)
            ),
          cb
        );
      }
    );

    socket.on(
      'final:bet',
      (payload: { bet?: number }, cb?: (r: ActionResult) => void) => {
        runAction((s) => {
          if (s.role !== 'player' || !s.playerId) {
            return { ok: false, error: 'Ставки делают только игроки' };
          }
          return engine.submitFinalBet(s.roomCode, s.playerId, Number(payload?.bet));
        }, cb);
      }
    );

    socket.on('final:showQuestion', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.showFinalQuestion(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on(
      'final:answer',
      (payload: { answer?: string }, cb?: (r: ActionResult) => void) => {
        runAction((s) => {
          if (s.role !== 'player' || !s.playerId) {
            return { ok: false, error: 'Ответ отправляют только игроки' };
          }
          return engine.submitFinalAnswer(s.roomCode, s.playerId, String(payload?.answer || ''));
        }, cb);
      }
    );

    socket.on('final:openAnswers', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.openFinalAnswers(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on(
      'final:judge',
      (
        payload: { playerId?: string; correct?: boolean },
        cb?: (r: ActionResult) => void
      ) => {
        runAction(
          (s) =>
            engine.judgeFinalPlayer(
              s.roomCode,
              s.token ?? undefined,
              String(payload?.playerId || ''),
              Boolean(payload?.correct)
            ),
          cb
        );
      }
    );

    socket.on('game:finish', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.finishCurrentGame(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on('series:next', (_payload: unknown, cb?: (r: ActionResult) => void) => {
      runAction((s) => engine.nextGameInSeries(s.roomCode, s.token ?? undefined), cb);
    });

    socket.on(
      'score:adjust',
      (
        payload: { playerId?: string; newScore?: number },
        cb?: (r: ActionResult) => void
      ) => {
        runAction(
          (s) =>
            engine.adjustScore(
              s.roomCode,
              s.token ?? undefined,
              String(payload?.playerId || ''),
              Number(payload?.newScore)
            ),
          cb
        );
      }
    );

    socket.on('ping:report', (payload: { pingMs?: number }) => {
      const sess = sessions.get(socket.id);
      if (sess?.playerId && typeof payload?.pingMs === 'number') {
        engine.updatePing(sess.roomCode, sess.playerId, payload.pingMs);
      }
    });

    socket.on('ping:echo', (ts: number, cb?: (t: number) => void) => {
      cb?.(ts);
    });

    socket.on('disconnect', () => {
      const sess = sessions.get(socket.id);
      if (sess) {
        engine.disconnectSocket(sess.roomCode, socket.id);
        broadcastRoom(sess.roomCode);
        sessions.delete(socket.id);
      }
    });
  });
}
