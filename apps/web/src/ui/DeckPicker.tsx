import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { italianDecks, useItalianDeck, DECK_STYLE } from '../cards/decks';
import { Card } from './Card';
import { sfx } from '../lib/sfx';

const PREVIEW = ['c1', 'd3', 's10'];

export function DeckPicker() {
  const { t, lang } = useI18n();
  const [deck, , setDeck] = useItalianDeck();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const decks = italianDecks();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') setOpen(false); return; }
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);

  if (decks.length < 2) return null;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className="btn" aria-expanded={open} aria-controls="deck-picker" onClick={() => { setOpen(!open); sfx('move'); }}>
        {t('common.cards', { deck: deck?.name ?? '' })} ▼
      </button>
      {open && (
        <div id="deck-picker" role="radiogroup" aria-label={t('common.cardStyle')} className="popover">
          <p className="popover__title">{t('common.cardStyle')}</p>
          {decks.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={d.id === deck?.id} className="opt"
              onClick={() => { setDeck(d.id); setOpen(false); sfx('select'); }}>
              <span aria-hidden="true" style={{ display: 'flex', gap: 6, padding: 2 }}>
                <Card code={null} deck={d} family="italian" w={36} />
                {PREVIEW.map((c) => <Card key={c} code={c} deck={d} family="italian" w={36} />)}
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>{d.name}</span>
                <span className="muted" style={{ fontSize: 20 }}>{DECK_STYLE[d.id]?.note[lang] ?? ''}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
