// Loaded on demand (see ../index.ts): table UI, rules text and rules engine in one chunk.
export { HoldemTable as Table } from './Table';
export { holdemRulesText as rules } from './rules';
export { holdem as engine } from '@enri-games/engine/src/games/holdem';
