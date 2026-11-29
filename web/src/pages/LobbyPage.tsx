import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Me, RoomSummary } from '../../../shared/types';
import { api, ApiFailure, getSocket } from '../api';
import { TopBar } from '../components/TopBar';

type Game = 'xiangqi' | 'poker';

export function LobbyPage({ me, refresh }: { me: Me; refresh: () => void }) {
  const [game, setGame] = useState<Game>('xiangqi');
  const [rooms, setRooms] = useState<RoomSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [notice] = useState(me.lastNotice);

  const load = useCallback(() => {
    api.rooms(game).then((r) => setRooms(r.rooms), () => setRooms([]));
  }, [game]);

  useEffect(() => {
    setRooms(null);
    load();
    const s = getSocket();
    const onLobby = (p: { game: Game }) => { if (p.game === game) load(); };
    const onConnect = () => load();
    s.on('lobby:changed', onLobby);
    s.on('connect', onConnect);
    return () => { s.off('lobby:changed', onLobby); s.off('connect', onConnect); };
  }, [game, load]);

  useEffect(() => { refresh(); }, []);

  const run = async (fn: () => Promise<{ room: { id: string } }>) => {
    setBusy(true);
    setError(null);
    try {
      const { room } = await fn();
      navigate(`/room/${room.id}`);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : '网络异常，请稍后重试');
      load();
      refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <TopBar me={me} />
      <main className="lobby">
        <div className="lobby-head">
          <h1>游戏大厅</h1>
          {me.currentRoom && (
            <Link className="btn btn-accent" to={`/room/${me.currentRoom.id}`}>回到当前房间</Link>
          )}
        </div>
        {notice && (
          <div className="notice notice-info" role="status">上一局象棋对局已结束（对方离开房间），对局作废，积分不变。</div>
        )}
        {error && <div role="alert" className="notice notice-error">{error}</div>}
        <div className="lobby-grid">
          <aside className="lobby-side">
            <section className="card profile" aria-label="我的资料">
              <div className="profile-top">
                <span className="avatar lg">{me.username.slice(0, 1).toUpperCase()}</span>
                <div>
                  <div className="profile-name">用户名：{me.username}</div>
                  <div className="muted small">欢迎回来，祝你好运！</div>
                </div>
              </div>
              <dl className="stats">
                <div><dt>象棋积分</dt><dd><span className="sr-only">象棋积分：{me.xiangqiRating}</span><span aria-hidden="true">{me.xiangqiRating}</span></dd></div>
                <div><dt>筹码余额</dt><dd className={me.chips < 0 ? 'neg' : ''}><span className="sr-only">筹码余额：{me.chips}</span><span aria-hidden="true">{me.chips}</span></dd></div>
              </dl>
            </section>
            <section className="card rules">
              <h2>玩法提示</h2>
              {game === 'xiangqi' ? (
                <ul>
                  <li>除将帅外棋子随机盖放，暗子第一步按所在位置的棋子走法走，走后翻开。</li>
                  <li>翻开后的相（象）、仕（士）可以过河。</li>
                  <li>胜 +10 分，负 −10 分（最低 0 分），和棋不变。</li>
                </ul>
              ) : (
                <ul>
                  <li>无限注，盲注 10 / 20，每桌 2～9 人，可加入电脑补位。</li>
                  <li>每手每人最多投入 1000，达到即全下。</li>
                  <li>筹码可以为负，负数也能继续玩。</li>
                </ul>
              )}
            </section>
          </aside>
          <section className="lobby-main">
            <div className="game-tabs">
              <button type="button" className={`game-tile ${game === 'xiangqi' ? 'active' : ''}`} aria-pressed={game === 'xiangqi'} onClick={() => setGame('xiangqi')}>
                <span className="tile-icon xq" aria-hidden="true">帅</span>
                <span className="tile-text"><strong>中国象棋（盲棋）</strong><small aria-hidden="true">揭棋 · 联机 / 人机</small></span>
              </button>
              <button type="button" className={`game-tile ${game === 'poker' ? 'active' : ''}`} aria-pressed={game === 'poker'} onClick={() => setGame('poker')}>
                <span className="tile-icon pk" aria-hidden="true">♠</span>
                <span className="tile-text"><strong>德州扑克</strong><small aria-hidden="true">无限注 · 2～9 人</small></span>
              </button>
            </div>
            <div className="card room-panel">
              <div className="room-panel-head">
                <h2>{game === 'xiangqi' ? '象棋房间' : '德州扑克牌桌'}</h2>
                <div className="row-gap">
                  {game === 'xiangqi' ? (
                    <>
                      <button className="btn btn-primary" disabled={busy} onClick={() => run(() => api.createRoom({ game: 'xiangqi', mode: 'pvp' }))}>创建象棋房间</button>
                      <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.createRoom({ game: 'xiangqi', mode: 'ai' }))}>与电脑对战</button>
                    </>
                  ) : (
                    <button className="btn btn-primary" disabled={busy} onClick={() => run(() => api.createRoom({ game: 'poker' }))}>创建德州扑克房间</button>
                  )}
                </div>
              </div>
              <table className="rooms" aria-label="房间列表">
                <thead>
                  <tr><th>创建者</th><th>人数</th><th>状态</th><th className="right">操作</th></tr>
                </thead>
                <tbody>
                  {rooms === null && (
                    <tr><td colSpan={4} className="empty">正在加载房间…</td></tr>
                  )}
                  {rooms !== null && rooms.length === 0 && (
                    <tr><td colSpan={4} className="empty">暂无房间，创建一个房间等朋友加入吧</td></tr>
                  )}
                  {rooms?.map((r) => (
                    <tr key={r.id}>
                      <td><span className="avatar sm" aria-hidden="true">{r.ownerUsername.slice(0, 1).toUpperCase()}</span>{r.ownerUsername}</td>
                      <td>{r.playerCount}/{r.capacity}</td>
                      <td><span className={`badge ${r.status}`}>{r.status === 'waiting' ? '等待中' : '对局中'}</span></td>
                      <td className="right">
                        <button className="btn btn-small" disabled={busy} onClick={() => run(() => api.join(r.id))}>加入</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
