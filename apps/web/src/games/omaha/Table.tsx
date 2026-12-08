import type { HoldemView, HoldemAction } from '@enri-games/engine';
import { handCat } from '@enri-games/engine/src/games/holdem';
import { omahaScore } from '@enri-games/engine/src/games/omaha';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { PokerTable } from '../holdem/Table';
import './strings';

/** The Hold'em table with four hole cards, plus a reminder of the hand my exact two-plus-three makes. */
export function OmahaTable({ m }: { m: MatchCtl<HoldemView, HoldemAction> }) {
  const { t } = useI18n();
  const handLabel = (v: HoldemView) => {
    const hole = v.me >= 0 ? v.holes[v.me] : null;
    if (!hole || v.board.length < 3) return null;
    return t('omaha.mine', { hand: t(`holdem.cat.${handCat(omahaScore(hole, v.board))}`) });
  };
  return <PokerTable m={m} holeCards={4} title="Omaha" handLabel={handLabel} />;
}
