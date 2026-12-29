import type { BoardTheme } from '../../../shared/types';

interface BoardProps {
  board: BoardTheme[];
  canSelect: boolean;
  onSelect: (themeIndex: number, questionIndex: number) => void;
}

export function Board({ board, canSelect, onSelect }: BoardProps) {
  if (board.length === 0) {
    return (
      <div className="si-panel rounded-2xl p-8 text-center text-slate-300">
        Нет тем в текущем раунде
      </div>
    );
  }

  const maxCols = Math.max(1, ...board.map((t) => t.cells.length));

  return (
    <div className="si-panel rounded-2xl p-3 sm:p-4 overflow-x-auto">
      <div className="min-w-[640px] flex flex-col gap-2">
        {board.map((theme, tIdx) => (
          <div
            key={`${theme.name}-${tIdx}`}
            className="grid gap-2 items-stretch"
            style={{
              gridTemplateColumns: `minmax(180px, 2fr) repeat(${maxCols}, minmax(76px, 1fr))`,
            }}
          >
            <div className="flex items-center px-3 py-3 rounded-xl bg-[#0a1d4f]/90 border border-amber-300/25 font-semibold text-sm sm:text-base uppercase tracking-wide text-amber-100 leading-tight">
              {theme.name}
            </div>
            {theme.cells.map((cell) => (
              <button
                key={`${cell.themeIndex}-${cell.questionIndex}`}
                type="button"
                disabled={cell.played || !canSelect}
                onClick={() => onSelect(cell.themeIndex, cell.questionIndex)}
                className={`si-cell rounded-xl py-3 px-2 text-lg sm:text-2xl font-extrabold flex items-center justify-center ${
                  cell.played
                    ? 'opacity-15 cursor-default border-slate-600/30'
                    : canSelect
                      ? 'si-gold cursor-pointer'
                      : 'si-gold opacity-85 cursor-not-allowed'
                }`}
              >
                {cell.played ? '' : cell.price}
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
