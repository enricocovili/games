import { createContext, useContext, useEffect, useState } from 'react';

/** How much the Felt shrinks the table (1 outside a table), so cards can pick an image for their real size. */
export const TableScale = createContext(1);
export const useTableScale = () => useContext(TableScale);

/**
 * CSS `zoom` lays the table out at its real size, so cards and text are drawn straight at their final pixel size;
 * a fractional `transform: scale()` resamples them (soft card images, blurry text). Older browsers without zoom
 * keep the transform.
 */
export const ZOOM_OK = typeof CSS !== 'undefined' && CSS.supports?.('zoom', '0.5') === true;

/** Room the page leaves the table: width minus side padding, height minus header, status and buttons. */
const room = () => ({ w: Math.min(window.innerWidth, 1196) - 20, h: window.innerHeight - 190 });

/**
 * True when the game should use its tall (portrait) stage instead of the wide one: on portrait phones the tall
 * stage ends up clearly bigger once the Felt scales it to the space left. Re-evaluated on resize and rotation.
 */
export function useTallStage(wide: { W: number; H: number }, tall: { W: number; H: number }) {
  const calc = () => {
    if (typeof window === 'undefined') return false;
    const r = room();
    const fit = (g: { W: number; H: number }) => Math.min(1, r.w / (g.W + 44), r.h / (g.H + 44));
    return fit(tall) > fit(wide) * 1.25;
  };
  const [isTall, setTall] = useState(calc);
  useEffect(() => {
    const on = () => setTall(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
    // the stage sizes are constants of each game
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return isTall;
}
