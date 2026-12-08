import { face, isJoker, isRed, frRankChar } from '@enri-games/engine';
import { usePref, K } from '../lib/prefs';

export interface DeckSource { title: string; url: string; author: string; license: string; licenseUrl?: string }
export interface DeckInfo {
  id: string;
  name: string;
  family: 'italian' | 'french';
  width: number;
  height: number;
  /** Image widths available for every card (`width` is `<code>.webp`, the others `<code>-<w>.webp`). */
  widths?: number[];
  hasBack: boolean;
  source: DeckSource[];
}

// decks.json is produced by scripts/cards/build.mjs; tolerate it being absent in a fresh checkout.
const found = import.meta.glob<{ default: DeckInfo[] }>('./decks.json', { eager: true });
// Built but not offered until their licence is confirmed (scans of modern printings, see /credits).
const HIDDEN = new Set(['bergamasche', 'bresciane']);
export const DECKS: DeckInfo[] = (Object.values(found)[0]?.default ?? []).filter((d) => !HIDDEN.has(d.id));

/** Per-deck look used for generated backs (and as a fallback face style). */
export const DECK_STYLE: Record<string, { note: { en: string; it: string }; back: [string, string] }> = {
  napoletane: { note: { en: 'Naples and southern Italy', it: 'Napoli e Sud Italia' }, back: ['#1E3F8A', '#142B5E'] },
  piacentine: { note: { en: 'Central and northern Italy', it: 'Centro e Nord Italia' }, back: ['#B3132B', '#7A0A1B'] },
  bergamasche: { note: { en: 'Lombardy', it: 'Lombardia' }, back: ['#0F6B3A', '#0A4A28'] },
  bresciane: { note: { en: 'Brescia, Lombardy', it: 'Brescia, Lombardia' }, back: ['#6B1240', '#4A0A2B'] },
  bolognesi: { note: { en: 'Emilia-Romagna', it: 'Emilia-Romagna' }, back: ['#7A4A1E', '#4A2A0A'] },
  sarde: { note: { en: 'Sardinia', it: 'Sardegna' }, back: ['#1E6FD9', '#0F3F8A'] },
  triestine: { note: { en: 'Trieste and Friuli', it: 'Trieste e Friuli' }, back: ['#2E2E8A', '#1A1A5E'] },
  french: { note: { en: 'Standard French pattern', it: 'Mazzo francese standard' }, back: ['#B3132B', '#7A0A1B'] },
};

export const italianDecks = () => DECKS.filter((d) => d.family === 'italian');
export const frenchDeck = () => DECKS.find((d) => d.family === 'french') ?? null;

/** The Italian deck style the player picked (shared by all Italian games). */
export function useItalianDeck(): [DeckInfo | null, string, (id: string) => void] {
  const [id, setId] = usePref(K.deck, 'napoletane');
  const list = italianDecks();
  const deck = list.find((d) => d.id === id) ?? list[0] ?? null;
  return [deck, deck?.id ?? 'napoletane', setId];
}

export const checker = (a: string, b: string) =>
  `background-color:${a};background-image:conic-gradient(${b} 25%,transparent 0 50%,${b} 0 75%,transparent 0);background-size:6px 6px;box-shadow:inset 0 0 0 3px #F2F2F2,inset 0 0 0 5px #000`;

export function imageFor(deck: DeckInfo | null, code: string): string | null {
  if (!deck) return null;
  const f = face(code);
  return `/cards/${deck.id}/${f}.webp`;
}

/** srcset for a card face ('back' for the back): every width the deck was built at. */
export function srcSetFor(deck: DeckInfo | null, code: string): string | undefined {
  if (!deck?.widths || deck.widths.length < 2) return undefined;
  const f = code === 'back' ? 'back' : face(code);
  return deck.widths.map((w) => `/cards/${deck.id}/${f}${w === deck.width ? '' : `-${w}`}.webp ${w}w`).join(', ');
}

/** Text fallback when no scan exists for a card. */
export function fallbackLabel(code: string, family: 'italian' | 'french') {
  const f = face(code);
  if (family === 'italian') {
    const suit = { d: '◆', c: '♥', s: '♠', b: '♣' }[f[0]] ?? '?';
    const r = parseInt(f.slice(1), 10);
    const rank = r === 1 ? 'A' : r === 8 ? 'F' : r === 9 ? 'C' : r === 10 ? 'R' : String(r);
    const color = { d: '#B88A00', c: '#D9262E', s: '#1E6FD9', b: '#1F9E4A' }[f[0]] ?? '#111';
    return { rank, suit, color };
  }
  if (isJoker(f)) return { rank: '★', suit: 'JOKER', color: isRed(f) ? '#D9262E' : '#111' };
  const r = frRankChar(f);
  const suit = { h: '♥', d: '♦', c: '♣', s: '♠' }[f[1]] ?? '?';
  return { rank: r === 'T' ? '10' : r, suit, color: isRed(f) ? '#D9262E' : '#111' };
}

const IT_RANK = { en: ['', 'Ace', '2', '3', '4', '5', '6', '7', 'Jack', 'Knight', 'King'], it: ['', 'Asso', '2', '3', '4', '5', '6', '7', 'Fante', 'Cavallo', 'Re'] };
const IT_SUIT = { en: { d: 'Coins', c: 'Cups', s: 'Swords', b: 'Clubs' }, it: { d: 'Denari', c: 'Coppe', s: 'Spade', b: 'Bastoni' } } as const;
const FR_RANK: Record<string, [string, string]> = { A: ['Ace', 'Asso'], T: ['10', '10'], J: ['Jack', 'Fante'], Q: ['Queen', 'Donna'], K: ['King', 'Re'] };
const FR_SUIT = { en: { h: 'Hearts', d: 'Diamonds', c: 'Clubs', s: 'Spades' }, it: { h: 'Cuori', d: 'Quadri', c: 'Fiori', s: 'Picche' } } as const;

/** Spoken card name for screen readers, e.g. "7 di Denari" / "Queen of Hearts". */
export function cardName(code: string, family: 'italian' | 'french', lang: 'it' | 'en'): string {
  const f = face(code);
  if (family === 'italian') {
    const r = parseInt(f.slice(1), 10);
    const s = IT_SUIT[lang][f[0] as 'd'] ?? f[0];
    return lang === 'it' ? `${IT_RANK.it[r]} di ${s}` : `${IT_RANK.en[r]} of ${s}`;
  }
  if (isJoker(f)) return 'Jolly';
  const r = FR_RANK[f[0]]?.[lang === 'it' ? 1 : 0] ?? f[0];
  const s = FR_SUIT[lang][f[1] as 'h'] ?? f[1];
  return lang === 'it' ? `${r} di ${s}` : `${r} of ${s}`;
}
