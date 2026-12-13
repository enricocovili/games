import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ALPHABET, MAX_MISSES, MAX_WORD_LENGTH, normalizeWord, type ImpiccatoAction, type ImpiccatoView,
} from '@enri-games/engine/src/games/impiccato';
import { useI18n } from '../../i18n';
import { sfx } from '../../lib/sfx';
import { ResultOverlay } from '../../ui/Chrome';
import type { MatchCtl } from '../match';
import { ART_HEIGHT, ART_WIDTH, gallowsPixels } from './art';
import './strings';
import './table.css';

function WordForm({ choosing = false, disabled = false, submit }: {
  choosing?: boolean;
  disabled?: boolean;
  submit: (word: string) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState('');
  const word = normalizeWord(value);
  const label = t(choosing ? 'imp.secretWord' : 'imp.guessWord');
  return (
    <form className="imp-word-form" onSubmit={(event) => {
      event.preventDefault();
      if (!word || disabled) return;
      submit(word);
      setValue('');
    }}>
      <label className="sr-only" htmlFor={choosing ? 'imp-secret' : 'imp-solution'}>{label}</label>
      <input id={choosing ? 'imp-secret' : 'imp-solution'} className="term" value={value}
        onChange={(event) => setValue(event.target.value)} placeholder={label}
        type={choosing ? 'password' : 'text'} autoComplete={choosing ? 'new-password' : 'off'}
        autoCapitalize="characters" spellCheck={false} aria-describedby={choosing ? 'imp-word-format' : undefined}
        disabled={disabled} />
      <button className={choosing ? 'btn btn--fill' : 'btn'} disabled={disabled || !word}>
        {t(choosing ? 'imp.confirm' : 'imp.tryWord')}
      </button>
    </form>
  );
}

export function ImpiccatoTable({ m }: { m: MatchCtl<ImpiccatoView, ImpiccatoAction> }) {
  const { t } = useI18n();
  const { view, act, myTurn, result } = m;
  const last = view?.guesses.at(-1);
  const guessCount = view?.guesses.length ?? 0;
  const previousCount = useRef(guessCount);
  const guessing = view?.phase === 'guess' && myTurn;

  useEffect(() => {
    if (last && !result && guessCount > previousCount.current) sfx(last.hit ? 'play' : 'back');
    previousCount.current = guessCount;
  }, [guessCount, last, result]);

  const guess = useCallback((letter: string) => {
    if (!view || !guessing || view.guesses.some((g) => g.letter === letter)) return;
    act({ type: 'guess', letter });
  }, [view, guessing, act]);

  useEffect(() => {
    if (!guessing) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return;
      if (/^[A-Za-z]$/.test(event.key)) guess(event.key.toUpperCase());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guess, guessing]);

  if (!view) return null;

  const turn = m.toAct[0];
  const choosing = view.phase === 'choose';
  const setter = view.setter === null ? null : m.players[view.setter]?.name;
  const isSetter = view.setter === m.seat;
  const turnText = myTurn
    ? (m.players.length === 1 ? t('imp.pick') : t('common.yourTurn'))
    : t('common.waiting', { name: m.players[turn]?.name ?? '' });
  const guesses = new Map(view.guesses.map((g) => [g.letter, g.hit]));
  const lastText = last?.letter ? t(last.hit ? 'imp.hit' : 'imp.miss', { letter: last.letter })
    : last ? t(last.hit ? 'imp.wordHit' : 'imp.wordMiss') : '';
  const word = t('imp.word') + ' ' + view.slots.map((letter) => letter ?? t('imp.hidden')).join(', ');

  return (
    <div className="imp-game game-body">
      <div className={`frame imp-board${choosing ? ' imp-board--choose' : ''}`}>
        <div className="imp-art" aria-hidden="true">
          {gallowsPixels(view.misses).map(([x, y, w, h, color], i) => (
            <span key={i} style={{
              left: `${100 * x / ART_WIDTH}%`, top: `${100 * y / ART_HEIGHT}%`,
              width: `${100 * w / ART_WIDTH}%`, height: `${100 * h / ART_HEIGHT}%`, background: color,
            }} />
          ))}
        </div>
        {choosing ? (
          <div className="imp-choose">
            <h2 className="yellow">{t(isSetter ? 'imp.choose' : 'imp.choosing', { name: setter ?? '' })}</h2>
            {isSetter && myTurn && (
              <>
                <p id="imp-word-format">{t('imp.wordFormat', { max: MAX_WORD_LENGTH })}</p>
                <WordForm choosing submit={(word) => act({ type: 'chooseWord', word })} />
              </>
            )}
          </div>
        ) : (
          <>
            <div className="imp-clue">
              <span className="imp-clue__label">{t('imp.clue', { n: view.slots.length })}</span>
              <h2 className="yellow">{view.category ? t(`imp.cat.${view.category}`)
                : isSetter ? t('imp.yourWord') : t('imp.setBy', { name: setter ?? '' })}</h2>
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
          </>
        )}
      </div>
      {!choosing && <div className="imp-controls">
        <div className="imp-status" role="status">
          {!result && <span className={myTurn ? 'yellow' : undefined}>{turnText}</span>}
          {last && <span className={last.hit ? 'imp-hit' : 'imp-miss'}>{lastText}</span>}
        </div>
        {!isSetter && <div className="imp-keys" role="group" aria-label={t('imp.keys')}>
          {Array.from(ALPHABET, (letter) => {
            const hit = guesses.get(letter);
            const used = hit !== undefined;
            return (
              <button key={letter} type="button" className={`btn${used ? (hit ? ' imp-key--hit' : ' imp-key--miss') : ''}`}
                disabled={!guessing} aria-disabled={used} aria-label={used ? t(hit ? 'imp.key.hit' : 'imp.key.miss', { letter }) : undefined}
                onClick={() => guess(letter)}>
                {letter}
              </button>
            );
          })}
        </div>}
        {!isSetter && m.seat >= 0 && (
          <WordForm disabled={!guessing} submit={(word) => act({ type: 'guessWord', word })} />
        )}
      </div>}
      {result && view.answer && (
        <ResultOverlay outcome={result.winners.includes(m.seat) || (m.seat < 0 && view.solved) ? 'win' : 'loss'}
          heading={m.seat < 0 ? t(view.solved ? 'imp.solved' : 'imp.exhausted') : undefined}
          detail={t('imp.answer', { word: view.answer })} onAgain={m.canAgain === false ? undefined : m.again}
          againLabel={view.setter === null ? undefined : t('imp.nextRound')} />
      )}
    </div>
  );
}
