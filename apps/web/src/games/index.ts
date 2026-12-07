import { ComponentType } from 'react';
import { MatchCtl } from './match';
import { Scala40Table } from './scala40/Table';
import { scala40RulesText } from './scala40/rules';
import { PinnacolaTable } from './pinnacola/Table';
import { pinnacolaRulesText } from './pinnacola/rules';
import { HoldemTable } from './holdem/Table';
import { holdemRulesText } from './holdem/rules';
import { BriscolaTable } from './briscola/Table';
import { briscolaRulesText } from './briscola/rules';
import { LighthouseTable } from './lighthouse/Table';
import { lighthouseRulesText } from './lighthouse/rules';
import { SignalsTable } from './signals/Table';
import { signalsRulesText } from './signals/rules';
import { ScopaTable } from './scopa/Table';
import { scopaRulesText } from './scopa/rules';
import { RabbitsTable } from './rabbits/Table';
import { rabbitsRulesText } from './rabbits/rules';

export interface RulesText { en: string[]; it: string[] }

export interface WebGame {
  Table: ComponentType<{ m: MatchCtl }>;
  italian?: boolean;
  rules: RulesText;
  /** Default player count for solo play. */
  defaultCount: number;
}

export const WEB_GAMES: Record<string, WebGame> = {
  scala40: { Table: Scala40Table as ComponentType<{ m: MatchCtl }>, rules: scala40RulesText, defaultCount: 3 },
  pinnacola: { Table: PinnacolaTable as ComponentType<{ m: MatchCtl }>, rules: pinnacolaRulesText, defaultCount: 2 },
  holdem: { Table: HoldemTable as ComponentType<{ m: MatchCtl }>, rules: holdemRulesText, defaultCount: 4 },
  briscola: { Table: BriscolaTable as ComponentType<{ m: MatchCtl }>, italian: true, rules: briscolaRulesText, defaultCount: 2 },
  scopa: { Table: ScopaTable as ComponentType<{ m: MatchCtl }>, italian: true, rules: scopaRulesText, defaultCount: 2 },
  lighthouse: { Table: LighthouseTable as ComponentType<{ m: MatchCtl }>, rules: lighthouseRulesText, defaultCount: 2 },
  signals: { Table: SignalsTable as ComponentType<{ m: MatchCtl }>, rules: signalsRulesText, defaultCount: 3 },
  rabbits: { Table: RabbitsTable as ComponentType<{ m: MatchCtl }>, rules: rabbitsRulesText, defaultCount: 3 },
};
