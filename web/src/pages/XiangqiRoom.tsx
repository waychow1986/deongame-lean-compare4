import { useMemo, useState } from 'react';
import type { Side, XiangqiBoardCell } from '../../../shared/types';
import { allLegalMoves, boardFromPublic, posToIdx, idxToPos } from '../../../server/engine/xiangqi/index.js';
import { api } from '../api';
import { glyph, pieceName, sideName } from '../pieces';
import type { RoomProps } from './RoomPage';

const COLS = 'abcdefghi';
const REASONS: Record<string, string> = {
  checkmate: '将死', stalemate: '困毙', resign: '认输', left: '离开房间', repetition: '同一局面出现三次', move_limit: '走满 300 步', opponent_left: '对方离开',
};

function cellLabel(pos: string, c: XiangqiBoardCell | undefined): string {
  if (!c) return `${pos} 空`;
  if (c.hidden) return `${pos} ${sideName(c.side)}暗子`;
  return `${pos} ${pieceName(c.side, c.type!)}`;
}

function BoardLines() {
  // 900×1000 的坐标系：交叉点位于 (50 + 100c, 50 + 100r)
  const lines: React.ReactNode[] = [];
  for (let r = 0; r < 10; r++) lines.push(<line key={`h${r}`} x1={50} y1={50 + r * 100} x2={850} y2={50 + r * 100} />);
  for (let c = 0; c < 9; c++) {
    if (c === 0 || c === 8) lines.push(<line key={`v${c}`} x1={50 + c * 100} y1={50} x2={50 + c * 100} y2={950} />);
    else {
      lines.push(<line key={`vt${c}`} x1={50 + c * 100} y1={50} x2={50 + c * 100} y2={450} />);
      lines.push(<line key={`vb${c}`} x1={50 + c * 100} y1={550} x2={50 + c * 100} y2={950} />);
    }
  }
  return (
    <svg className="board-lines" viewBox="0 0 900 1000" aria-hidden="true">
      <rect x="50" y="50" width="800" height="900" className="board-frame" />
      <g className="grid-lines">
        {lines}
        <line x1="350" y1="50" x2="550" y2="250" />
        <line x1="550" y1="50" x2="350" y2="250" />
        <line x1="350" y1="750" x2="550" y2="950" />
        <line x1="550" y1="750" x2="350" y2="950" />
      </g>
      <text x="250" y="515" className="river">楚 河</text>
      <text x="650" y="515" className="river">汉 界</text>
    </svg>
  );
}

