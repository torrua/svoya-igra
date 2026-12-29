import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Hand, Trophy, X } from 'lucide-react';
import type { ActionResult, JoinResult, RoomStatePayload } from '../../../shared/types';
import { navigate } from '../App';
import { api } from '../api';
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
  const [joinPassword, setJoinPassword] = useState('');
  const [needsPassword, setNeedsPassword] = useState(false);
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
    (opts: {
      role: 'host' | 'player' | 'spectator';
      name: string;
      token?: string;
      password?: string;
    }) => {
      const socket = getSocket();
      socket.emit('room:join', { code, ...opts }, (res: JoinResult) => {
        if (!res?.ok) {
          const msg = res?.error || 'Не удалось войти в комнату';
          if (msg.toLowerCase().includes('пароль')) {
            setNeedsPassword(true);
          }
          setError(msg);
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

    const onClosed = () => {
      setState(null);
      setJoined(false);
      setError('Комната закрыта администратором');
    };

    socket.on('room:state', onState);
    socket.on('room:closed', onClosed);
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
      socket.off('room:closed', onClosed);
      socket.off('connect', onConnect);
    };
  }, [code, performJoin]);

  // Check if room requires a password before joining
  useEffect(() => {
    if (joined) return;
    api
      .roomInfo(code)
      .then((info) => setNeedsPassword(info.hasPassword))
      .catch(() => {});
  }, [code, joined]);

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
    if (needsPassword && !joinPassword.trim()) {
      setError('Введите пароль комнаты');
      return;
    }
    performJoin({
      role,
      name: joinName.trim() || 'Зритель',
      password: joinPassword.trim() || undefined,
    });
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
      <div className="max-w-md mx-auto px-4 py-12 flex flex-col gap-4">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="si-btn-nav rounded-md px-3.5 py-1.5 text-sm inline-flex items-center gap-1.5 cursor-pointer self-start"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          На главную
        </button>

        <div className="si-panel rounded-lg p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-lg font-semibold text-slate-100">Вход в комнату</h1>
            <span className="si-code-badge rounded-md px-2 py-0.5 text-xs">{code}</span>
          </div>
          {error && (
            <div className="rounded-md bg-rose-950/60 border border-rose-800 text-rose-200 px-3 py-2 text-sm">
              {error}
            </div>
          )}
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1.5">Ваше имя</label>
            <input
              type="text"
              maxLength={32}
              value={joinName}
              onChange={(e) => setJoinName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleManualJoin('player')}
              placeholder="Например, Мария"
              className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
            />
          </div>
          {needsPassword && (
            <div>
              <label className="block text-sm font-medium text-slate-200 mb-1.5">
                Пароль комнаты
              </label>
              <input
                type="password"
                maxLength={64}
                value={joinPassword}
                onChange={(e) => setJoinPassword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleManualJoin('player')}
                placeholder="Введите пароль"
                className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
              />
            </div>
          )}
          <button
            type="button"
            disabled={!joinName.trim() || (needsPassword && !joinPassword.trim())}
            onClick={() => handleManualJoin('player')}
            className="si-btn-gold rounded-md py-2.5 text-sm cursor-pointer"
          >
            Войти как игрок
          </button>
          <button
            type="button"
            onClick={() => handleManualJoin('spectator')}
            className="si-btn-nav rounded-md py-2 text-sm cursor-pointer"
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
    <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 flex flex-col gap-3.5 min-h-screen">
      {/* Top Bar */}
      <header className="si-panel rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="text-slate-300 hover:text-white p-1 rounded-md hover:bg-[#1a3f96] cursor-pointer shrink-0 transition-colors"
            title="На главную"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="font-semibold text-slate-100 truncate text-sm sm:text-base">
              {state.seriesTitle ? `${state.seriesTitle} — ` : ''}
              {state.packTitle}
            </div>
            <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2">
              <span>{state.roundName}</span>
              {isSeries && (
                <span>
                  · игра {state.seriesIndex + 1}/{state.seriesTotal}
                </span>
              )}
            </div>
          </div>
        </div>

        {(error || state.lastEvent) && (
          <div
            className={`text-base sm:text-xl font-semibold text-right max-w-full truncate ml-auto ${
              error
                ? 'text-rose-300'
                : state.lastEvent?.tone === 'good'
                  ? 'text-emerald-300'
                  : state.lastEvent?.tone === 'bad'
                    ? 'text-rose-300'
                    : state.lastEvent?.tone === 'warn'
                      ? 'text-amber-300'
                      : 'text-slate-100'
            }`}
          >
            {!error &&
            state.activeQuestion &&
            state.lastEvent?.text === `${state.activeQuestion.themeName} — ${state.activeQuestion.price}` ? (
              <span className="inline-flex items-baseline gap-2.5">
                <span className="text-slate-100">{state.activeQuestion.themeName}</span>
                <span className="si-gold font-bold tabular-nums">{state.activeQuestion.price}</span>
              </span>
            ) : (
              error || state.lastEvent?.text
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex flex-col gap-4">
        {state.phase === 'LOBBY' && (
          <div className="si-panel rounded-lg p-8 text-center flex flex-col items-center gap-3">
            <h2 className="text-xl font-semibold text-slate-100">Ожидание начала игры</h2>
            <p className="text-sm text-slate-300 max-w-md">
              Пригласите друзей по коду{' '}
              <span className="si-code-badge rounded px-1.5 py-0.5 text-xs">{state.code}</span>{' '}
              или отправьте ссылку на эту страницу.
            </p>
            {!isHost && (
              <p className="text-xs text-slate-300 mt-1">
                Ведущий запустит игру, когда все подключатся.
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
          <div className="si-panel rounded-lg p-6 flex flex-col gap-4">
            <h2 className="text-xl font-semibold text-slate-100 text-center">Финал — выбор темы</h2>
            <p className="text-center text-sm text-slate-300">
              {isHost
                ? 'Убирайте темы, пока не останется одна финальная.'
                : 'Ведущий убирает лишние темы...'}
            </p>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {state.finalTopics.map((t) => (
                <button
                  key={t.index}
                  type="button"
                  disabled={!isHost}
                  onClick={() => emit('final:toggleTopic', { topicIndex: t.index })}
                  className={`rounded-md px-4 py-4 font-semibold text-sm border text-center transition-colors ${
                    t.removed
                      ? 'bg-[#0b1f54] border-[#18306d] text-slate-500 line-through'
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
          <div className="si-panel rounded-lg p-6 text-center flex flex-col items-center gap-4">
            <h2 className="text-xl font-semibold text-slate-100">Финальные ставки</h2>
            <p className="text-slate-300 text-sm">
              Тема: <strong className="text-slate-100">{state.activeQuestion?.themeName}</strong>
            </p>
            {isPlayer && selfPlayer && (
              <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, selfPlayer.score)}
                  value={finalBetInput}
                  onChange={(e) => setFinalBetInput(e.target.value)}
                  className="w-36 rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 font-mono tabular-nums text-center focus:outline-none focus:border-[#facc15]"
                />
                <button
                  type="button"
                  onClick={() => emit('final:bet', { bet: Number(finalBetInput) })}
                  className="si-btn-gold rounded-md px-5 py-2 text-sm cursor-pointer"
                >
                  {selfPlayer.finalBetPlaced ? 'Обновить ставку' : 'Сделать ставку'}
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'FINAL_QUESTION' && state.activeQuestion && (
          <div className="flex flex-col gap-3.5">
            <QuestionView
              question={state.activeQuestion}
              phase={state.phase}
              showAnswer={isHost}
              timerRemainingSec={timerRemainingSec}
              timerLabel={state.timerLabel}
            />
            {isPlayer && selfPlayer && (
              <div className="si-panel rounded-lg p-4 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={200}
                  value={finalAnswerInput}
                  onChange={(e) => setFinalAnswerInput(e.target.value)}
                  placeholder="Введите ваш финальный ответ..."
                  className="flex-1 min-w-[200px] rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
                />
                <button
                  type="button"
                  onClick={() => emit('final:answer', { answer: finalAnswerInput })}
                  className="si-btn-gold rounded-md px-5 py-2 text-sm cursor-pointer"
                >
                  {selfPlayer.finalAnswerSubmitted ? 'Обновить ответ' : 'Отправить ответ'}
                </button>
              </div>
            )}
          </div>
        )}

        {state.phase === 'FINAL_ANSWERS' && (
          <div className="si-panel rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#2a52ad] text-center">
              <h2 className="text-lg font-semibold text-slate-100">Ответы финала</h2>
              {state.activeQuestion?.rightAnswers?.length ? (
                <div className="text-emerald-300 font-medium text-sm mt-1">
                  Правильный ответ: {state.activeQuestion.rightAnswers.join(' / ')}
                </div>
              ) : null}
            </div>
            <div className="divide-y divide-[#23479a]">
              {state.players.map((p) => (
                <div
                  key={p.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-medium text-sm text-slate-100">
                      {p.name}{' '}
                      <span className="si-gold font-mono tabular-nums text-xs ml-1">
                        ставка {p.finalBet ?? 0}
                      </span>
                    </div>
                    <div className="text-slate-300 text-sm mt-0.5">
                      {p.finalAnswer || '—'}
                    </div>
                  </div>
                  {isHost && (
                    <div className="flex gap-2 items-center">
                      {p.finalJudged ? (
                        <span className="text-xs font-medium text-emerald-300 px-2.5 py-1 rounded-md bg-emerald-950/45 border border-emerald-800/70">
                          Оценено
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => emit('final:judge', { playerId: p.id, correct: true })}
                            className="rounded-md px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Верно
                          </button>
                          <button
                            type="button"
                            onClick={() => emit('final:judge', { playerId: p.id, correct: false })}
                            className="rounded-md px-3 py-1.5 bg-rose-600 hover:bg-rose-500 text-white font-medium text-xs inline-flex items-center gap-1 cursor-pointer transition-colors"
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
          <div className="si-panel rounded-lg overflow-hidden">
            <div className="px-6 py-5 border-b border-[#2a52ad] flex items-center justify-center gap-2.5">
              <Trophy className="w-5 h-5 si-gold" />
              <h2 className="text-xl font-semibold text-slate-100">Итоги игры</h2>
            </div>
            <div className="divide-y divide-[#23479a] max-w-lg mx-auto">
              {sortedByScore.map((p, idx) => (
                <div
                  key={p.id}
                  className="px-6 py-3.5 flex items-center justify-between"
                >
                  <span className="font-medium text-sm text-slate-100">
                    <span className="font-mono text-slate-300 mr-2">{idx + 1}.</span>
                    {p.name}
                  </span>
                  <div className="flex items-baseline gap-3 font-mono tabular-nums">
                    <span className="si-gold text-base font-bold">{p.score}</span>
                    {isSeries && (
                      <span className="text-slate-300 text-xs">Σ {p.seriesScore}</span>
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
              className={`w-full rounded-lg py-8 sm:py-10 text-2xl sm:text-3xl font-bold inline-flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                state.phase === 'BUZZ_OPEN'
                  ? 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-400'
                  : 'bg-[#13317a] text-slate-300 border border-[#2a52ad]'
              }`}
            >
              <Hand className="w-7 h-7 sm:w-8 sm:h-8" />
              {lockedOut
                ? 'Фальстарт — подождите'
                : selfPlayer?.triedQuestion
                  ? 'Вы уже отвечали'
                  : state.phase === 'BUZZ_OPEN'
                    ? 'Ответить (Пробел)'
                    : 'Кнопка закрыта'}
            </button>
          )}

        {/* Host Controls */}
        {isHost && <HostControls state={state} emit={emit} />}
      </main>

      {/* Bottom Dock: Player Scoreboard + Footer */}
      <div className="mt-auto pt-4 flex flex-col gap-3">
        <PlayerBar
          players={state.players}
          answeringPlayerId={state.answeringPlayerId}
          selectorId={state.selectorId}
          yourPlayerId={state.yourPlayerId}
          isSeries={isSeries}
          isHost={isHost}
          onEditScore={handleEditScore}
        />

        <footer className="flex flex-wrap items-center justify-center gap-3 pb-1">
          <button
            type="button"
            onClick={handleCopyLink}
            className="si-code-badge rounded-md px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#2150c7] transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Скопировано' : `Код комнаты: ${state.code}`}
          </button>
          {isHost && state.phase === 'BOARD' && (
            <button
              type="button"
              onClick={() => emit('round:next')}
              className="si-btn-nav rounded-md px-3 py-1.5 text-xs cursor-pointer"
            >
              {state.roundIndex + 1 < state.roundCount ? 'Следующий раунд' : 'Завершить игру'}
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
