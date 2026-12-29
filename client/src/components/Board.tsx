import type { BoardTheme } from '../../../shared/types';

interface BoardProps {
  board: BoardTheme[];
  canSelect: boolean;
  onSelect: (themeIndex: number, questionIndex: number) => void;
}

export function Board({ board, canSelect, onSelect }: BoardProps) {
  if (board.length === 0) {
    return (
      <div className="si-panel rounded-lg p-8 text-center text-sm text-slate-300">
        Нет тем в текущем раунде
      </div>
    );
  }

  const maxCols = Math.max(1, ...board.map((t) => t.cells.length));

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[600px] flex flex-col gap-2">
        {board.map((theme, tIdx) => (
          <div
            key={`${theme.name}-${tIdx}`}
            className="grid gap-2 items-stretch"
            style={{
              gridTemplateColumns: `minmax(200px, 2.2fr) repeat(${maxCols}, minmax(80px, 1fr))`,
            }}
          >
            <div className="flex items-center px-4 py-4 rounded-md bg-[#102969] border border-[#2a52ad] font-semibold text-sm sm:text-base text-slate-100 leading-tight">
              {theme.name}
            </div>
            {theme.cells.map((cell) => (
              <button
                key={`${cell.themeIndex}-${cell.questionIndex}`}
                type="button"
                disabled={cell.played || !canSelect}
                onClick={() => onSelect(cell.themeIndex, cell.questionIndex)}
                className={`rounded-md py-4 px-2 text-2xl sm:text-3xl font-bold font-sans tabular-nums flex items-center justify-center ${
                  cell.played
                    ? 'opacity-0 pointer-events-none'
                    : canSelect
                      ? 'si-cell si-gold cursor-pointer'
                      : 'si-cell si-gold opacity-85 cursor-not-allowed'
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
