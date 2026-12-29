import { useEffect, useState } from 'react';
import { ArrowLeft, Layers, Lock, Plus, Trash2, Upload } from 'lucide-react';
import type { PackSummary, SeriesSummary } from '../../../shared/types';
import { api } from '../api';
import { navigate } from '../App';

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
    <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="inline-flex items-center gap-2 text-amber-200 hover:text-amber-100 font-semibold text-sm cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          На главную
        </button>
        <h1 className="text-2xl sm:text-3xl font-black si-gold">
          Библиотека паков и серий
        </h1>
      </div>

      {status && (
        <div
          className={`rounded-xl px-4 py-3 text-sm border ${
            status.tone === 'ok'
              ? 'bg-emerald-950/60 border-emerald-400/40 text-emerald-200'
              : 'bg-rose-950/60 border-rose-400/40 text-rose-200'
          }`}
        >
          {status.text}
        </div>
      )}

      {passwordRequired && !authorized ? (
        <form onSubmit={handleLogin} className="si-panel rounded-2xl p-6 max-w-md mx-auto w-full flex flex-col gap-4">
          <div className="flex items-center gap-2 text-amber-300 font-bold text-lg">
            <Lock className="w-5 h-5" />
            Вход для управления паками
          </div>
          <p className="text-sm text-slate-300">
            Введите пароль из переменной окружения <code className="text-amber-200">UPLOAD_PASSWORD</code>.
          </p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            className="rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2.5 text-white"
          />
          <button type="submit" className="si-btn-gold rounded-xl py-2.5 cursor-pointer">
            Разблокировать
          </button>
        </form>
      ) : (
        <>
          <div className="si-panel rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Upload className="w-5 h-5 text-amber-300" />
                Загрузить пакет (.siq)
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Архив проверяется на безопасность: только JPG/PNG/GIF/WebP, MP3/OGG/WAV/M4A, MP4/WebM/MOV.
              </p>
            </div>
            <label className="si-btn-gold rounded-xl px-5 py-2.5 text-sm cursor-pointer inline-flex items-center gap-2">
              <Upload className="w-4 h-4" />
              {uploading ? 'Распаковка...' : 'Выбрать .siq файл'}
              <input
                type="file"
                accept=".siq"
                disabled={uploading}
                onChange={handleUpload}
                className="hidden"
              />
            </label>
          </div>

          <section className="si-panel rounded-2xl p-6 flex flex-col gap-4">
            <h2 className="text-lg font-bold text-white">Загруженные пакеты ({packs.length})</h2>
            {packs.length === 0 ? (
              <p className="text-sm text-slate-400">Пока нет ни одного пакета.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3">
                {packs.map((p) => (
                  <div
                    key={p.id}
                    className="rounded-xl bg-slate-950/45 border border-amber-300/20 p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">{p.title}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Автор: {p.author} · {p.roundCount} р. / {p.questionCount} вопр.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeletePack(p.id, p.title)}
                      className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer shrink-0"
                      title="Удалить пакет"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="si-panel rounded-2xl p-6 flex flex-col gap-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-sky-300" />
              Серии игр ({series.length})
            </h2>

            <form onSubmit={handleCreateSeries} className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Название серии (например, Сезон 1)"
                value={newSeriesTitle}
                onChange={(e) => setNewSeriesTitle(e.target.value)}
                className="flex-1 min-w-[200px] rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2 text-sm text-white"
              />
              <input
                type="text"
                placeholder="Описание (необязательно)"
                value={newSeriesDesc}
                onChange={(e) => setNewSeriesDesc(e.target.value)}
                className="flex-1 min-w-[180px] rounded-xl bg-slate-950/60 border border-amber-300/30 px-3.5 py-2 text-sm text-white"
              />
              <button
                type="submit"
                className="si-btn-gold rounded-xl px-4 py-2 text-sm inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Создать серию
              </button>
            </form>

            {series.length === 0 ? (
              <p className="text-sm text-slate-400">
                Создайте серию, чтобы объединить несколько паков в турнир с общим счётом.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {series.map((s) => {
                  const selectedIds = new Set(s.packs.map((p) => p.id));
                  return (
                    <div
                      key={s.id}
                      className="rounded-xl bg-slate-950/45 border border-sky-400/25 p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-white text-base">{s.title}</div>
                          {s.description && (
                            <div className="text-xs text-slate-400">{s.description}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSeries(s.id, s.title)}
                          className="text-slate-400 hover:text-rose-400 p-1 cursor-pointer"
                          title="Удалить серию"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {packs.length === 0 ? (
                        <div className="text-xs text-slate-400">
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
                                className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                                  active
                                    ? 'bg-sky-500/25 border-sky-300 text-sky-100'
                                    : 'bg-slate-900/60 border-slate-700 text-slate-400 hover:text-white'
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