export function XiangqiRoom({ room, me, act, error, backToLobby }: RoomProps) {
  const xq = room.xiangqi!;
  const [selected, setSelected] = useState<string | null>(null);
  const mySide = xq.mySide;
  const flip = mySide === 'black';
  const byPos = useMemo(() => new Map(xq.board.map((c) => [c.pos, c])), [xq.board]);
  const playing = room.status === 'playing' && !xq.result;
  const myTurn = playing && xq.turn === mySide && !xq.aiThinking;

  const targets = useMemo(() => {
    if (!selected || !myTurn) return new Set<string>();
    const pb = new Array(90).fill(null);
    for (const c of xq.board) pb[posToIdx(c.pos)] = { side: c.side, hidden: c.hidden, type: c.type, originType: c.hidden ? c.positionType! : c.type! };
    const from = posToIdx(selected);
    return new Set(allLegalMoves(boardFromPublic(pb), mySide).filter(([f]) => f === from).map(([, t]) => idxToPos(t)));
  }, [selected, myTurn, xq.board, mySide]);

  const click = async (pos: string) => {
    if (!myTurn) return;
    const c = byPos.get(pos);
    if (c && c.side === mySide) {
      setSelected(selected === pos ? null : pos);
      return;
    }
    if (!selected) return;
    const from = selected;
    setSelected(null);
    await act(() => api.move(room.id, from, pos));
  };

  const rows = flip ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [9, 8, 7, 6, 5, 4, 3, 2, 1, 0];
  const cols = flip ? [8, 7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const opp: Side = mySide === 'red' ? 'black' : 'red';
  const oppPlayer = xq.players.find((p) => p.side === opp)!;
  const mePlayer = xq.players.find((p) => p.side === mySide)!;
  const last = xq.lastMove;

  const statusParts: string[] = [`你执${sideName(mySide)}`];
  if (room.status === 'waiting') statusParts.push('等待对手加入');
  else if (!xq.result) {
    statusParts.push(`轮到${sideName(xq.turn)}`);
    if (xq.inCheck) statusParts.push('将军');
  } else statusParts.push('对局已结束');
  if (room.mode === 'pvp' && oppPlayer.username && !oppPlayer.connected && !xq.result) statusParts.push('对手已断线');

  const result = xq.result;
  let resultTitle = '';
  let myDelta = '';
  if (result) {
    resultTitle = result.outcome === 'red_win' ? '红方胜' : result.outcome === 'black_win' ? '黑方胜' : result.outcome === 'draw' ? '和棋' : '对局作废';
    const d = result.ratingChanges[mySide];
    myDelta = d === null || d === 0 ? '积分不变' : d > 0 ? `积分 +${d}` : `积分 ${d}`;
  }
  const iWon = result && ((result.outcome === 'red_win' && mySide === 'red') || (result.outcome === 'black_win' && mySide === 'black'));

  const leave = () => act(() => api.leave(room.id)).then((ok) => { if (ok && room.status === 'waiting') backToLobby(); });
  const goLobby = async () => {
    if (room.me.seat !== null) await api.leave(room.id).catch(() => undefined);
    backToLobby();
  };

  const capturedOf = (side: Side) => xq.captured.filter((c) => c.side === side);

  return (
    <div className="xq-layout">
      <section className="xq-board-wrap">
        <div className={`player-strip ${xq.turn === opp && playing ? 'turn' : ''}`}>
          <span className={`piece mini ${opp} revealed`} aria-hidden="true">{glyph(opp, 'king')}</span>
          <strong>{oppPlayer.username ?? '等待对手…'}</strong>
          {oppPlayer.isAi && <span className="tag">电脑</span>}
          <span className="muted small">{sideName(opp)}</span>
          {oppPlayer.username && !oppPlayer.isAi && !oppPlayer.connected && <span className="tag warn">已断线</span>}
        </div>
        <div className="board" role="grid" aria-label="棋盘">
          <BoardLines />
          <div className="board-cells">
            {rows.map((r) => (
              <div role="row" key={r} className="board-row">
                {cols.map((c) => {
                  const pos = COLS[c] + r;
                  const cell = byPos.get(pos);
                  const isSel = selected === pos;
                  const isTarget = targets.has(pos);
                  const isLast = last && (last.from === pos || last.to === pos);
                  return (
                    <div
                      key={pos}
                      role="gridcell"
                      aria-label={cellLabel(pos, cell)}
                      aria-selected={isSel}
                      className={`pt ${isTarget ? 'target' : ''} ${isLast ? 'last' : ''} ${myTurn ? 'clickable' : ''}`}
                      onClick={() => void click(pos)}
                    >
                      {cell && (
                        <span className={`piece ${cell.side} ${cell.hidden ? 'hidden-piece' : 'revealed'} ${isSel ? 'selected' : ''}`} aria-hidden="true">
                          {cell.hidden ? '' : glyph(cell.side, cell.type!)}
                        </span>
                      )}
                      {!cell && isTarget && <span className="dot" aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <div className={`player-strip ${xq.turn === mySide && playing ? 'turn' : ''}`}>
          <span className={`piece mini ${mySide} revealed`} aria-hidden="true">{glyph(mySide, 'king')}</span>
          <strong>{mePlayer.username ?? me.username}</strong>
          <span className="tag me">我</span>
          <span className="muted small">{sideName(mySide)}</span>
        </div>
      </section>
      <aside className="xq-side">
        <div className="card">
          <div className="room-title">
            <h1>{room.mode === 'ai' ? '人机对战 · 揭棋' : '联机对战 · 揭棋'}</h1>
            <span className="muted small">房主 {room.ownerUsername}</span>
          </div>
          <div role="status" aria-label="对局状态" className={`status-box ${xq.inCheck ? 'check' : ''}`}>
            {statusParts.map((p) => <span key={p} className="status-part">{p}</span>)}
          </div>
          <div className="muted small">已走 {xq.plyCount} 步 · 300 步判和</div>
          {last && (
            <div className="last-move small">
              上一步：{sideName(last.side)} {last.from} → {last.to}
              {last.revealed && <>，翻开为「{glyph(last.side, last.revealed)}」</>}
              {last.captured && <>，吃掉「{glyph(last.side === 'red' ? 'black' : 'red', last.captured)}」</>}
            </div>
          )}
          {error && <div role="alert" className="notice notice-error">{error}</div>}
          <div className="row-gap actions">
            {playing && <button className="btn btn-danger" onClick={() => void act(() => api.resign(room.id))}>认输</button>}
            {!result && <button className="btn btn-ghost" onClick={() => void leave()}>离开房间</button>}
          </div>
        </div>
        <section className="card" aria-label="被吃棋子">
          <h2>被吃棋子</h2>
          {(['red', 'black'] as Side[]).map((side) => (
            <div key={side} className="captured-row">
              <span className="muted small">{sideName(side)}</span>
              <ul>
                {capturedOf(side).length === 0 && <li className="muted small none" aria-hidden="true">无</li>}
                {capturedOf(side).map((c, i) => (
                  <li key={i} aria-label={pieceName(c.side, c.type)} title={c.wasHidden ? '被吃时为暗子' : undefined}>
                    <span className={`piece mini ${c.side} revealed ${c.wasHidden ? 'was-hidden' : ''}`} aria-hidden="true">{glyph(c.side, c.type)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
        <section className="card rules small">
          <h2>规则提示</h2>
          <ul>
            <li>暗子第一步按所在位置的棋子走法走，走后翻开。</li>
            <li>翻开后按真实身份走，相（象）、仕（士）可以过河。</li>
            <li>点选己方棋子，圆点标出可走位置。</li>
          </ul>
        </section>
      </aside>
      {result && (
        <div className="modal-backdrop">
          <div role="dialog" aria-modal="true" aria-label="对局结果" className="modal">
            <div className={`result-badge ${result.outcome === 'draw' || result.outcome === 'void' ? 'neutral' : iWon ? 'win' : 'lose'}`}>
              {result.outcome === 'draw' || result.outcome === 'void' ? '—' : iWon ? '胜' : '负'}
            </div>
            <h2>{resultTitle}</h2>
            <p>原因：{REASONS[result.reason]}</p>
            <p className={`delta ${myDelta.includes('+') ? 'pos' : myDelta.includes('-') ? 'neg' : ''}`}>{myDelta}</p>
            <button className="btn btn-primary" onClick={() => void goLobby()}>返回大厅</button>
          </div>
        </div>
      )}
    </div>
  );
}
