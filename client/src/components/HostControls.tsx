import { useEffect, useState } from 'react';
import type { RoomStatePayload } from '../../../shared/types';
import { Check, Eye, FastForward, Play, RotateCcw, SkipForward, Trophy, X, Zap } from 'lucide-react';

interface HostControlsProps {
  state: RoomStatePayload;
  emit: (event: string, payload?: Record<string, unknown>) => void;
}

export function HostControls({ state, emit }: HostControlsProps) {
  const [targetPlayerId, setTargetPlayerId] = useState(state.players[0]?.id || '');
  const [specialPrice, setSpecialPrice] = useState(String(state.activeQuestion?.price || 500));

  useEffect(() => {
    if (!targetPlayerId && state.players[0]?.id) {
      setTargetPlayerId(state.players[0].id);
    }
  }, [state.players, targetPlayerId]);

  useEffect(() => {
    if (state.activeQuestion?.price) {
      setSpecialPrice(String(state.activeQuestion.price));
    }
  }, [state.activeQuestion?.price]);

  return (
    <div className="si-panel rounded-2xl p-4 flex flex-col gap-3 border-amber-400/50">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider font-bold text-amber-300">
          Панель ведущего
        </span>
        <span className="text-xs text-slate-400 font-mono">{state.phase}</span>
      </div>

      {state.phase === 'LOBBY' && (
        <button
          type="button"
          onClick={() => emit('game:start')}
          className="si-btn-gold rounded-xl px-4 py-2.5 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <Play className="w-4 h-4" />
          Начать игру
        </button>
      )}

      {(state.phase === 'CAT_SELECT' || state.phase === 'AUCTION') && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs text-slate-300 mb-1">Игрок</label>
            <select
              value={targetPlayerId}
              onChange={(e) => setTargetPlayerId(e.target.value)}
              className="w-full rounded-lg bg-slate-950/70 border border-amber-300/30 px-3 py-2 text-sm text-white"
            >
              {state.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.score})
                </option>
              ))}
            </select>
          </div>
          <div className="w-32">
            <label className="block text-xs text-slate-300 mb-1">Стоимость / ставка</label>
            <input
              type="number"
              min={0}
              step={100}
              value={specialPrice}
              onChange={(e) => setSpecialPrice(e.target.value)}
              className="w-full rounded-lg bg-slate-950/70 border border-amber-300/30 px-3 py-2 text-sm text-white font-mono"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              emit('question:assign', {
                targetPlayerId,
                price: Number(specialPrice) || 100,
              })
            }
            className="si-btn-gold rounded-lg px-4 py-2 text-sm cursor-pointer"
          >
            Назначить
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {state.phase === 'QUESTION' && (
          <button
            type="button"
            onClick={() => emit('buzzer:open')}
            className="rounded-xl px-4 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Zap className="w-4 h-4" />
            Открыть кнопку
          </button>
        )}

        {state.phase === 'ANSWERING' && (
          <>
            <button
              type="button"
              onClick={() => emit('answer:judge', { correct: true })}
              className="rounded-xl px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Верно
            </button>
            <button
              type="button"
              onClick={() => emit('answer:judge', { correct: false })}
              className="rounded-xl px-4 py-2 bg-rose-500 hover:bg-rose-400 text-white font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              Неверно
            </button>
          </>
        )}

        {(state.phase === 'QUESTION' || state.phase === 'BUZZ_OPEN' || state.phase === 'ANSWERING') && (
          <button
            type="button"
            onClick={() => emit('answer:reveal')}
            className="rounded-xl px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            Показать ответ
          </button>
        )}

        {state.phase === 'REVEAL' && (
          <button
            type="button"
            onClick={() => emit('board:back')}
            className="si-btn-gold rounded-xl px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            К табло
          </button>
        )}

        {state.phase === 'BOARD' && (
          <button
            type="button"
            onClick={() => emit('round:next')}
            className="rounded-xl px-3.5 py-2 bg-slate-700 hover:bg-slate-600 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            {state.roundIndex + 1 < state.roundCount ? 'Следующий раунд' : 'Завершить игру'}
          </button>
        )}

        {state.phase === 'FINAL_BETS' && (
          <button
            type="button"
            onClick={() => emit('final:showQuestion')}
            className="si-btn-gold rounded-xl px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            Показать финальный вопрос
          </button>
        )}

        {state.phase === 'FINAL_QUESTION' && (
          <button
            type="button"
            onClick={() => emit('final:openAnswers')}
            className="si-btn-gold rounded-xl px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            Открыть ответы игроков
          </button>
        )}

        {state.phase === 'FINAL_ANSWERS' && (
          <button
            type="button"
            onClick={() => emit('game:finish')}
            className="si-btn-gold rounded-xl px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trophy className="w-4 h-4" />
            Подвести итоги игры
          </button>
        )}

        {state.phase === 'GAME_OVER' && state.seriesIndex + 1 < state.seriesTotal && (
          <button
            type="button"
            onClick={() => emit('series:next')}
            className="si-btn-gold rounded-xl px-4 py-2.5 text-sm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FastForward className="w-4 h-4" />
            Следующая игра серии ({state.seriesIndex + 2}/{state.seriesTotal})
          </button>
        )}
      </div>
    </div>
  );
}
