import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import type { Me } from '../../shared/types';
import { api, getSocket } from './api';
import { LoginPage } from './pages/LoginPage';
import { LobbyPage } from './pages/LobbyPage';
import { RoomPage } from './pages/RoomPage';
import './styles.css';

function RequireAuth({ children }: { children: (me: Me, refresh: () => void) => React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'anon'>('loading');
  const navigate = useNavigate();
  const refresh = () => {
    api.me().then(
      (m) => { setMe(m); setState('ok'); },
      () => setState('anon'),
    );
  };
  useEffect(refresh, []);
  useEffect(() => {
    if (state !== 'ok') return;
    const s = getSocket();
    const onMe = (m: Me) => setMe((old) => ({ ...m, lastNotice: old?.lastNotice ?? null }));
    s.on('me:changed', onMe);
    return () => { s.off('me:changed', onMe); };
  }, [state]);
  useEffect(() => {
    if (state === 'anon') navigate('/login', { replace: true });
  }, [state, navigate]);
  if (state !== 'ok' || !me) return <div className="page-loading" aria-busy="true">正在加载…</div>;
  return <>{children(me, refresh)}</>;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/lobby" element={<RequireAuth>{(me, refresh) => <LobbyPage me={me} refresh={refresh} />}</RequireAuth>} />
      <Route path="/room/:id" element={<RequireAuth>{(me, refresh) => <RoomPage me={me} refresh={refresh} />}</RequireAuth>} />
      <Route path="*" element={<Navigate to="/lobby" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
