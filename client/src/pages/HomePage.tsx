import { useEffect, useState } from 'react';
import { Lock, Trash2 } from 'lucide-react';
import type { PackSummary, RoomSummary, SeriesSummary } from '../../../shared/types';
import { api } from '../api';
import { navigate } from '../App';
import { saveRoomSession } from '../socket';

function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function HomePage() {
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [hostName, setHostName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [mode, setMode] = useState<'pack' | 'series'>('pack');
  const [selectedId, setSelectedId] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    try {
      const [pRes, sRes, rRes] = await Promise.all([
        api.listPacks(),
        api.listSeries(),
        api.listRooms(),
      ]);
      setPacks(pRes.packs);
      setSeries(sRes.series);
      setRooms(rRes.rooms);
      if (!selectedId) {
        if (pRes.packs.length > 0) {
          setSelectedId(pRes.packs[0].id);
        } else if (sRes.series.length > 0) {
          setMode('series');
          setSelectedId(sRes.series[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки данных');
    }
  };

  useEffect(() => {
    loadAll();
    const timer = setInterval(() => {
      api.listRooms().then((r) => setRooms(r.rooms)).catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleModeChange = (next: 'pack' | 'series') => {
    setMode(next);
    if (next === 'pack') {
      setSelectedId(packs[0]?.id || '');
    } else {
      setSelectedId(series.find((s) => s.packs.length > 0)?.id || series[0]?.id || '');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedId) {
      setError('Сначала загрузите пакет в библиотеке');
      return;
    }
    setCreating(true);
    try {
      const res = await api.createRoom(
        mode === 'series'
          ? {
              hostName: hostName.trim() || 'Ведущий',
              seriesId: selectedId,
              password: roomPassword.trim() || undefined,
            }
          : {
              hostName: hostName.trim() || 'Ведущий',
              packId: selectedId,
              password: roomPassword.trim() || undefined,
            }
      );
      saveRoomSession(res.code, {
        role: 'host',
        name: hostName.trim() || 'Ведущий',
        token: res.hostToken,
      });
      navigate(`/room/${res.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать комнату');
    } finally {
      setCreating(false);
    }
  };

  const handleCloseRoom = async (code: string) => {
    if (!confirm(`Закрыть комнату ${code}? Все игроки будут отключены.`)) return;
    setError(null);
    try {
      await api.deleteRoom(code);
      setRooms((prev) => prev.filter((r) => r.code !== code));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось закрыть комнату');
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Введите код комнаты');
      return;
    }
    navigate(`/room/${cleaned}`);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12 flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4 pb-5 border-b border-[#2a52ad]">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight si-gold">
            Своя Игра
          </h1>
          <p className="text-sm text-slate-300 mt-0.5 hidden sm:block">
            Онлайн-комнаты для пакетов .siq и турнирных серий
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="si-btn-nav rounded-md px-3.5 py-1.5 text-sm cursor-pointer shrink-0"
        >
          Библиотека
        </button>
      </header>

      {error && (
        <div className="rounded-md bg-red-950/50 border border-red-900 text-red-200 px-3.5 py-2.5 text-sm">
          {error}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-5 min-w-0 items-start">
        <form onSubmit={handleCreate} className="si-panel rounded-lg p-5 flex flex-col gap-4 min-w-0">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Создать игру</h2>
            <p className="text-xs text-zinc-400 mt-0.5">Запустить комнату с выбранным пакетом или серией</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              Ваше имя
            </label>
            <input
              type="text"
              maxLength={32}
              placeholder="Например, Андрей"
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
            />
          </div>

          <div className="grid grid-cols-2 p-1 rounded-md bg-[#0b1f54] border border-[#2a52ad] gap-1">
            <button
              type="button"
              onClick={() => handleModeChange('pack')}
              className={`rounded py-1.5 text-sm font-medium cursor-pointer transition-colors ${
                mode === 'pack'
                  ? 'bg-[#204ab3] text-white'
                  : 'text-slate-300 hover:text-slate-200'
              }`}
            >
              Один пакет
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('series')}
              className={`rounded py-1.5 text-sm font-medium cursor-pointer transition-colors ${
                mode === 'series'
                  ? 'bg-[#204ab3] text-white'
                  : 'text-slate-300 hover:text-slate-200'
              }`}
            >
              Серия игр
            </button>
          </div>

          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1.5">
              {mode === 'pack' ? 'Пакет (.siq)' : 'Серия игр'}
            </label>
            {mode === 'pack' ? (
              packs.length === 0 ? (
                <button
                  type="button"
                  onClick={() => navigate('/library')}
                  className="w-full text-left rounded-md bg-[#0b1f54] hover:bg-[#0d2054] border border-dashed border-[#2a4999] p-3 text-sm text-slate-200 cursor-pointer"
                >
                  Паков пока нет — <span className="text-sky-300 underline underline-offset-2">загрузить</span>
                </button>
              ) : (
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-[#facc15]"
                >
                  {packs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.roundCount} р. · {p.questionCount} вопр.)
                    </option>
                  ))}
                </select>
              )
            ) : series.length === 0 ? (
              <button
                type="button"
                onClick={() => navigate('/library')}
                className="w-full text-left rounded-md bg-[#0b1f54] hover:bg-[#0d2054] border border-dashed border-[#2a4999] p-3 text-sm text-slate-200 cursor-pointer"
              >
                Серий пока нет — <span className="text-sky-300 underline underline-offset-2">создать</span>
              </button>
            ) : (
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-[#facc15]"
              >
                {series.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.packs.length === 0}>
                    {s.title} ({s.packs.length} игр)
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label htmlFor="room-password" className="block text-sm font-medium text-slate-200 mb-1.5">
              Пароль комнаты <span className="text-slate-300 font-normal">(необязательно)</span>
            </label>
            <input
              id="room-password"
              type="password"
              maxLength={64}
              placeholder="Без пароля"
              value={roomPassword}
              onChange={(e) => setRoomPassword(e.target.value)}
              className="w-full rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
            />
          </div>

          <button
            type="submit"
            disabled={creating || !selectedId}
            className="si-btn-gold rounded-md py-2 px-4 text-sm cursor-pointer"
          >
            {creating ? 'Создаём...' : 'Создать комнату'}
          </button>
        </form>

        <section className="si-panel rounded-lg p-5 flex flex-col gap-5 min-w-0">
          <form onSubmit={handleJoin} className="flex flex-col gap-3 min-w-0">
            <h2 className="text-base font-semibold text-slate-100">Войти по коду</h2>
            <div className="flex gap-2 min-w-0">
              <input
                type="text"
                maxLength={8}
                placeholder="Например, AB12C"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                className="flex-1 min-w-0 rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 uppercase font-mono tracking-widest placeholder:normal-case placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
              />
              <button
                type="submit"
                disabled={joinCode.trim().length < 4}
                className="si-btn-gold rounded-md px-4 py-2 text-sm cursor-pointer shrink-0"
              >
                Войти
              </button>
            </div>
          </form>

          <div className="border-t border-[#2a52ad] pt-4 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-200">Активные комнаты</span>
              <span className="text-xs font-mono text-slate-200 tabular-nums">{rooms.length}</span>
            </div>

            {rooms.length === 0 ? (
              <p className="text-sm text-slate-300 py-1.5">
                Открытых комнат нет.
              </p>
            ) : (
              <div className="divide-y divide-[#23479a] border-t border-[#23479a]">
                {rooms.map((r) => (
                  <div
                    key={r.code}
                    className="py-2 flex items-stretch gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => navigate(`/room/${r.code}`)}
                      className="flex-1 min-w-0 text-left flex items-center gap-3 rounded-md px-2.5 py-2 hover:bg-[#1a3f96] cursor-pointer transition-colors"
                    >
                      <span className="si-code-badge rounded-md px-2 py-1 text-xs shrink-0">
                        {r.code}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-sm text-slate-100 truncate inline-flex items-center gap-1.5 max-w-full">
                          <span className="truncate">{r.title}</span>
                          {r.hasPassword && (
                            <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-label="Комната под паролем" />
                          )}
                        </div>
                        <div className="text-xs text-slate-300 tabular-nums">
                          {r.playerCount} {pluralRu(r.playerCount, 'игрок', 'игрока', 'игроков')}
                          {r.seriesProgress ? ` · игра ${r.seriesProgress}` : ''}
                        </div>
                      </div>
                      <span className="text-xs font-medium text-[#facc15] shrink-0">
                        Открыть →
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCloseRoom(r.code)}
                      className="w-12 flex items-center justify-center text-slate-300 hover:text-rose-400 hover:bg-rose-950/50 rounded-md cursor-pointer transition-colors shrink-0"
                      title={`Закрыть комнату ${r.code}`}
                      aria-label={`Закрыть комнату ${r.code}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
