import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiFailure } from '../api';

export function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  const validate = () => {
    if (!username.trim()) return '请输入用户名';
    if (!password) return '请输入密码';
    return null;
  };

  const submit = async (kind: 'login' | 'register') => {
    const v = validate();
    if (v) {
      setMsg({ kind: 'error', text: v });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      if (kind === 'register') {
        await api.register(username, password);
        setMsg({ kind: 'ok', text: '注册成功，请登录' });
      } else {
        const { user } = await api.login(username, password);
        navigate(user.currentRoom ? `/room/${user.currentRoom.id}` : '/lobby', { replace: true });
      }
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof ApiFailure ? e.message : '网络异常，请稍后重试' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <section className="login-hero" aria-hidden="true">
        <div className="brand-mark big">D</div>
        <h2>DeonGame 对战游戏大厅</h2>
        <p>揭棋对弈 · 德州扑克 · 联机或与电脑对战</p>
        <div className="hero-pieces">
          <span className="piece red revealed">帅</span>
          <span className="piece hidden-piece black" />
          <span className="piece hidden-piece red" />
          <span className="piece black revealed">将</span>
        </div>
        <div className="hero-cards">
          <span className="card red">A<small>♥</small></span>
          <span className="card">K<small>♠</small></span>
        </div>
      </section>
      <section className="login-panel">
        <form
          className="login-card"
          onSubmit={(e) => {
            e.preventDefault();
            void submit('login');
          }}
          noValidate
        >
          <h1>登录 / 注册</h1>
          <p className="muted">新玩家填写用户名和密码后点击“注册”，然后登录。</p>
          <label className="field">
            <span>用户名</span>
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" maxLength={32} placeholder="1～32 个字符" />
          </label>
          <label className="field">
            <span>密码</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={128} />
          </label>
          {msg && (
            <div role="alert" className={`notice ${msg.kind === 'ok' ? 'notice-ok' : 'notice-error'}`}>
              {msg.text}
            </div>
          )}
          <div className="login-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>登录</button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void submit('register')}>注册</button>
          </div>
        </form>
      </section>
    </div>
  );
}
