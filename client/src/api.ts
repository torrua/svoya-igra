import type { PackSummary, RoomSummary, SeriesSummary } from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body !== undefined && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init?.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : `Ошибка HTTP ${res.status}`);
  }
  return data as T;
}

export const api = {
  authStatus: () =>
    requestJson<{ passwordRequired: boolean; authorized: boolean }>('/api/auth/status'),
  login: (password: string) =>
    requestJson<{ ok: boolean; authorized: boolean }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listPacks: () => requestJson<{ packs: PackSummary[] }>('/api/packs'),
  uploadPack: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return requestJson<{ pack: PackSummary }>('/api/packs/upload', {
      method: 'POST',
      body: fd,
    });
  },
  deletePack: (id: string) => requestJson<{ ok: boolean }>(`/api/packs/${id}`, { method: 'DELETE' }),

  listSeries: () => requestJson<{ series: SeriesSummary[] }>('/api/series'),
  createSeries: (title: string, description: string) =>
    requestJson<{ series: SeriesSummary }>('/api/series', {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    }),
  updateSeriesPacks: (seriesId: string, packIds: string[]) =>
    requestJson<{ series: SeriesSummary }>(`/api/series/${seriesId}/packs`, {
      method: 'PUT',
      body: JSON.stringify({ packIds }),
    }),
  deleteSeries: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/series/${id}`, { method: 'DELETE' }),

  listRooms: () => requestJson<{ rooms: RoomSummary[] }>('/api/rooms'),
  roomInfo: (code: string) =>
    requestJson<{ code: string; hasPassword: boolean }>(
      `/api/rooms/${encodeURIComponent(code)}/info`
    ),
  createRoom: (payload: {
    hostName: string;
    packId?: string;
    seriesId?: string;
    password?: string;
  }) =>
    requestJson<{ code: string; hostToken: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteRoom: (code: string) =>
    requestJson<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),
};
