import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Hand, Trophy, X } from 'lucide-react';
import type { ActionResult, JoinResult, RoomStatePayload } from '../../../shared/types';
import { navigate } from '../App';
import { getSocket, loadRoomSession, saveRoomSession } from '../socket';
import { sounds } from '../sound';
import { Board } from '../components/Board';
import { QuestionView } from '../components/QuestionView';
import { PlayerBar } from '../components/PlayerBar';
import { HostControls } from '../components/HostControls';

export function RoomPage({ code }: { code: string }) {
  const [state, setState] = useState<RoomStatePayload | null>(null);
  const [joined, setJoined] = useState(false);
  const [joinName, setJoinName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [finalBetInput, setFinalBetInput] = useState('100');
  const [finalAnswerInput, setFinalAnswerInput] = useState('');
  const lastEventIdRef = useRef<number>(0);
  const prevPhaseRef = useRef<string | null>(null);

  const emit = useCallback((event: string, payload?: Record<string, unknown>) => {
    const socket = getSocket();
    socket.emit(event, payload || {}, (res?: ActionResult) => {
      if (res && !res.ok && res.error) {
        setError(res.error);
        if (event === 'buzzer:press' && res.error.includes('Фальстарт')) {
          sounds.falseStart();
        }
      } else {
        setError(null);
      }
    });
  }, []);

  const performJoin = useCallback(
    (opts: { role: 'host' | 'player' | 'spectator'; name: string; token?: string }) => {
      const socket = getSocket();
      socket.emit('room:join', { code, ...opts }, (res: JoinResult) => {
        if (!res?.ok) {
          setError(res?.error || 'Не удалось войти в комнату');
          return;
        }
        setError(null);
        setJoined(true);
        saveRoomSession(code, {
          role: res.role || opts.role,
          name: opts.name,
          token: res.token ?? opts.token,
          playerId: res.playerId,
        });
      });
    },
    [code]
  );

  // Auto-rejoin on load / reconnect using saved session token
  useEffect(() => {
    const socket = getSocket();
    const onState = (next: RoomStatePayload) => {
      setState(next);
      if (prevPhaseRef.current !== 'BUZZ_OPEN' && next.phase === 'BUZZ_OPEN') {
        sounds.openBuzz();
      }
      prevPhaseRef.current = next.phase;
      if (next.lastEvent && next.lastEvent.id !== lastEventIdRef.current) {
        lastEventIdRef.current = next.lastEvent.id;
        if (next.lastEvent.tone === 'good') sounds.correct();
        if (next.lastEvent.tone === 'bad') sounds.wrong();
      }
    };

    const onConnect = () => {
      const stored = loadRoomSession(code);
      if (stored) {
        performJoin({ role: stored.role, name: stored.name, token: stored.token });
      }
    };

    socket.on('room:state', onState);
    socket.on('connect', onConnect);

    if (socket.connected) {
      onConnect();
    }

    // Ping measurement every 4 seconds
    const pingTimer = setInterval(() => {
      const started = performance.now();
      socket.emit('ping:echo', started, () => {
        const rtt = Math.round(performance.now() - started);
        socket.emit('ping:report', { pingMs: rtt });
      });
    }, 4000);

    return () => {
      clearInterval(pingTimer);
      socket.off('room:state', onState);
      socket.off('connect', onConnect);
    };
  }, [code, performJoin]);

  // Smooth countdown ticker
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  // Spacebar buzzer shortcut for players
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!state || state.yourRole !== 'player') return;
      if (state.phase === 'QUESTION' || state.phase === 'BUZZ_OPEN') {
        e.preventDefault();
        sounds.buzz();
        emit('buzzer:press');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, emit]);

  const handleManualJoin = (role: 'player' | 'spectator') => {
    if (role === 'player' && !joinName.trim()) {
      setError('Введите ваше имя');
      return;
    }
    performJoin({ role, name: joinName.trim() || 'Зритель' });
  };

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleEditScore = (playerId: string, current: number) => {
    const raw = window.prompt('Новый счёт игрока:', String(current));
    if (raw === null) return;
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    emit('score:adjust', { playerId, newScore: val });
  };

  if (!joined || !state) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 flex flex-col gap-5">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-amber-200 font-semibold text-sm cursor-pointer self-start"
        >
          <ArrowLeft className="w-4 h-4" />
          На главную
        </button>

        <div className="si-panel rounded-2xl p-6 flex flex-col gap-4">
          <h1 className="text-2xl font-black si-gold text-center">
            Комната {code}
          </h1>
          {error && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-400/40 text-rose-200 px-3 py-2 text-sm">
              {error}
            </div>
          )}
          <div>
            <label className="block text-xs text-slate-300 mb-1">Ваше имя</label>
            <input
              type="text"
              maxLength={32}
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleManualJoin('player')}
              placeholder="Как вас называть?"
              className="w-full rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white"
            />
          </div>
          <button
            type="button"
            onClick={() => handleManualJoin('player')}
            className="si-btn-gold rounded-xl py-3 cursor-pointer"
          >
            Войти как игрок
          </button>
          <button
            type="button"
            onClick={() => handleManualJoin('spectator')}
            className="rounded-xl py-2.5 bg-slate-900/60 border border-slate-600 text-slate-300 text-sm cursor-pointer"
          >
            Зайти как зритель
          </button>
        </div>
      </div>
    );
  }

  const isHost = state.yourRole === 'host';
  const isPlayer = state.yourRole === 'player';
  const isSeries = state.seriesTotal > 1;
  const selfPlayer = state.players.find((p) => p.id === state.yourPlayerId);
  const lockedOut = Boolean(selfPlayer?.lockoutUntil && selfPlayer.lockoutUntil > nowMs);
  const canSelectBoard = isHost || (isPlayer && state.yourPlayerId === state.selectorId);
  const timerRemainingSec =
    state.timerEndsAt !== null ? Math.max(0, Math.ceil((state.timerEndsAt - nowMs) / 1000)) : null;

  const sortedByScore = [...state.players].sort((a, b) =>
    isSeries ? b.seriesScore - a.seriesScore : b.score - a.score
  );

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 flex flex-col gap-4 min-h-screen">
      {/* Top Bar */}
      <header className="si-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-amber-200 hover:text-amber-100 p-1 cursor-pointer shrink-0"
            title="На главную"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="font-bold text-white truncate text-sm sm:text-base">
              {state.seriesTitle ? `${state.seriesTitle} — ` : ''}
              {state.packTitle}
            </div>
            <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2">
              <span>{state.roundName}</span>
              {isSeries && (
                <span className="text-sky-300">
                  · Игра {state.seriesIndex + 1}/{state.seriesTotal}
                </span>
              )}
              <span>· Ведущий: {state.hostName}</span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyLink}
          className="rounded-xl px-3 py-1.5 bg-slate-950/60 hover:bg-slate-900 border border-amber-300/35 text-xs font-mono text-amber-200 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Ссылка скопирована' : `Код: ${state.code}`}
        </button>
      </header>

      {/* Event / Error banner */}
      {error && (
        <div className="rounded-xl bg-rose-950/70 border border-rose-400/40 text-rose-200 px-4 py-2 text-sm text-center">
          {error}
        </div>
      )}
      {state.lastEvent && !error && (
        <div
          className={`rounded-xl px-4 py-2 text-sm font-semibold text-center border ${
            state.lastEvent.tone === 'good'
              ? 'bg-emerald-950/60 border-emerald-400/35 text-emerald-200'
              : state.lastEvent.tone === 'bad'
                ? 'bg-rose-950/60 border-rose-400/35 text-rose-200'
                : state.lastEvent.tone === 'warn'
                  ? 'bg-amber-950/60 border-amber-400/35 text-amber-200'
                  : 'bg-sky-950/50 border-sky-400/25 text-sky-100'
          }`}
        >
          {state.lastEvent.text}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 flex flex-col gap-4">
        {state.phase === 'LOBBY' && (
          <div className="si-panel rounded-2xl p-8 text-center flex flex-col items-center gap-3">
            <h2 className="text-3xl font-black si-gold">ЛОББИ ИГРЫ</h2>
            <p className="text-slate-300 max-w-md">
              Пригласите друзей по коду <strong className="text-amber-300 font-mono">{state.code}</strong> или отправьте им ссылку на эту страницу.
            </p>
            {!isHost && (
              <p className="text-sm text-sky-200 mt-2">
                Ожидаем, пока ведущий нажмёт «Начать игру»...
              </p>
            )}
          </div>
        )}

        {state.phase === 'BOARD' && (
          <Board
            board={state.board}
            canSelect={canSelectBoard}
            onSelect={(themeIndex, questionIndex) =>
              emit('question:select', { themeIndex, questionIndex })
            }
          />
        )}

        {(state.phase === 'QUESTION' ||
          state.phase === 'BUZZ_OPEN' ||
          state.phase === 'ANSWERING' ||
          state.phase === 'REVEAL' ||
          state.phase === 'CAT_SELECT' ||
          state.phase === 'AUCTION') &&
          state.activeQuestion && (
            <QuestionView
              question={state.activeQuestion}
              phase={state.phase}
              showAnswer={isHost || state.phase === 'REVEAL'}
              timerRemainingSec={timerRemainingSec}
              timerLabel={state.timerLabel}
            />
          )}

        {state.phase === 'FINAL_TOPICS' && (
          <div className="si-panel rounded-2xl p-6 flex flex-col gap-4">
            <h2 className="text-2xl font-black si-gold text-center">ФИНАЛ — ВЫБОР ТЕМЫ</h2>
            <p className="text-center text-sm text-slate-300">
              {isHost
                ? 'Убирайте темы, пока не останется одна финальная.'
                : 'Ведущий убирает лишние темы...'}
            </p>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
              {state.finalTopics.map((t) => (
                <button
                  key={t.index}
                  type="button"
                  disabled={!isHost}
                  onClick={() => emit('final:toggleTopic', { topicIndex: t.index })}
                  className={`rounded-xl px-4 py-4 font-bold border text-center ${
                    t.removed
                      ? 'bg-slate-950/30 border-slate-700 text-slate-500 line-through'
                      : 'si-cell si-gold'
                  } ${isHost ? 'cursor-pointer' : 'cursor-default'}`}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {state.phase === 'FINAL_BETS' && (
          <div className="si-panel rounded-2xl p-6 text-center flex flex-col items-center gap-4">
            <h2 className="text-2xl font-black si-gold">ФИНАЛЬНЫЕ СТАВКИ</h2>
            <p className="text-slate-200 text-lg">
              Тема: <strong>{state.activeQuestion?.themeName}</strong>
            </p>
            {isPlayer && selfPlayer && (
              <div className="flex flex-wrap items-center justify-center gap-2 mt-2">
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, selfPlayer.score)}
                  value={finalBetInput}
                  onChange={(e) => setFinalBetInput(e.target.value)}
                  className="w-36 rounded-xl bg-slate-950/70 border border-amber-300/35 px-3 py-2.5 text-white font-mono text-center"
                />
                <button
                  type="button"
                  onClick={() => emit('final:bet', { bet: Number(finalBetInput) })}
                  className="si-btn-gold rounded-xl px-5 py-2.5 cursor-pointer"
                >
                  {selfPlayer.finalBetPlaced ? 'Обновить ставку' : 'Сделать ставку'}
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'FINAL_QUESTION' && state.activeQuestion && (
          <div className="flex flex-col gap-4">
            <QuestionView
              question={state.activeQuestion}
              phase={state.phase}
              showAnswer={isHost}
              timerRemainingSec={timerRemainingSec}
              timerLabel={state.timerLabel}
            />
            {isPlayer && selfPlayer && (
              <div className="si-panel rounded-2xl p-4 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={200}
                  value={finalAnswerInput}
                  onChange={(e) => setFinalAnswerInput(e.target.value)}
                  placeholder="Введите ваш финальный ответ..."
                  className="flex-1 min-w-[200px] rounded-xl bg-slate-950/70 border border-amber-300/35 px-4 py-2.5 text-white"
                />
                <button
                  type="button"
                  onClick={() => emit('final:answer', { answer: finalAnswerInput })}
                  className="si-btn-gold rounded-xl px-5 py-2.5 cursor-pointer"
                >
                  {selfPlayer.finalAnswerSubmitted ? 'Обновить ответ' : 'Отправить ответ'}
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'FINAL_ANSWERS' && (
          <div className="si-panel rounded-2xl p-6 flex flex-col gap-4">
            <h2 className="text-2xl font-black si-gold text-center">ОТВЕТЫ ФИНАЛА</h2>
            {state.activeQuestion?.rightAnswers?.length ? (
              <div className="text-center text-emerald-200 font-bold text-lg">
                Правильный ответ: {state.activeQuestion.rightAnswers.join(' / ')}
              </div>
            ) : null}
            <div className="flex flex-col gap-2.5">
              {state.players.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xl bg-slate-950/50 border border-amber-300/20 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-bold text-white">
                      {p.name}{' '}
                      <span className="text-amber-300 font-mono text-sm">
                        (ставка: {p.finalBet ?? 0})
                      </span>
                    </div>
                    <div className="text-slate-200 text-sm">
                      Ответ: {p.finalAnswer || '—'}
                    </div>
                  </div>
                  {isHost && (
                    <div className="flex gap-2 items-center">
                      {p.finalJudged ? (
                        <span className="text-xs font-semibold text-emerald-300 px-2.5 py-1 rounded-lg bg-emerald-950/50 border border-emerald-400/30">
                          Оценено
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => emit('final:judge', { playerId: p.id, correct: true })}
                            className="rounded-lg px-3 py-1.5 bg-emerald-500 text-slate-950 font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Верно
                          </button>
                          <button
                            type="button"
                            onClick={() => emit('final:judge', { playerId: p.id, correct: false })}
                            className="rounded-lg px-3 py-1.5 bg-rose-500 text-white font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            Неверно
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {state.phase === 'GAME_OVER' && (
          <div className="si-panel rounded-2xl p-6 sm:p-8 flex flex-col items-center gap-4">
            <Trophy className="w-12 h-12 text-amber-300" />
            <h2 className="text-3xl font-black si-gold">ИТОГИ ИГРЫ</h2>
            <div className="w-full max-w-lg flex flex-col gap-2">
              {sortedByScore.map((p, idx) => (
                <div
                  key={p.id}
                  className="rounded-xl bg-slate-950/50 border border-amber-300/25 px-4 py-3 flex items-center justify-between"
                >
                  <span className="font-bold text-white">
                    {idx + 1}. {p.name}
                  </span>
                  <div className="flex items-baseline gap-3 font-mono">
                    <span className="si-gold text-xl font-extrabold">{p.score}</span>
                    {isSeries && (
                      <span className="text-sky-300 text-sm">Σ {p.seriesScore}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Player Buzzer Button */}
        {isPlayer &&
          (state.phase === 'QUESTION' || state.phase === 'BUZZ_OPEN') &&
          !state.activeQuestion?.targetPlayerId && (
            <button
              type="button"
              disabled={lockedOut || Boolean(selfPlayer?.triedQuestion)}
              onClick={() => {
                sounds.buzz();
                emit('buzzer:press');
              }}
              className={`w-full rounded-2xl py-6 text-2xl sm:text-3xl font-black tracking-wide inline-flex items-center justify-center gap-3 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                state.phase === 'BUZZ_OPEN'
                  ? 'bg-gradient-to-b from-rose-500 to-rose-700 hover:brightness-110 text-white shadow-[0_0_32px_rgba(244,63,94,0.55)] border-2 border-rose-300'
                  : 'bg-slate-800/90 text-slate-300 border-2 border-slate-600'
              }`}
            >
              <Hand className="w-7 h-7" />
              {lockedOut
                ? 'ФАЛЬСТАРТ...'
                : selfPlayer?.triedQuestion
                  ? 'ВЫ УЖЕ ОТВЕЧАЛИ'
                  : state.phase === 'BUZZ_OPEN'
                    ? 'ЖМИТЕ! (ПРОБЕЛ)'
                    : 'КНОПКА (ЖДИТЕ ОТКРЫТИЯ)'}
            </button>
          )}

        {/* Host Controls */}
        {isHost && <HostControls state={state} emit={emit} />}
      </main>

      {/* Player Scoreboard */}
      <PlayerBar
        players={state.players}
        answeringPlayerId={state.answeringPlayerId}
        selectorId={state.selectorId}
        yourPlayerId={state.yourPlayerId}
        isSeries={isSeries}
        isHost={isHost}
        onEditScore={handleEditScore}
      />
    </div>
  );
}
