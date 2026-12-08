import { CSSProperties, useEffect, useState } from 'react';
import { EMOTES } from '@enri-games/engine';
import { useI18n } from '../i18n';
import { useRoom } from '../net/useRoom';
import { findGame, gameName } from '../catalogue';
import { WEB_GAMES, useGameModule } from '../games';
import { GameHeader } from '../ui/Chrome';
import { usePref, K } from '../lib/prefs';
import { sfx } from '../lib/sfx';
import { Link } from '../lib/router';

export function Room({ code }: { code: string }) {
  const { t, lang } = useI18n();
  const qs = new URLSearchParams(location.search);
  const create = code === 'new' ? { game: qs.get('game') ?? '', count: Number(qs.get('n')) || undefined } : undefined;
  const { conn, room, you, error, send, match, emotes } = useRoom(code, create);
  const [myName, setMyName] = usePref(K.name, '');
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (conn === 'open') send({ t: 'name', name: myName || 'Player' }); }, [myName, conn]); // eslint-disable-line react-hooks/exhaustive-deps
  const gameId = room?.game ?? create?.game;
  const mod = useGameModule(gameId && WEB_GAMES[gameId] ? gameId : undefined);

  if (error === 'notFound' && !room) {
    return (
      <div className="page">
        <GameHeader title={t('room.notFound')} />
        <p className="muted">{code}</p>
        <div><Link to="/" className="btn btn--fill btn--big">{t('common.menuPlain')}</Link></div>
      </div>
    );
  }
  const g = room ? findGame(room.game) : create ? findGame(create.game) : undefined;
  const web = g ? WEB_GAMES[g.id] : undefined;
  const title = g ? gameName(g, lang) : t('room.connecting');
  const link = room ? `${location.origin}/r/${room.code}` : '';
  const connBadge = conn !== 'open' && <span className="tag" style={{ color: 'var(--red)' }}>{conn === 'lost' ? t('room.lost') : t('room.connecting')}</span>;

  if (room?.started && match && web && mod) {
    return (
      <div className="page page--game">
        <GameHeader title={title} subtitle={<>{t('room.title', { code: room.code })} {you === null && `· ${t('room.spectating')}`}</>} italian={web.italian} rulesFor={g!.id}
          extra={<>{connBadge}{room.isHost && match.result && <button type="button" className="btn" onClick={() => send({ t: 'lobby' })}>{t('room.backToRoom')}</button>}</>} />
        <div className="game-body">
          <mod.Table m={match} />
          <EmoteFeed emotes={emotes} names={room.seats.map((s) => s?.name ?? '')} />
        </div>
        {you !== null && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} aria-label="Emotes">
            {EMOTES.map((e) => <button key={e} type="button" className="btn" style={{ fontSize: 18 }} onClick={() => { match.emote?.(e); sfx('move'); }}>{e}</button>)}
          </div>
        )}
        {match.error && <p role="alert" className="muted">{match.error}</p>}
        {!room.isHost && match.result && <p className="muted">{t('room.waitHost')}</p>}
      </div>
    );
  }

  const filled = room ? room.seats.filter(Boolean).length : 0;
  return (
    <div className="page">
      <GameHeader title={title} subtitle={room ? t('room.title', { code: room.code }) : ''} italian={web?.italian} rulesFor={g?.id} extra={connBadge} />
      {room && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, alignItems: 'flex-start' }}>
          <section className="frame" style={{ ['--accent' as string]: 'var(--magenta)', flex: '1 1 480px', padding: 20, display: 'flex', flexDirection: 'column', gap: 8 } as CSSProperties}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
              <span className="pix" style={{ fontSize: 12, color: 'var(--cyan)' }}>{t('setup.players')}</span>
              {room.counts.map((n) => (
                <button key={n} type="button" className={`btn ${n === room.count ? 'btn--sel' : ''}`} disabled={!room.isHost} aria-pressed={n === room.count}
                  style={{ minWidth: 44, justifyContent: 'center' }} onClick={() => { send({ t: 'count', n }); sfx('move'); }}>{n}</button>
              ))}
            </div>
            {room.seats.map((s, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: '0 12px', background: i === you ? 'var(--yellow)' : 'transparent', color: i === you ? '#000' : undefined }}>
                <span className="pix" style={{ fontSize: 11, width: 90 }}>{t('room.seat', { n: i + 1 })}</span>
                <span style={{ flex: 1 }}>
                  {s ? <>{s.name}{s.bot && <span className="muted"> · {t('common.bot')}</span>}{i === room.hostSeat && <span className="muted"> · {t('room.host')}</span>}{!s.connected && <span style={{ color: 'var(--red)' }}> · {t('room.offline')}</span>}</>
                    : <span className="muted">{t('room.empty')}</span>}
                </span>
                {!s && <button type="button" className="btn" onClick={() => { send({ t: 'seat', seat: i }); sfx('move'); }}>{t('room.sit')}</button>}
                {!s && room.isHost && <button type="button" className="btn" onClick={() => { send({ t: 'bot', seat: i, on: true }); sfx('move'); }}>{t('room.addBot')}</button>}
                {s && room.isHost && i !== you && <button type="button" className="btn" style={i === you ? undefined : { ['--c' as string]: 'var(--grey)' } as CSSProperties} onClick={() => { send({ t: 'bot', seat: i, on: false }); sfx('back'); }}>{t('room.remove')}</button>}
              </div>
            ))}
            <div style={{ marginTop: 16, display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              {room.isHost
                ? <button type="button" className="btn btn--fill btn--big" onClick={() => { sfx('coin'); send({ t: 'start' }); }}>{t('room.start')}</button>
                : <span className="muted">{t('room.waitHost')}</span>}
              {room.isHost && filled < room.count && <span className="muted" style={{ fontSize: 22 }}>+ {room.count - filled} {t('common.bot')}</span>}
            </div>
          </section>
          <section style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 16, paddingTop: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="pix" style={{ fontSize: 12, color: 'var(--cyan)' }}>{t('setup.name')}</span>
              <input className="term" value={myName} maxLength={16} onChange={(e) => { setMyName(e.target.value); sfx('type'); }} />
            </label>
            <span className="pix" style={{ fontSize: 12, color: 'var(--cyan)' }}>{t('room.share')}</span>
            <div className="pix yellow" style={{ fontSize: 28, letterSpacing: 6 }}>{room.code}</div>
            <code style={{ fontSize: 22, wordBreak: 'break-all' }}>{link}</code>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <button type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' } as CSSProperties} onClick={async () => {
                try { await navigator.clipboard.writeText(link); setCopied(true); sfx('select'); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ }
              }}>{copied ? t('room.copied') : t('room.copy')}</button>
              {'share' in navigator && <button type="button" className="btn" onClick={() => navigator.share({ title, url: link }).catch(() => {})}>↗</button>}
            </div>
          </section>
        </div>
      )}
      {error && error !== 'notFound' && <p role="alert" className="muted">{error}</p>}
    </div>
  );
}

function EmoteFeed({ emotes, names }: { emotes: { seat: number; e: string; at: number }[]; names: string[] }) {
  const [, force] = useState(0);
  const live = emotes.filter((x) => Date.now() - x.at < 4000).slice(-4);
  // Re-render only to expire visible emotes, instead of ticking every second for the whole game.
  const next = live.length ? Math.min(...live.map((x) => x.at)) + 4000 - Date.now() : null;
  useEffect(() => {
    if (next === null) return;
    const id = setTimeout(() => force((x) => x + 1), Math.max(50, next));
    return () => clearTimeout(id);
  }, [next, emotes]);
  return (
    <div aria-live="polite" style={{ position: 'absolute', right: 24, top: 24, display: 'flex', flexDirection: 'column', gap: 6, zIndex: 60, pointerEvents: 'none' }}>
      {live.map((x) => <span key={x.at + x.e} className="tag anim-fade" style={{ fontSize: 26 }}>{names[x.seat]} {x.e}</span>)}
    </div>
  );
}
