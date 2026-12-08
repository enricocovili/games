import { CSSProperties, useEffect, useRef, useState } from 'react';
import {
  fmtPts, handValue, isNatural, mattaValue, type SmAction, type SmView,
} from '@enri-games/engine/src/games/setteemezzo';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { useItalianDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import './strings';

type T = (k: string, vars?: Record<string, string | number>) => string;

/* ------------------------------------------------------------------ geometry
 * Two stages, like Color match: a wide oval (seats round an ellipse, me at the bottom) for desktops and
 * landscape, and a tall one (opponents in a grid on top) for portrait phones. Up to 8 seats on both.
 */

interface SeatBox { cx: number; top: number; w: number; cw: number }
interface Geo {
  tall: boolean; W: number; H: number;
  /** k = position relative to me (0 = me), n = seats. `ar` = card aspect ratio. */
  seat: (k: number, n: number, ar: number) => SeatBox;
  deck: { x: number; y: number; w: number };
  sum: { y: number; font: number; w: number };
  font: number; badgeH: number; rowH: number; gap: number;
}

const WIDE: Geo = (() => {
  const W = 1120, H = 600, CX = W / 2, CY = 290, RX = 440, RY = 205;
  const g: Geo = {
    tall: false, W, H, font: 21, badgeH: 24, rowH: 24, gap: 6,
    deck: { x: CX - 22, y: 198, w: 44 },
    sum: { y: 205, font: 23, w: 640 },
    seat: (k, n, ar) => {
      if (k === 0) {
        const cw = 72, ch = Math.round(cw * ar);
        return { cx: CX, top: H - 12 - seatHeight(g, ch), w: 320, cw };
      }
      const cw = 44, ch = Math.round(cw * ar);
      const th = Math.PI / 2 + (k * 2 * Math.PI) / n;
      const x = CX + RX * Math.cos(th), y = CY + RY * Math.sin(th);
      return { cx: x, top: y - g.badgeH - g.gap - ch / 2, w: 180, cw };
    },
  };
  return g;
})();

const TALL: Geo = (() => {
  const W = 400, H = 720, CX = W / 2;
  const g: Geo = {
    tall: true, W, H, font: 16, badgeH: 18, rowH: 19, gap: 4,
    deck: { x: CX - 20, y: 340, w: 40 },
    sum: { y: 340, font: 17, w: 360 },
    seat: (k, n, ar) => {
      if (k === 0) {
        const cw = 72, ch = Math.round(cw * ar);
        return { cx: CX, top: H - 10 - seatHeight(g, ch), w: 380, cw };
      }
      const c = n - 1;
      const cols = c <= 3 ? c : Math.ceil(c / 2);
      const rows = Math.ceil(c / cols);
      const i = k - 1, row = Math.floor(i / cols);
      const inRow = row < rows - 1 ? cols : c - cols * (rows - 1);
      const w = 388 / cols;
      const x0 = CX - (w * inRow) / 2;
      return { cx: x0 + (i % cols) * w + w / 2, top: 8 + row * 150, w: w - 6, cw: 40 };
    },
  };
  return g;
})();

function seatHeight(g: Geo, ch: number) {
  return g.badgeH + g.gap + ch + g.gap + g.rowH + 2 + g.rowH;
}

/** Pick the stage that ends up bigger on this screen (the felt then scales it to the exact space left). */
function useTall() {
  const calc = () => {
    if (typeof window === 'undefined') return false;
    const aw = Math.min(window.innerWidth, 1196) - 20, ah = window.innerHeight - 190;
    const fit = (g: Geo) => Math.min(1, aw / (g.W + 44), ah / (g.H + 44));
    return fit(TALL) > fit(WIDE) * 1.25;
  };
  const [tall, setTall] = useState(calc);
  useEffect(() => {
    const on = () => setTall(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return tall;
}

/* ------------------------------------------------------------------ bits */

function chipColor(n: number) {
  if (n >= 50) return '#FF3EA5';
  if (n >= 25) return '#1F9E4A';
  if (n >= 10) return '#3D6FB8';
  return '#D9A520';
}

function ChipIcon({ n, size = 12 }: { n: number; size?: number }) {
  return <span aria-hidden="true" style={{ display: 'inline-block', flex: 'none', width: size, height: size, background: chipColor(n), boxShadow: 'inset 0 0 0 3px rgba(0,0,0,0.45), 0 0 0 2px #000' }} />;
}

function Badge({ text, color, small }: { text: string; color: string; small?: boolean }) {
  return (
    <span className="anim-fade" style={{ fontFamily: 'var(--pix)', fontSize: small ? 8 : 9, lineHeight: small ? '8px' : '9px', padding: small ? '3px 4px' : '4px 6px', background: '#000', color, boxShadow: `0 0 0 2px ${color}`, whiteSpace: 'nowrap', textTransform: 'uppercase' }}>
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ table */

export function SetteemezzoTable({ m }: { m: MatchCtl<SmView, SmAction> }) {
  const { t } = useI18n();
  const [deck] = useItalianDeck();
  const tall = useTall();
  const g = tall ? TALL : WIDE;
  const v = m.view;
  const prev = useRef<SmView | null>(null);
  const lastBet = useRef(0);
  const [amount, setAmount] = useState(0);
  const legal = v && m.myTurn ? v.legal : null;
  const betting = !!legal && v!.phase === 'bet';
  const playing = !!legal && (v!.phase === 'play' || v!.phase === 'bank');
  const turnKey = v ? `${v.handNo}-${v.phase}-${v.turn}` : '';

  // sounds
  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      if (v.handNo !== p.handNo) {
        sfx('shuffle');
        sfx('deal', Array.from({ length: Math.min(8, v.n) }, (_, i) => 700 + i * 110));
      } else {
        if (v.stake.some((b, i) => b > p.stake[i])) sfx('chip');
        const drawn = v.cards.reduce((a, h) => a + h.length, 0) - p.cards.reduce((a, h) => a + h.length, 0);
        if (drawn > 0) sfx('deal');
        if (v.st.some((s, i) => s === 'bust' && p.st[i] !== 'bust')) sfx('back');
        if (v.phase === 'show' && p.phase !== 'show' && v.me >= 0 && (v.summary?.seats[v.me].delta ?? 0) > 0) sfx('coin');
      }
    } else if (v) {
      sfx('shuffle');
      sfx('deal', Array.from({ length: Math.min(8, v.n) }, (_, i) => 700 + i * 110));
    }
    prev.current = v;
  }, [m.tick, v]);

  // a new bet starts from the last amount I bet
  useEffect(() => {
    if (betting && legal) setAmount(Math.max(legal.minBet, Math.min(legal.maxBet, lastBet.current || legal.minBet * 2)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey, betting]);

  // keyboard shortcuts
  useEffect(() => {
    if (!legal) return;
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null;
      if ((tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA')) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (playing) {
        if ((k === 'c' || k === 'h') && legal.canCard) { e.preventDefault(); doAct({ t: 'card' }); }
        else if (k === 's') { e.preventDefault(); doAct({ t: 'stand' }); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!v) return null;
  const ar = aspect(deck, 'italian');
  const n = v.n;
  const base = v.me >= 0 ? v.me : 0;
  const name = (s: number) => (s === v.me ? t('common.you') : v.names[s]);
  const show = v.phase === 'show' || v.phase === 'over';
  const sum = v.summary;
  const mine = v.me >= 0 ? (v.cards[v.me] as string[]) : [];
  const myPts = mine.length ? handValue(mine) : 0;

  function doAct(a: SmAction) {
    if (!legal) return;
    if (a.t === 'bet') lastBet.current = a.amount;
    sfx(a.t === 'stand' ? 'move' : 'select');
    m.act(a);
  }
  const doBet = (x = amount) => {
    if (!legal) return;
    doAct({ t: 'bet', amount: Math.max(legal.minBet, Math.min(legal.maxBet, Math.round(x))) });
  };

  const els: JSX.Element[] = [];
  const dk = g.deck, dh = Math.round(dk.w * ar);
  const deckC = { x: dk.x + dk.w / 2, y: dk.y + dh / 2 };

  /* ---------- deck (put away at the end of the hand, the summary takes its place) */
  const layers = show ? 0 : v.deckCount > 0 ? Math.min(3, Math.ceil(v.deckCount / 10)) : 0;
  for (let i = 0; i < layers; i++) {
    els.push(<Card key={`dk${i}`} code={null} deck={deck} family="italian" w={dk.w} x={dk.x - i * 2} y={dk.y - i * 2} z={2 + i} />);
  }
  if (!layers && !show) els.push(<div key="dk-slot" className="slot" style={{ position: 'absolute', left: dk.x, top: dk.y, width: dk.w, height: dh, boxSizing: 'border-box', borderRadius: 4 }} />);
  if (!show) els.push(
    <span key="dk-n" className="pix" style={{ position: 'absolute', left: dk.x + dk.w / 2, top: dk.y + dh + 10, transform: 'translateX(-50%)', zIndex: 4, fontSize: g.tall ? 8 : 10, color: 'var(--grey)', whiteSpace: 'nowrap' }}>
      {t('sm.deck', { n: v.deckCount })}
    </span>,
  );

  /* ---------- seats */
  for (let s = 0; s < n; s++) {
    const k = (s - base + n) % n;
    const box = g.seat(k, n, ar);
    const me = s === v.me;
    const big = k === 0;
    const cw = box.cw, ch = Math.round(cw * ar);
    const out = v.st[s] === 'out';
    const banker = s === v.banker;
    const active = m.toAct.includes(s);
    const cards = v.cards[s];
    const known = cards.length > 0 && cards.every((c) => c !== null);
    const badgeY = box.top, cardsY = box.top + g.badgeH + g.gap, nameY = cardsY + ch + g.gap, chipsY = nameY + g.rowH + 2;
    const res = show && sum ? sum.seats[s] : null;
    const dim = out || v.st[s] === 'bust';

    // cards
    if (cards.length) {
      const maxStep = cw * (big ? 0.72 : 0.55);
      const step = cards.length > 1 ? Math.min(maxStep, (box.w - 8 - cw) / (cards.length - 1)) : 0;
      const span = cw + step * (cards.length - 1);
      const x0 = box.cx - span / 2;
      cards.forEach((c, i) => {
        const x = x0 + i * step;
        els.push(
          <Card key={`c${v.handNo}-${s}-${i}`} code={c} deck={deck} family="italian" w={cw} x={x} y={cardsY} z={(big ? 20 : 6) + i}
            dim={v.st[s] === 'bust'} selected={!!res && res.natural}
            from={{ dx: deckC.x - (x + cw / 2), dy: deckC.y - (cardsY + ch / 2) }} />,
        );
      });
    } else if (!out) {
      els.push(<div key={`slot${s}`} className="slot" style={{ position: 'absolute', left: box.cx - cw / 2, top: cardsY, width: cw, height: ch, boxSizing: 'border-box', borderRadius: 4, opacity: 0.5 }} />);
    }

    // badge row: bet chip + state / points
    const badges: JSX.Element[] = [];
    const stake = v.stake[s];
    // narrow portrait seats: the bet goes next to the chips and badges drop the words
    const narrow = g.tall && !big;
    const betEl = stake > 0 && !banker && (
      <span key="bet" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: g.font, lineHeight: `${g.badgeH}px`, color: '#F2F2F2', textShadow: '2px 2px 0 #000', whiteSpace: 'nowrap' }}>
        <ChipIcon n={stake} size={g.tall ? 10 : 12} />{stake}
      </span>
    );
    if (betEl && !narrow) badges.push(betEl);
    const visCards = cards.filter((c): c is string => c !== null);
    const ptsText = known ? fmtPts(handValue(visCards)) : visCards.length ? `${fmtPts(handValue(visCards))}+?` : '';
    if (res && res.pts !== null) {
      const nat = res.natural;
      badges.push(<Badge key="pts" small={g.tall} text={res.bust && !narrow ? `${t('sm.badge.bust')} ${fmtPts(res.pts)}` : `${fmtPts(res.pts)}${nat ? ' ★' : ''}`} color={res.bust ? 'var(--red)' : nat ? 'var(--yellow)' : '#F2F2F2'} />);
      if (res.delta !== 0) badges.push(<Badge key="d" small={g.tall} text={res.delta > 0 ? `+${res.delta}` : `−${-res.delta}`} color={res.delta > 0 ? 'var(--yellow)' : 'var(--grey)'} />);
    } else if (!out) {
      if (v.st[s] === 'bust') badges.push(<Badge key="st" small={g.tall} text={narrow && ptsText ? ptsText : `${t('sm.badge.bust')} ${ptsText}`} color="var(--red)" />);
      else if (v.st[s] === 'stand') badges.push(<Badge key="st" small={g.tall} text={narrow && ptsText ? ptsText : `${t('sm.badge.stand')} ${ptsText}`} color="var(--cyan)" />);
      else if (ptsText) badges.push(<Badge key="st" small={g.tall} text={ptsText} color={active ? 'var(--yellow)' : '#9CFFB5'} />);
      else if (active && v.phase === 'bet') badges.push(<Badge key="st" small={g.tall} text={t('sm.badge.betting')} color="var(--yellow)" />);
    }
    if (me && known && mattaValue(mine) !== null && !g.tall) badges.push(<Badge key="m" text={t('sm.matta', { v: fmtPts(mattaValue(mine)!) })} color="var(--magenta)" />);
    if (badges.length) {
      els.push(
        <div key={`bd${s}`} style={{ position: 'absolute', left: box.cx, top: badgeY, height: g.badgeH, transform: 'translateX(-50%)', zIndex: 30, display: 'flex', alignItems: 'center', gap: g.tall ? 6 : 10 }}>
          {badges}
        </div>,
      );
    }

    // name and chips
    const tagStyle: CSSProperties = { fontSize: g.font, lineHeight: `${g.rowH}px`, maxWidth: box.w - 4, overflow: 'hidden', textOverflow: 'ellipsis' };
    els.push(
      <div key={`nm${s}`} style={{ position: 'absolute', left: box.cx, top: nameY, transform: 'translateX(-50%)', zIndex: 31, display: 'flex', justifyContent: 'center', maxWidth: box.w, opacity: dim && !me ? 0.6 : 1 }}>
        <span className={`tag ${active ? 'tag--turn' : ''}`} style={{ ...tagStyle, ...(me ? { boxShadow: '0 0 0 2px var(--yellow)' } : {}) }}>
          {active ? '▶ ' : ''}{name(s)}
        </span>
      </div>,
    );
    els.push(
      <div key={`ch${s}`} style={{ position: 'absolute', left: box.cx, top: chipsY, transform: 'translateX(-50%)', zIndex: 31, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', opacity: out ? 0.6 : 1 }}>
        {banker && !out && <span className="pix" style={{ fontSize: g.tall ? 7 : 9, lineHeight: 1, padding: g.tall ? '3px 4px' : '4px 6px', background: 'var(--magenta)', color: '#000', boxShadow: '0 0 0 2px #000' }}>{t('sm.bank')}</span>}
        <span className="tag" style={{ fontSize: g.font - 2, lineHeight: `${g.rowH}px`, background: 'rgba(0,0,0,0.55)', color: out ? 'var(--grey)' : '#9CFFB5' }}>
          {out ? t('sm.out') : v.chips[s]}
        </span>
        {narrow && betEl}
      </div>,
    );
  }

  /* ---------- hand summary in the middle */
  const lines = v.phase === 'show' && sum ? summaryLines(v, t) : [];
  if (lines.length) {
    const sx = g.W / 2;
    els.push(
      <div key="sum" className="anim-fade" style={{ position: 'absolute', left: sx, top: g.sum.y, width: g.sum.w, transform: 'translateX(-50%)', zIndex: 40, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, textAlign: 'center' }}>
        {lines.map((l, i) => (
          <span key={i} className="tag" style={{ color: i === 0 ? 'var(--yellow)' : '#F2F2F2', fontSize: i === 0 ? g.sum.font + 1 : g.sum.font, lineHeight: `${g.sum.font + 4}px`, whiteSpace: 'normal' }}>{l}</span>
        ))}
      </div>,
    );
  }

  /* ---------- status */
  let status: string;
  if (legal && v.phase === 'bet') status = t('sm.st.bet', { pts: fmtPts(myPts), min: legal.minBet, max: legal.maxBet });
  else if (legal && v.phase === 'play') status = legal.canCard ? t('sm.st.play', { pts: fmtPts(myPts) }) : t('sm.st.noDeck', { pts: fmtPts(myPts) });
  else if (legal && v.phase === 'bank') status = legal.canCard ? t('sm.st.bank', { pts: fmtPts(myPts) }) : t('sm.st.noDeck', { pts: fmtPts(myPts) });
  else if (v.phase === 'bet' || v.phase === 'play') {
    status = t(v.phase === 'bet' ? 'sm.st.waitBet' : 'sm.st.waitPlay', { name: name(v.turn) });
    if (v.me >= 0 && v.st[v.me] === 'bust') status = `${t('sm.st.youBust', { n: v.stake[v.me] })} · ${status}`;
  } else if (v.phase === 'bank') status = t('sm.st.waitBank', { name: name(v.banker) });
  else if (v.phase === 'show') status = lines[0] ?? '';
  else status = t('sm.standings', { h: v.handNo });

  /* ---------- result */
  const res = m.result;
  let overlay = null;
  if (res && v.places) {
    const outcome = v.me < 0 ? 'draw' : res.winners.includes(v.me) ? (res.winners.length > 1 ? 'draw' : 'win') : 'loss';
    const order = v.places.map((p, s) => ({ p, s })).sort((a, b) => a.p - b.p || a.s - b.s);
    const detail = (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <span className="pix" style={{ fontSize: 11, color: 'var(--cyan)' }}>{t('sm.standings', { h: v.handNo })}</span>
        <ol style={{ margin: 0, padding: 0, listStyle: 'none', columns: n > 5 && !g.tall ? 2 : 1, columnGap: 40, fontSize: g.tall ? 20 : 24, textAlign: 'left' }}>
          {order.map(({ p, s }) => (
            <li key={s} style={{ color: s === v.me ? 'var(--yellow)' : '#F2F2F2', whiteSpace: 'nowrap' }}>
              {p}. {name(s)} · {t('sm.chips', { n: v.chips[s] })}
            </li>
          ))}
        </ol>
      </div>
    );
    overlay = <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />;
  }

  /* ---------- actions */
  const quick = legal && betting ? quickBets(legal.minBet, legal.maxBet) : [];
  const actions = legal && (
    <div role="group" className="game-actions" aria-label={t('common.yourTurn')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      {betting && (
        <>
          {legal.minBet < legal.maxBet && quick.map((q) => (
            <button key={q.key} type="button" className={`btn ${amount === q.x ? 'btn--sel' : ''}`} style={{ fontSize: 10, minHeight: 40, padding: '0 12px' }}
              onClick={() => { setAmount(q.x); sfx('move'); }}>
              {q.label ?? t(`sm.q.${q.key}`)}
            </button>
          ))}
          {legal.minBet < legal.maxBet && (
            <input type="range" min={legal.minBet} max={legal.maxBet} step={1} value={amount} aria-label={t('sm.amount')}
              onChange={(e) => setAmount(Number(e.target.value))}
              onKeyDown={(e) => { if (e.key === 'Enter') doBet(); }}
              style={{ width: 160, accentColor: '#FFD400' }} />
          )}
          <button type="button" className="btn btn--fill" onClick={() => doBet()} autoFocus>
            {t('sm.btn.bet', { n: amount })}
          </button>
        </>
      )}
      {playing && (
        <>
          <button type="button" className="btn btn--fill" disabled={!legal.canCard} onClick={() => doAct({ t: 'card' })} autoFocus={legal.canCard}>
            {t('sm.btn.card')}
          </button>
          <button type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => doAct({ t: 'stand' })} autoFocus={!legal.canCard}>
            {t('sm.btn.stand')}
          </button>
          {!g.tall && <span className="muted" style={{ fontSize: 20, marginLeft: 'auto' }}>{t('sm.keys.play')}</span>}
        </>
      )}
    </div>
  );

  const natural = v.me >= 0 && isNatural(mine) && v.phase !== 'show';
  return (
    <div className={`sm-root ${g.tall ? 'table--rect table--portrait' : ''}`} style={{ display: 'contents' }}>
      <Felt w={g.W} h={g.H} label={t('sm.table')}>
        {els}
        {natural && (
          <span key="nat" className="pix anim-fade" style={{ position: 'absolute', left: g.W / 2, top: g.seat(0, n, ar).top - (g.tall ? 22 : 30), transform: 'translateX(-50%) rotate(-3deg)', zIndex: 35, fontSize: g.tall ? 10 : 13, color: 'var(--yellow)', textShadow: '2px 2px 0 var(--magenta)' }}>
            {t('sm.badge.natural')}
          </span>
        )}
        {overlay}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <span className="muted" style={{ fontSize: 22 }}>{t('sm.hand', { h: v.handNo, n: v.hands })} · {t('sm.bankOf', { name: name(v.banker) })}</span>
      </div>
      {actions}
    </div>
  );
}

function quickBets(min: number, max: number) {
  const out: { key: string; x: number; label?: string }[] = [{ key: 'min', x: min }];
  for (const x of [10, 25]) if (x > min && x < max) out.push({ key: `q${x}`, x, label: String(x) });
  out.push({ key: 'max', x: max });
  return out;
}

function summaryLines(v: SmView, t: T): string[] {
  const sum = v.summary!;
  const b = sum.seats[v.banker];
  const lines: string[] = [];
  const anyStanding = sum.seats.some((o, i) => i !== v.banker && o.res !== null && !o.bust);
  if (!anyStanding) lines.push(t('sm.res.bankAll'));
  else if (sum.bankerBust) lines.push(t('sm.res.bankBust'));
  else if (b.natural) lines.push(t('sm.res.bankNat'));
  else lines.push(t('sm.res.bank', { pts: fmtPts(b.pts ?? 0) }));
  if (v.me >= 0) {
    const mine = sum.seats[v.me];
    if (v.me === v.banker) lines.push(t('sm.res.youBank', { d: mine.delta > 0 ? `+${mine.delta}` : mine.delta < 0 ? `−${-mine.delta}` : '0' }));
    else if (mine.res === 'win') lines.push(t(mine.natural ? 'sm.res.youWinNat' : 'sm.res.youWin', { n: mine.delta }));
    else if (mine.res === 'lose') lines.push(t('sm.res.youLose', { n: -mine.delta }));
  }
  if (sum.broke) lines.push(t('sm.res.broke'));
  return lines;
}
