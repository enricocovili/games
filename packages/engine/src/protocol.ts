import type { GameResult } from './core/types';

export interface SeatInfo {
  name: string;
  bot: boolean;
  human: boolean;
  connected: boolean;
}

export interface RoomInfo {
  code: string;
  game: string;
  count: number;
  counts: number[];
  seats: (SeatInfo | null)[];
  hostSeat: number | null;
  isHost: boolean;
  started: boolean;
}

export type ClientMsg =
  | { t: 'hello'; client: string; name: string }
  | { t: 'create'; game: string; count?: number }
  | { t: 'join'; code: string }
  | { t: 'name'; name: string }
  | { t: 'seat'; seat: number }
  | { t: 'bot'; seat: number; on: boolean }
  | { t: 'count'; n: number }
  | { t: 'start' }
  | { t: 'act'; a: unknown }
  | { t: 'again' }
  | { t: 'lobby' }
  | { t: 'emote'; e: string }
  | { t: 'leave' };

export type ServerMsg =
  | { t: 'created'; code: string }
  | { t: 'room'; room: RoomInfo; you: number | null }
  | { t: 'state'; view: unknown; toAct: number[]; result: GameResult | null; seat: number; v: number }
  | { t: 'error'; code: 'notFound' | 'full' | 'illegal' | 'badRequest' | 'notHost' | 'started'; msg?: string }
  | { t: 'emote'; seat: number; e: string };

export const ROOM_CODE_RE = /^[A-Z]{5}$/;
export const EMOTES = ['👍', '👏', '😮', '😅', '🤔', '❤️'] as const;
