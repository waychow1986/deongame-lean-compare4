import { Link } from 'react-router-dom';
import type { Me } from '../../../shared/types';

export function TopBar({ me }: { me: Me }) {
  return (
    <header className="topbar">
      <Link to="/lobby" className="brand">
        <span className="brand-mark">D</span>
        <span>DeonGame</span>
      </Link>
      <div className="topbar-user" aria-hidden="true">
        <span className="avatar">{me.username.slice(0, 1).toUpperCase()}</span>
        <span className="topbar-name">{me.username}</span>
        <span className="pill">积分 {me.xiangqiRating}</span>
        <span className={`pill ${me.chips < 0 ? 'neg' : ''}`}>筹码 {me.chips}</span>
      </div>
    </header>
  );
}
