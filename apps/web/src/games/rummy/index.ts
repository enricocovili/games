// Loaded on demand (see ../index.ts): table UI, rules text and rules engine in one chunk.
// (ui.tsx and strings.ts in this folder are the pieces shared by all rummy games.)
export { RaminoTable as Table } from './Table';
export { raminoRulesText as rules } from './rules';
export { ramino as engine } from '@enri-games/engine/src/games/rummy/ramino';
