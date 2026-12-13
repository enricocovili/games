import { useCallback, useEffect, useRef } from 'react';
import { ALPHABET, MAX_MISSES, type ImpiccatoAction, type ImpiccatoView } from '@enri-games/engine/src/games/impiccato';
import { useI18n } from '../../i18n';
import { sfx } from '../../lib/sfx';
import { ResultOverlay } from '../../ui/Chrome';
import type { MatchCtl } from '../match';
import { ART_HEIGHT, ART_WIDTH, gallowsPixels } from './art';
import './strings';
import './table.css';

export function ImpiccatoTable({ m }: { m: MatchCtl<ImpiccatoView, ImpiccatoAction> }) {
  const { t } = useI18n();
  const { view, act, myTurn, result } = m;
  const last = view?.guesses.at(-1);
  const guessCount = view?.guesses.length ?? 0;
  const previousCount = useRef(guessCount);

  useEffect(() => {
    if (last && !result && guessCount > previousCount.current) sfx(last.hit ? 'play' : 'back');
    previousCount.current = guessCount;
  }, [guessCount, last, result]);

  const guess = useCallback((letter: string) => {
    if (!view || !myTurn || view.guesses.some((g) => g.letter === letter)) return;
    act({ type: 'guess', letter });
  }, [view, myTurn, act]);

  useEffect(() => {
    if (!myTurn) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return;
      if (/^[A-Za-z]$/.test(event.key)) guess(event.key.toUpperCase());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guess, myTurn]);

  if (!view) return null;

  const turn = m.toAct[0];
  const turnText = myTurn
    ? (m.players.length === 1 ? t('imp.pick') : t('common.yourTurn'))
    : t('common.waiting', { name: m.players[turn]?.name ?? '' });
  const guesses = new Map(view.guesses.map((g) => [g.letter, g.hit]));
  const lastText = last ? t(last.hit ? 'imp.hit' : 'imp.miss', { letter: last.letter }) : '';
  const word = t('imp.word') + ' ' + view.slots.map((letter) => letter ?? t('imp.hidden')).join(', ');

  return (
    <div className="imp-game game-body">
      <div className="frame imp-board">
        <div className="imp-art" aria-hidden="true">
          {gallowsPixels(view.misses).map(([x, y, w, h, color], i) => (
            <span key={i} style={{
              left: `${100 * x / ART_WIDTH}%`, top: `${100 * y / ART_HEIGHT}%`,
              width: `${100 * w / ART_WIDTH}%`, height: `${100 * h / ART_HEIGHT}%`, background: color,
            }} />
          ))}
        </div>
        <div className="imp-clue">
          <span className="imp-clue__label">{t('imp.clue', { n: view.slots.length })}</span>
          <h2 className="yellow">{t(`imp.cat.${view.category}`)}</h2>
        </div>
        <div className="imp-misses">
          <span>{t('imp.misses', { n: view.misses, max: MAX_MISSES })}</span>
          <div className="imp-pips" aria-hidden="true">
            {Array.from({ length: MAX_MISSES }, (_, i) => <span key={i} className={i < view.misses ? 'imp-pip--used' : ''} />)}
          </div>
        </div>
        <div className="imp-word" role="img" aria-label={word}>
          {view.slots.map((letter, i) => (
            <span key={i} aria-hidden="true" className={letter ? 'imp-slot imp-slot--hit' : 'imp-slot'}>{letter}</span>
          ))}
        </div>
      </div>
      <div className="imp-controls">
        <div className="imp-status" role="status">
          {!result && <span className={myTurn ? 'yellow' : undefined}>{turnText}</span>}
          {last && <span className={last.hit ? 'imp-hit' : 'imp-miss'}>{lastText}</span>}
        </div>
        <div className="imp-keys" role="group" aria-label={t('imp.keys')}>
          {Array.from(ALPHABET, (letter) => {
            const hit = guesses.get(letter);
            const used = hit !== undefined;
            return (
              <button key={letter} type="button" className={`btn${used ? (hit ? ' imp-key--hit' : ' imp-key--miss') : ''}`}
                disabled={!myTurn} aria-disabled={used} aria-label={used ? t(hit ? 'imp.key.hit' : 'imp.key.miss', { letter }) : undefined}
                onClick={() => guess(letter)}>
                {letter}
              </button>
            );
          })}
        </div>
      </div>
      {result && view.answer && (
        <ResultOverlay outcome={result.coopWin ? (m.players.length === 1 ? 'win' : 'coopWin') : 'loss'}
          detail={t('imp.answer', { word: view.answer })} onAgain={m.canAgain === false ? undefined : m.again} />
      )}
    </div>
  );
}
