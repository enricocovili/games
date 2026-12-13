import type { RulesText } from '../index';

export const rules: RulesText = {
  en: [
    '## Goal',
    'Find the secret word before making six mistakes.',
    '## Choose the word',
    'In solo play, the game picks a random Italian word and gives you its category. In a group, one player chooses a secret word and the others take turns guessing. The next player chooses the word in the next round.',
    '## Make a guess',
    'On your turn, pick an unused letter or try the whole word. A correct letter reveals every occurrence. A wrong letter or word adds one mistake. You can type Italian words with or without accents when guessing.',
    '## End of the round',
    'The guessers win by revealing every letter or guessing the whole word. The sixth mistake reveals the word and gives the win to the player who chose it.',
  ],
  it: [
    '## Scopo',
    'Indovina la parola segreta prima di fare sei errori.',
    '## Scelta della parola',
    'In solitaria, il gioco estrae una parola italiana a caso e ti mostra la categoria. In gruppo, un giocatore sceglie la parola segreta e gli altri provano a indovinarla a turno. Nel round successivo la sceglie il giocatore seguente.',
    '## Tentativi',
    'Al tuo turno puoi provare una lettera ancora inutilizzata o la parola intera. Una lettera corretta scopre tutte le sue occorrenze. Ogni lettera o parola sbagliata conta come un errore. Puoi indovinare una parola anche scrivendola senza accenti.',
    '## Fine del round',
    'Chi indovina vince scoprendo tutte le lettere o azzeccando la parola intera. Al sesto errore si scopre la parola e, in gruppo, vince chi l’ha scelta.',
  ],
};
