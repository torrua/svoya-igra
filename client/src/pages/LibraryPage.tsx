import { useEffect, useState } from 'react';
import { ArrowLeft, Trash2, Upload } from 'lucide-react';
import type { PackSummary, SeriesSummary } from '../../../shared/types';
import { api } from '../api';
import { navigate } from '../App';

function pluralRu(n: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(n) % 100;
  const mod10 = mod100 % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function LibraryPage() {
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const [password, setPassword] = useState('');
  const [packs, setPacks] = useState<PackSummary[]>([]);
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [uploading, setUploading] = useState(false);
  const [newSeriesTitle, setNewSeriesTitle] = useState('');
  const [newSeriesDesc, setNewSeriesDesc] = useState('');
  const [status, setStatus] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const load = async () => {
    const [auth, pRes, sRes] = await Promise.all([
      api.authStatus(),
      api.listPacks(),
      api.listSeries(),
    ]);
    setPasswordRequired(auth.passwordRequired);
    setAuthorized(auth.authorized);
    setPacks(pRes.packs);
    setSeries(sRes.series);
  };

  useEffect(() => {
    load().catch((err) => setStatus({ text: err.message, tone: 'err' }));
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    try {
      await api.login(password);
      setPassword('');
      await load();
      setStatus({ text: 'Вход выполнен', tone: 'ok' });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Ошибка входа', tone: 'err' });
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setStatus(null);
    try {
      const res = await api.uploadPack(file);
      setStatus({
        text: `Загружен пакет «${res.pack.title}» (${res.pack.roundCount} р., ${res.pack.questionCount} вопр.)`,
        tone: 'ok',
      });
      await load();
    } catch (err) {
      setStatus({
        text: err instanceof Error ? err.message : 'Ошибка загрузки файла',
        tone: 'err',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeletePack = async (id: string, title: string) => {
    if (!confirm(`Удалить пакет «${title}» и его медиафайлы?`)) return;
    try {
      await api.deletePack(id);
      await load();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Ошибка удаления', tone: 'err' });
    }
  };

  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSeriesTitle.trim()) return;
    try {
      await api.createSeries(newSeriesTitle.trim(), newSeriesDesc.trim());
      setNewSeriesTitle('');
      setNewSeriesDesc('');
      await load();
      setStatus({ text: 'Серия создана', tone: 'ok' });
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Ошибка создания серии', tone: 'err' });
    }
  };

  const togglePackInSeries = async (s: SeriesSummary, packId: string) => {
    const current = s.packs.map((p) => p.id);
    const next = current.includes(packId)
      ? current.filter((id) => id !== packId)
      : [...current, packId];
    try {
      await api.updateSeriesPacks(s.id, next);
      await load();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Ошибка обновления серии', tone: 'err' });
    }
  };

  const handleDeleteSeries = async (id: string, title: string) => {
    if (!confirm(`Удалить серию «${title}»? Сами пакеты останутся.`)) return;
    try {
      await api.deleteSeries(id);
      await load();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : 'Ошибка удаления серии', tone: 'err' });
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 sm:py-12 flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4 pb-5 border-b border-[#2a52ad]">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight si-gold">
            Библиотека
          </h1>
          <p className="text-sm text-slate-300 mt-0.5 hidden sm:block">
            Управление пакетами .siq и сериями игр
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="si-btn-nav rounded-md px-3.5 py-1.5 text-sm inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Назад
        </button>
      </header>

      {status && (
        <div
          className={`rounded-md px-3.5 py-2.5 text-sm border ${
            status.tone === 'ok'
              ? 'bg-emerald-950/50 border-emerald-900 text-emerald-200'
              : 'bg-red-950/50 border-red-900 text-red-200'
          }`}
        >
          {status.text}
        </div>
      )}

      {passwordRequired && !authorized ? (
        <form onSubmit={handleLogin} className="si-panel rounded-lg p-5 max-w-sm mx-auto w-full flex flex-col gap-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Вход для загрузки</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Введите пароль из <code className="font-mono text-zinc-300">UPLOAD_PASSWORD</code>
            </p>
          </div>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            className="rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
          />
          <button
            type="submit"
            disabled={!password.trim()}
            className="si-btn-gold rounded-md py-2 text-sm cursor-pointer"
          >
            Разблокировать
          </button>
        </form>
      ) : (
        <>
          <section className="si-panel rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-zinc-100">Загрузить пакет (.siq)</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                JPG, PNG, GIF, WebP, MP3, OGG, WAV, M4A, MP4, WebM, MOV
              </p>
            </div>
            <label className="si-btn-gold rounded-md px-4 py-2 text-sm cursor-pointer inline-flex items-center gap-2 shrink-0">
              <Upload className="w-4 h-4" />
              {uploading ? 'Загрузка...' : 'Выбрать .siq'}
              <input
                type="file"
                accept=".siq"
                disabled={uploading}
                onChange={handleUpload}
                className="sr-only"
              />
            </label>
          </section>

          <section className="si-panel rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#2a52ad] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Пакеты</h2>
              <span className="text-xs font-mono text-slate-300 tabular-nums">{packs.length}</span>
            </div>

            {packs.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-300">Пока нет ни одного пакета.</p>
            ) : (
              <div className="divide-y divide-[#23479a]">
                {packs.map((p) => (
                  <div
                    key={p.id}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-[#1a3f96]/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-sm text-slate-100 truncate">{p.title}</div>
                      {p.author && p.author !== p.title && (
                        <div className="text-xs text-slate-300 mt-0.5">
                          {p.author}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="font-mono tabular-nums text-xs text-amber-300 bg-[#193e99] border border-[#3a66cc] rounded-md px-2.5 py-1 whitespace-nowrap">
                        {p.roundCount} {pluralRu(p.roundCount, 'раунд', 'раунда', 'раундов')} ·{' '}
                        {p.questionCount} {pluralRu(p.questionCount, 'вопрос', 'вопроса', 'вопросов')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeletePack(p.id, p.title)}
                        className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer transition-colors"
                        title="Удалить пакет"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="si-panel rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#2a52ad] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Серии игр</h2>
              <span className="text-xs font-mono text-slate-300 tabular-nums">{series.length}</span>
            </div>

            <form onSubmit={handleCreateSeries} className="p-5 border-b border-[#2a52ad] flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Название серии"
                value={newSeriesTitle}
                onChange={(e) => setNewSeriesTitle(e.target.value)}
                className="flex-1 min-w-[180px] rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
              />
              <input
                type="text"
                placeholder="Описание (необязательно)"
                value={newSeriesDesc}
                onChange={(e) => setNewSeriesDesc(e.target.value)}
                className="flex-1 min-w-[180px] rounded-md bg-[#0b1f54] border border-[#2a52ad] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#facc15]"
              />
              <button
                type="submit"
                disabled={!newSeriesTitle.trim()}
                className="si-btn-gold rounded-md px-4 py-2 text-sm cursor-pointer shrink-0"
              >
                Создать серию
              </button>
            </form>

            {series.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-300">
                Объедините несколько паков в серию для турнира с общим счётом.
              </p>
            ) : (
              <div className="divide-y divide-[#23479a]">
                {series.map((s) => {
                  const selectedIds = new Set(s.packs.map((p) => p.id));
                  return (
                    <div key={s.id} className="px-5 py-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-medium text-sm text-zinc-100">{s.title}</div>
                          {s.description && (
                            <div className="text-xs text-zinc-500">{s.description}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSeries(s.id, s.title)}
                          className="text-zinc-500 hover:text-red-400 p-1 cursor-pointer transition-colors"
                          title="Удалить серию"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {packs.length === 0 ? (
                        <div className="text-xs text-zinc-500">
                          Загрузите пакеты выше, чтобы добавить их в серию.
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {packs.map((p) => {
                            const active = selectedIds.has(p.id);
                            const order = s.packs.findIndex((sp) => sp.id === p.id);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => togglePackInSeries(s, p.id)}
                                className={`rounded-md px-2.5 py-1 text-xs font-medium border cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#facc15] border-[#facc15] text-[#071436]'
                                    : 'bg-[#0b1f54] border-[#2a52ad] text-slate-300 hover:border-[#3457b3] hover:text-white'
                                }`}
                              >
                                {active ? `${order + 1}. ` : '+ '}
                                {p.title}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
