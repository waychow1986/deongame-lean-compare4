import { useEffect, useState } from 'react';
import type { PokerSeatView } from '../../../shared/types';
import { api } from '../api';
import { cardName, HAND_NAMES, isRedSuit, rankText, suitGlyph } from '../pieces';
import type { RoomProps } from './RoomPage';

const PHASES: Record<string, string> = {
  idle: '等待开始', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌', settled: '本手结束',
};
const STATUS: Record<string, string> = { folded: '已弃牌', allin: '全下', left: '已离开', waiting: '等待下一手' };

function Card({ c }: { c: string | null }) {
  if (!c) return <li aria-label="背面" className="pcard back" />;
  return (
    <li aria-label={cardName(c)} className={`pcard ${isRedSuit(c) ? 'red' : ''}`}>
      <span aria-hidden="true" className="rank">{rankText(c[0])}</span>
      <span aria-hidden="true" className="suit">{suitGlyph(c)}</span>
    </li>
  );
}

function seatLabel(s: PokerSeatView) {
  return s.isBot ? `座位 ${s.seat} ${s.username}（电脑）` : `座位 ${s.seat} ${s.username}`;
}

export function PokerRoom({ room, act, error, backToLobby }: RoomProps) {
  const pk = room.poker!;
  const mySeat = room.me.seat;
  const me = pk.seats.find((s) => s.seat === mySeat) ?? null;
  const opt = pk.myOptions;
  const inHand = ['preflop', 'flop', 'turn', 'river'].includes(pk.phase);
  const amOwner = !!me?.isOwner;
  const [raiseTo, setRaiseTo] = useState<number>(opt?.minRaiseTo ?? 40);
  useEffect(() => {
    if (opt) setRaiseTo(opt.minRaiseTo);
  }, [opt?.minRaiseTo, pk.handNo, pk.phase]);

  const toActName = pk.toActSeat !== null ? pk.seats.find((s) => s.seat === pk.toActSeat)?.username : null;
  const potTotal = pk.pots.reduce((a, p) => a + p.amount, 0);
  // 以自己为底部中心，按座位顺序把入座者均匀分布在桌边
  const order = pk.seats.map((s) => s.seat);
  const startIdx = Math.max(0, order.findIndex((x) => x === mySeat));
  const rotated = [...order.slice(startIdx), ...order.slice(0, startIdx)];
  const pos = (seat: number) => Math.round((rotated.indexOf(seat) * 9) / Math.max(rotated.length, 1)) % 9;
  const nameOf = (seat: number) => pk.seats.find((s) => s.seat === seat)?.username ?? `座位 ${seat}`;
  const leave = async () => {
    const ok = await act(() => api.leave(room.id));
    if (ok) backToLobby();
  };

  return (
    <div className="pk-layout">
      <section className="pk-table-wrap">
        <div className="pk-table">
          <div className="felt">
            <div className="table-center">
              <div role="status" aria-label="底池" className="pot">
                {inHand ? (
                  pk.pots.length > 1 ? (
                    pk.pots.map((p, i) => <span key={i} className="pot-chip">{i === 0 ? '主池' : `边池 ${i}`} {p.amount}</span>)
                  ) : (
                    <span className="pot-chip">底池 {potTotal}</span>
                  )
                ) : (
                  <span className="pot-chip muted">底池 0</span>
                )}
              </div>
              <ul aria-label="公共牌" className="community">
                {pk.community.map((c) => <Card key={c} c={c} />)}
                {Array.from({ length: 5 - pk.community.length }).map((_, i) => <li key={`e${i}`} className="pcard slot" aria-hidden="true" />)}
              </ul>
              <div className="blinds muted small">盲注 {pk.smallBlind}/{pk.bigBlind} · 每手上限 {pk.handCap}</div>
            </div>
          </div>
          {pk.seats.map((s) => {
            const tags: string[] = [];
            if (pk.dealerSeat === s.seat && pk.handNo > 0) tags.push('庄');
            if (inHand && pk.smallBlindSeat === s.seat) tags.push('小盲');
            if (inHand && pk.bigBlindSeat === s.seat) tags.push('大盲');
            const status = STATUS[s.status];
            const hole = s.holeCards ?? (inHand && s.status !== 'waiting' && s.status !== 'folded' && s.status !== 'left' ? [null, null] : []);
            return (
              <div
                key={s.seat}
                role="group"
                aria-label={seatLabel(s)}
                className={`seat p${pos(s.seat)} ${pk.toActSeat === s.seat ? 'acting' : ''} ${s.status === 'folded' || s.status === 'left' ? 'dim' : ''} ${s.seat === mySeat ? 'mine' : ''}`}
              >
                <div className="seat-cards">
                  {s.seat !== mySeat && hole.length > 0 && (
                    <ul className="mini-cards">{hole.map((c, i) => <Card key={i} c={c} />)}</ul>
                  )}
                </div>
                <div className="seat-box">
                  <span className={`avatar ${s.isBot ? 'bot' : ''}`} aria-hidden="true">{s.isBot ? '🤖' : s.username.slice(0, 1).toUpperCase()}</span>
                  <div className="seat-info">
                    <div className="seat-name">{s.username}</div>
                    {(s.isBot || s.isOwner) && (
                      <div className="seat-roles">
                        {s.isBot && <span className="tag bot">电脑</span>}
                        {s.isOwner && <span className="tag">房主</span>}
                      </div>
                    )}
                    <div className={`seat-chips ${s.chips < 0 ? 'neg' : ''}`}>筹码 {s.chips}</div>
                  </div>
                </div>
                <div className="seat-tags">
                  {tags.map((t) => <span key={t} className={`tag ${t === '庄' ? 'dealer' : 'blind'}`}>{t}</span>)}
                  {status && <span className="tag warn">{status}</span>}
                  {!s.connected && <span className="tag warn">已断线</span>}
                </div>
                {inHand && s.committedThisHand > 0 && <div className="seat-bet">本手投入 {s.committedThisHand}</div>}
                {s.isBot && amOwner && !inHand && (
                  <button className="btn btn-tiny" onClick={() => void act(() => api.removeBot(room.id, s.seat))}>移除电脑</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="action-bar">
          <div className="my-hand">
            <span className="muted small">我的底牌</span>
            <ul aria-label="我的底牌" className="hand">
              {(me?.holeCards ?? []).map((c) => <Card key={c} c={c} />)}
              {!me?.holeCards && <li className="muted small none" aria-hidden="true">{me?.status === 'waiting' ? '下一手开始发牌' : '暂无'}</li>}
            </ul>
          </div>
          <div className="actions-area">
            {opt ? (
              <div className="row-gap wrap">
                <button className="btn btn-danger" onClick={() => void act(() => api.pokerAction(room.id, 'fold'))}>弃牌</button>
                {opt.canCheck && <button className="btn btn-ghost" onClick={() => void act(() => api.pokerAction(room.id, 'check'))}>过牌</button>}
                {opt.canCall && <button className="btn btn-primary" onClick={() => void act(() => api.pokerAction(room.id, 'call'))}>跟注 {opt.callAmount}</button>}
                {opt.canRaise && (
                  <span className="raise-box">
                    <label>
                      <span className="small muted">加注到</span>
                      <input
                        type="number"
                        aria-label="加注到"
                        min={opt.minRaiseTo}
                        max={opt.maxRaiseTo}
                        step={10}
                        value={raiseTo}
                        onChange={(e) => setRaiseTo(Number(e.target.value))}
                      />
                    </label>
                    <button className="btn btn-accent" onClick={() => void act(() => api.pokerAction(room.id, 'raise', raiseTo))}>加注</button>
                  </span>
                )}
                {opt.canAllIn && <button className="btn btn-warn" onClick={() => void act(() => api.pokerAction(room.id, 'allin'))}>全下</button>}
              </div>
            ) : (
              <div className="muted">{inHand ? (toActName ? `等待 ${toActName} 行动…` : '') : pk.seats.length < 2 ? '至少需要 2 名玩家，可添加电脑补位' : '准备好后点击“开始下一手”'}</div>
            )}
          </div>
        </div>
      </section>
      <aside className="pk-side">
        <div className="card">
          <div className="room-title">
            <h1>德州扑克</h1>
            <span className="muted small">房主 {room.ownerUsername} · {pk.seats.length}/9 人</span>
          </div>
          <div role="status" aria-label="牌局状态" className="status-box">
            <span className="status-part">第 {Math.max(pk.handNo, 1)} 手 · {PHASES[pk.phase]}</span>
            {inHand && toActName && <span className="status-part">轮到 {toActName}</span>}
          </div>
          {error && <div role="alert" className="notice notice-error">{error}</div>}
          <div className="row-gap wrap actions">
            {!inHand && me && me.status !== 'left' && (
              <button className="btn btn-primary" onClick={() => void act(() => api.pokerStart(room.id))}>开始下一手</button>
            )}
            {amOwner && !inHand && <button className="btn btn-ghost" onClick={() => void act(() => api.addBot(room.id))}>添加电脑</button>}
            <button className="btn btn-ghost" onClick={() => void leave()}>离开房间</button>
          </div>
        </div>
        <section className="card" aria-label="本手结果">
          <h2>本手结果</h2>
          {!pk.lastResult && <p className="muted small">本手结束后在这里显示底池分配与输赢。</p>}
          {pk.lastResult && (
            <div className="result-list">
              <div className="muted small">第 {pk.lastResult.handNo} 手</div>
              {pk.lastResult.pots.map((p, i) => (
                <div key={i} className="result-pot">
                  {pk.lastResult!.pots.length > 1 ? (i === 0 ? '主池' : `边池 ${i}`) : '底池'} {p.amount}：
                  赢家 {p.winnerSeats.map(nameOf).join('、')}
                  {p.handName && <>（{HAND_NAMES[p.handName]}）</>}
                </div>
              ))}
              {pk.lastResult.showdown.length > 0 && (
                <ul className="showdown">
                  {pk.lastResult.showdown.map((s) => (
                    <li key={s.seat}>
                      <span>{nameOf(s.seat)}</span>
                      <span className="inline-cards">{s.holeCards.map((c) => <span key={c} className={isRedSuit(c) ? 'red' : ''}>{rankText(c[0])}{suitGlyph(c)}</span>)}</span>
                      <span className="muted">{HAND_NAMES[s.handName]}</span>
                    </li>
                  ))}
                </ul>
              )}
              <ul className="deltas">
                {pk.lastResult.deltas.map((d) => (
                  <li key={d.seat}>
                    <span>{d.username}</span>
                    <span className={d.delta > 0 ? 'pos' : d.delta < 0 ? 'neg' : ''}>{d.delta > 0 ? `+${d.delta}` : d.delta}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
