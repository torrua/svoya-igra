import { useEffect, useState } from 'react';
import type { RoomStatePayload } from '../../../shared/types';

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

  if (state.phase === 'FINAL_TOPICS' || state.phase === 'BOARD') {
    return null;
  }

  return (
    <div className="flex flex-col gap-2.5">
      {state.phase === 'LOBBY' && (
        <button
          type="button"
          onClick={() => emit('game:start')}
          className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer self-center"
        >
          Начать игру
        </button>
      )}

      {(state.phase === 'CAT_SELECT' || state.phase === 'AUCTION') && (
        <div className="flex flex-wrap items-end justify-center gap-2">
          <div className="min-w-[160px]">
            <label className="block text-xs font-medium text-slate-300 mb-1">Игрок</label>
            <select
              value={targetPlayerId}
              onChange={(e) => setTargetPlayerId(e.target.value)}
              className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100"
            >
              {state.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.score})
                </option>
              ))}
            </select>
          </div>
          <div className="w-32">
            <label className="block text-xs font-medium text-slate-300 mb-1">Ставка</label>
            <input
              type="number"
              min={0}
              step={100}
              value={specialPrice}
              onChange={(e) => setSpecialPrice(e.target.value)}
              className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 font-mono tabular-nums"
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
            className="si-btn-gold rounded-md px-4 py-2 text-sm cursor-pointer"
          >
            Назначить
          </button>
        </div>
      )}

      {state.phase === 'ANSWERING' && (
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => emit('answer:judge', { correct: true })}
            className="rounded-md px-4 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm cursor-pointer transition-colors"
          >
            Верно
          </button>
          <button
            type="button"
            onClick={() => emit('answer:judge', { correct: false })}
            className="rounded-md px-4 py-3 bg-rose-600 hover:bg-rose-500 text-white font-semibold text-sm cursor-pointer transition-colors"
          >
            Неверно
          </button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 justify-center">
        {state.phase === 'QUESTION' && (
          <button
            type="button"
            onClick={() => emit('buzzer:open')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Разрешить отвечать
          </button>
        )}

        {(state.phase === 'QUESTION' || state.phase === 'BUZZ_OPEN' || state.phase === 'ANSWERING') && (
          <button
            type="button"
            onClick={() => emit('answer:reveal')}
            className="si-btn-nav rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Показать ответ
          </button>
        )}

        {state.phase === 'REVEAL' && (
          <button
            type="button"
            onClick={() => emit('board:back')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            К табло
          </button>
        )}

        {state.phase === 'FINAL_BETS' && (
          <button
            type="button"
            onClick={() => emit('final:showQuestion')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Показать финальный вопрос
          </button>
        )}

        {state.phase === 'FINAL_QUESTION' && (
          <button
            type="button"
            onClick={() => emit('final:openAnswers')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Открыть ответы игроков
          </button>
        )}

        {state.phase === 'FINAL_ANSWERS' && (
          <button
            type="button"
            onClick={() => emit('game:finish')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Подвести итоги
          </button>
        )}

        {state.phase === 'GAME_OVER' && state.seriesIndex + 1 < state.seriesTotal && (
          <button
            type="button"
            onClick={() => emit('series:next')}
            className="si-btn-gold rounded-md px-5 py-2.5 text-sm cursor-pointer"
          >
            Следующая игра серии ({state.seriesIndex + 2}/{state.seriesTotal})
          </button>
        )}
      </div>
    </div>
  );
}
