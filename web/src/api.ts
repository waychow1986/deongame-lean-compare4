import { io, type Socket } from 'socket.io-client';
import type { ApiError, Me, RoomSummary, RoomView } from '../../shared/types';

export class ApiFailure extends Error {
  constructor(public status: number, public code: string, message: string, public body: ApiError | null) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = (data as ApiError | null)?.error;
    if (res.status === 401 && err?.code === 'UNAUTHENTICATED' && !location.pathname.startsWith('/login')) {
      location.assign('/login');
    }
    throw new ApiFailure(res.status, err?.code ?? 'INTERNAL', err?.message ?? '服务暂时出错，请稍后重试', data);
  }
  return data as T;
}

export const api = {
  me: () => call<Me>('GET', '/api/me'),
  register: (username: string, password: string) => call<{ user: Me }>('POST', '/api/auth/register', { username, password }),
  login: (username: string, password: string) => call<{ user: Me }>('POST', '/api/auth/login', { username, password }),
  rooms: (game: 'xiangqi' | 'poker') => call<{ rooms: RoomSummary[] }>('GET', `/api/rooms?game=${game}`),
  createRoom: (body: { game: 'xiangqi'; mode: 'pvp' | 'ai' } | { game: 'poker' }) => call<{ room: RoomView }>('POST', '/api/rooms', body),
  join: (id: string) => call<{ room: RoomView }>('POST', `/api/rooms/${id}/join`, {}),
  room: (id: string) => call<{ room: RoomView }>('GET', `/api/rooms/${id}`),
  leave: (id: string) => call<{ room: RoomView | null }>('POST', `/api/rooms/${id}/leave`, {}),
  move: (id: string, from: string, to: string) => call<{ room: RoomView }>('POST', `/api/rooms/${id}/xiangqi/move`, { from, to }),
  resign: (id: string) => call<{ room: RoomView }>('POST', `/api/rooms/${id}/xiangqi/resign`, {}),
  pokerStart: (id: string) => call<{ room: RoomView }>('POST', `/api/rooms/${id}/poker/start`, {}),
  pokerAction: (id: string, action: string, amount?: number) =>
    call<{ room: RoomView }>('POST', `/api/rooms/${id}/poker/action`, amount !== undefined ? { action, amount } : { action }),
  addBot: (id: string) => call<{ room: RoomView }>('POST', `/api/rooms/${id}/poker/bots`, {}),
  removeBot: (id: string, seat: number) => call<{ room: RoomView }>('DELETE', `/api/rooms/${id}/poker/bots/${seat}`),
};

let socket: Socket | null = null;
export function getSocket(): Socket {
  if (!socket) socket = io({ withCredentials: true });
  return socket;
}
