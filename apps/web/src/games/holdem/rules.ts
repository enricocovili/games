import type { RulesText } from '../index';

export const holdemRulesText: RulesText = {
  en: [
    '## Goal',
    'No-limit Texas Hold’em tournament played for chips only, never for money. Everyone starts with 1000 chips; you are out when you have none left. The last player holding chips wins.',
    '## Blinds and button',
    'The dealer button moves one seat to the left every hand. The two players after it post the small and big blind: 10 and 20 at the start, doubling every 8 hands.',
    'Heads-up (two players left) the dealer posts the small blind, acts first before the flop and last after it.',
    '## A hand',
    'Everyone gets two face-down cards. There are four betting rounds: pre-flop, then after the flop (three shared cards), the turn (a fourth) and the river (a fifth).',
    'On your turn you can fold, check (if there is nothing to call), call, bet or raise. The smallest bet is the big blind; a raise must be at least as large as the previous bet or raise. You can always go all-in for less.',
    'An all-in that is smaller than a full raise does not let players who already acted raise again: they can only call or fold.',
    'If everyone else folds you win the pot without showing your cards. If players are all-in, the remaining cards are dealt out and the hands shown.',
    '## Showdown',
    'Each player makes the best five-card hand from their two cards and the five on the table. From highest: straight flush, four of a kind, full house, flush, straight, three of a kind, two pair, pair, high card. A-2-3-4-5 is the lowest straight; kickers break ties.',
    'When someone is all-in for less, side pots are formed: you can only win from each other player as much as you put in. Tied hands split the pot; an odd chip goes to the first winner left of the button.',
  ],
  it: [
    '## Scopo',
    'Torneo di Texas Hold’em no-limit giocato solo a fiches, mai con denaro. Tutti partono con 1000 fiches; chi le perde tutte è eliminato. Vince l’ultimo giocatore rimasto con fiches.',
    '## Bui e bottone',
    'Il bottone del mazziere si sposta di un posto a sinistra a ogni mano. I due giocatori dopo di lui mettono il piccolo e il grande buio: 10 e 20 all’inizio, raddoppiano ogni 8 mani.',
    'In due (testa a testa) il mazziere mette il piccolo buio, parla per primo prima del flop e per ultimo dopo.',
    '## La mano',
    'Ognuno riceve due carte coperte. Ci sono quattro giri di puntate: pre-flop, poi dopo il flop (tre carte comuni), il turn (la quarta) e il river (la quinta).',
    'Al tuo turno puoi passare, fare check (se non c’è nulla da vedere), vedere, puntare o rilanciare. La puntata minima è il grande buio; un rilancio deve essere almeno grande quanto la puntata o il rilancio precedente. Puoi sempre andare all-in anche per meno.',
    'Un all-in più piccolo di un rilancio completo non riapre le puntate a chi ha già parlato: può solo vedere o passare.',
    'Se tutti gli altri passano vinci il piatto senza mostrare le carte. Se ci sono giocatori all-in, le carte rimanenti vengono girate e le mani scoperte.',
    '## Showdown',
    'Ognuno forma la miglior mano di cinque carte con le sue due e le cinque sul tavolo. Dalla più alta: scala colore, poker, full, colore, scala, tris, doppia coppia, coppia, carta alta. A-2-3-4-5 è la scala più bassa; a parità decidono le carte più alte (kicker).',
    'Se qualcuno è all-in per meno si formano piatti laterali: da ogni avversario puoi vincere al massimo quanto hai messo tu. Le mani pari dividono il piatto; la fiche dispari va al primo vincitore a sinistra del bottone.',
  ],
};
