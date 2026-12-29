import type { PlayerState } from '../../../shared/types';
import { Crown, Wifi, WifiOff } from 'lucide-react';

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
      <div className="si-panel rounded-xl px-4 py-3 text-center text-sm text-slate-300">
        Ожидание игроков... Отправьте ссылку или код комнаты друзьям.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5">
      {players.map((p) => {
        const isAnswering = p.id === answeringPlayerId;
        const isSelector = p.id === selectorId;
        const isMe = p.id === yourPlayerId;
        const locked = Boolean(p.lockoutUntil && p.lockoutUntil > Date.now());

        return (
          <div
            key={p.id}
            onClick={() => isHost && onEditScore?.(p.id, p.score)}
            className={`rounded-xl px-3 py-2.5 border transition-all ${
              isAnswering
                ? 'bg-amber-400/20 border-amber-300 shadow-[0_0_20px_rgba(250,204,21,0.45)] scale-[1.02]'
                : p.triedQuestion
                  ? 'bg-slate-900/60 border-slate-700/60 opacity-65'
                  : 'bg-[#0b1f54]/90 border-amber-300/25'
            } ${isHost ? 'cursor-pointer hover:border-amber-300/70' : ''}`}
            title={isHost ? 'Нажмите, чтобы изменить счёт' : undefined}
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <div className="flex items-center gap-1 min-w-0">
                {isSelector && <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                <span className="font-semibold text-sm truncate text-white">
                  {p.name}
                  {isMe ? ' (вы)' : ''}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0 text-[10px] text-slate-400">
                {p.connected ? (
                  <>
                    <Wifi className="w-3 h-3 text-emerald-400" />
                    <span>{p.pingMs}ms</span>
                  </>
                ) : (
                  <WifiOff className="w-3 h-3 text-rose-400" />
                )}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <span
                className={`text-xl font-extrabold font-mono ${
                  p.score < 0 ? 'text-rose-400' : 'si-gold'
                }`}
              >
                {p.score}
              </span>
              {isSeries && (
                <span className="text-[11px] text-sky-300 font-mono" title="Очки за серию">
                  Σ {p.seriesScore}
                </span>
              )}
            </div>

            {locked && (
              <div className="text-[10px] text-rose-300 font-semibold mt-0.5">
                Фальстарт!
              </div>
            )}
            {p.finalBetPlaced && !p.finalAnswerSubmitted && (
              <div className="text-[10px] text-emerald-300 mt-0.5">Ставка сделана</div>
            )}
            {p.finalAnswerSubmitted && (
              <div className="text-[10px] text-sky-300 mt-0.5">Ответ отправлен</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
