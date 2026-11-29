import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Me, RoomView } from '../../../shared/types';
import { api, ApiFailure, getSocket } from '../api';
import { TopBar } from '../components/TopBar';
import { XiangqiRoom } from './XiangqiRoom';
import { PokerRoom } from './PokerRoom';

export interface RoomProps {
  room: RoomView;
  me: Me;
  setRoom: (r: RoomView) => void;
  act: (fn: () => Promise<{ room: RoomView | null }>) => Promise<boolean>;
  error: string | null;
  backToLobby: () => void;
}

export function RoomPage({ me, refresh }: { me: Me; refresh: () => void }) {
  const { id } = useParams<{ id: string }>();
  const [room, setRoomState] = useState<RoomView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const version = useRef(0);
  const navigate = useNavigate();

  const setRoom = useCallback((r: RoomView) => {
    if (r.version < version.current) return;
    version.current = r.version;
    setRoomState(r);
  }, []);

  const reload = useCallback(() => {
    if (!id) return;
    api.room(id).then(
      (r) => setRoom(r.room),
      (e) => setGone(e instanceof ApiFailure ? e.message : '房间已不存在'),
    );
  }, [id, setRoom]);

  useEffect(() => {
    version.current = 0;
    reload();
    const s = getSocket();
    const onState = (r: RoomView) => { if (r.id === id) setRoom(r); };
    s.on('room:state', onState);
    s.on('connect', reload);
    return () => { s.off('room:state', onState); s.off('connect', reload); };
  }, [id, reload, setRoom]);

  const act = useCallback(async (fn: () => Promise<{ room: RoomView | null }>) => {
    setError(null);
    try {
      const r = await fn();
      if (r.room) setRoom(r.room);
      return true;
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : '网络异常，请稍后重试');
      return false;
    }
  }, [setRoom]);

  const backToLobby = useCallback(() => {
    refresh();
    navigate('/lobby');
  }, [navigate, refresh]);

  return (
    <div className="app-shell">
      <TopBar me={me} />
      <main className="room-main">
        {gone && (
          <div className="card center-card">
            <div role="alert" className="notice notice-error">{gone}</div>
            <button className="btn btn-primary" onClick={backToLobby}>返回大厅</button>
          </div>
        )}
        {!gone && !room && <div className="page-loading">正在进入房间…</div>}
        {!gone && room?.game === 'xiangqi' && (
          <XiangqiRoom room={room} me={me} setRoom={setRoom} act={act} error={error} backToLobby={backToLobby} />
        )}
        {!gone && room?.game === 'poker' && (
          <PokerRoom room={room} me={me} setRoom={setRoom} act={act} error={error} backToLobby={backToLobby} />
        )}
      </main>
    </div>
  );
}
