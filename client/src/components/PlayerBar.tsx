import { Pencil, WifiOff } from 'lucide-react';
import type { PlayerState } from '../../../shared/types';

interface PlayerBarProps {
  players: PlayerState[];
  answeringPlayerId: string | null;
  selectorId: string | null;
  yourPlayerId: string | null;
  isSeries: boolean;
  isHost: boolean;
  onEditScore?: (playerId: string, currentScore: number) => void;
}

export function PlayerBar({
  players,
  answeringPlayerId,
  selectorId,
  yourPlayerId,
  isSeries,
  isHost,
  onEditScore,
}: PlayerBarProps) {
  if (players.length === 0) {
    return (
      <div className="si-panel rounded-lg px-4 py-3 text-center text-sm text-slate-300">
        Ожидание игроков — отправьте код или ссылку друзьям.
      </div>
    );
  }

  return (
    <div className="flex flex-wrap justify-center gap-2.5">
      {players.map((p) => {
        const isAnswering = p.id === answeringPlayerId;
        const isSelector = p.id === selectorId;
        const isMe = p.id === yourPlayerId;
        const locked = Boolean(p.lockoutUntil && p.lockoutUntil > Date.now());
        const highPing = p.connected && p.pingMs >= 80;

        return (
          <div
            key={p.id}
            className={`flex-1 min-w-[168px] max-w-[240px] rounded-lg px-3.5 py-2.5 border transition-colors ${
              isAnswering
                ? 'bg-[#1d46ad] border-[#facc15]'
                : p.triedQuestion
                  ? 'bg-[#0b1f54] border-[#23479a] opacity-60'
                  : 'bg-[#13317a] border-[#2a52ad]'
            }`}
            title={p.connected ? `Пинг: ${p.pingMs} мс` : 'Нет соединения'}
          >
            <div className="flex items-center justify-between gap-1.5 mb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {isSelector && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#facc15] shrink-0"
                    title="Выбирает вопрос"
                  />
                )}
                <span className="font-medium text-sm truncate text-slate-100">
                  {p.name}
                  {isMe ? ' (вы)' : ''}
                </span>
              </div>
              {!p.connected ? (
                <WifiOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              ) : highPing ? (
                <span className="text-[11px] font-sans tabular-nums text-amber-300 shrink-0">
                  {p.pingMs} мс
                </span>
              ) : null}
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className={`text-xl font-bold font-sans tabular-nums ${
                    p.score < 0 ? 'text-rose-400' : 'si-gold'
                  }`}
                >
                  {p.score}
                </span>
                {isSeries && (
                  <span className="text-xs text-slate-300 font-sans tabular-nums" title="Очки за серию">
                    Σ {p.seriesScore}
                  </span>
                )}
              </div>
              {isHost && (
                <button
                  type="button"
                  onClick={() => onEditScore?.(p.id, p.score)}
                  className="text-slate-300 hover:text-slate-100 p-1 rounded hover:bg-[#204ab3] cursor-pointer transition-colors"
                  title="Изменить счёт"
                  aria-label={`Изменить счёт ${p.name}`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {locked && (
              <div className="text-xs text-rose-300 font-medium mt-1">Фальстарт</div>
            )}
            {p.finalBetPlaced && !p.finalAnswerSubmitted && (
              <div className="text-xs text-emerald-300 mt-1">Ставка сделана</div>
            )}
            {p.finalAnswerSubmitted && (
              <div className="text-xs text-slate-200 mt-1">Ответ отправлен</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
