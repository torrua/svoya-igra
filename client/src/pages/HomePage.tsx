import { useEffect, useState } from 'react';
import { FolderOpen, Layers, Play, Users } from 'lucide-react';
import type { PackSummary, RoomSummary, SeriesSummary } from '../../../shared/types';
import { api } from '../api';
import { navigate } from '../App';
import { saveRoomSession } from '../socket';

export function HomePage() {
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [hostName, setHostName] = useState('Ведущий');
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
          ? { hostName: hostName.trim() || 'Ведущий', seriesId: selectedId }
          : { hostName: hostName.trim() || 'Ведущий', packId: selectedId }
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
    <div className="max-w-5xl mx-auto px-4 py-8 sm:py-12 flex flex-col gap-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight si-gold">
            СВОЯ ИГРА
          </h1>
          <p className="text-slate-300 mt-1 text-sm sm:text-base">
            Онлайн-комната для друзей с поддержкой пакетов <code className="text-amber-200">.siq</code> и серий игр
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/library')}
          className="rounded-xl px-4 py-2.5 bg-slate-900/70 hover:bg-slate-800 border border-amber-300/35 text-amber-200 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4" />
          Библиотека паков и серий
        </button>
      </header>

      {error && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-400/40 text-rose-200 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <form onSubmit={handleCreate} className="si-panel rounded-2xl p-6 flex flex-col gap-4">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Play className="w-5 h-5 text-amber-300" />
            Создать игру (ведущий)
          </h2>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Ваше имя</label>
            <input
              type="text"
              maxLength={32}
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              className="w-full rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white focus:outline-none focus:border-amber-300"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleModeChange('pack')}
              className={`rounded-xl py-2 text-sm font-semibold border cursor-pointer ${
                mode === 'pack'
                  ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                  : 'bg-slate-950/40 border-slate-700 text-slate-300'
              }`}
            >
              Один пакет
            </button>
            <button
              type="button"
              onClick={() => handleModeChange('series')}
              className={`rounded-xl py-2 text-sm font-semibold border inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'series'
                  ? 'bg-amber-400/20 border-amber-300 text-amber-200'
                  : 'bg-slate-950/40 border-slate-700 text-slate-300'
              }`}
            >
              <Layers className="w-4 h-4" />
              Серия игр
            </button>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              {mode === 'pack' ? 'Выберите пакет (.siq)' : 'Выберите серию игр'}
            </label>
            {mode === 'pack' ? (
              packs.length === 0 ? (
                <div className="rounded-xl bg-slate-950/50 border border-dashed border-slate-600 p-3 text-xs text-slate-300">
                  Паков пока нет. Загрузите первый <code className="text-amber-200">.siq</code> в библиотеке.
                </div>
              ) : (
                <select
                  value={selectedId}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className="w-full rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white"
                >
                  {packs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({p.roundCount} р. / {p.questionCount} вопр.)
                    </option>
                  ))}
                </select>
              )
            ) : series.length === 0 ? (
              <div className="rounded-xl bg-slate-950/50 border border-dashed border-slate-600 p-3 text-xs text-slate-300">
                Серий пока нет. Создайте серию и добавьте туда паки в библиотеке.
              </div>
            ) : (
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white"
              >
                {series.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.packs.length === 0}>
                    {s.title} ({s.packs.length} игр)
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={creating || !selectedId}
            className="si-btn-gold rounded-xl py-3 px-4 mt-1 cursor-pointer disabled:opacity-50"
          >
            {creating ? 'Создаём комнату...' : 'Создать комнату'}
          </button>
        </form>

        <div className="flex flex-col gap-6">
          <form onSubmit={handleJoin} className="si-panel rounded-2xl p-6 flex flex-col gap-4">
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Users className="w-5 h-5 text-sky-300" />
              Войти по коду
            </h2>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={8}
                placeholder="Например, AB12C"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                className="flex-1 rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white uppercase font-mono tracking-widest focus:outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                className="rounded-xl px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold cursor-pointer"
              >
                Войти
              </button>
            </div>
          </form>

          <div className="si-panel rounded-2xl p-6 flex flex-col gap-3 flex-1">
            <h2 className="text-lg font-bold text-white">Активные комнаты</h2>
            {rooms.length === 0 ? (
              <p className="text-sm text-slate-400">Пока нет активных комнат.</p>
            ) : (
              <div className="flex flex-col gap-2">
                {rooms.map((r) => (
                  <button
                    key={r.code}
                    type="button"
                    onClick={() => navigate(`/room/${r.code}`)}
                    className="w-full text-left rounded-xl bg-slate-950/45 hover:bg-slate-900/75 border border-amber-300/20 px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">
                        {r.title}
                      </div>
                      <div className="text-xs text-slate-400">
                        Код: <span className="font-mono text-amber-200">{r.code}</span> · Игроков: {r.playerCount}
                        {r.seriesProgress ? ` · Игра ${r.seriesProgress}` : ''}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-sky-300 shrink-0">
                      Войти →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
