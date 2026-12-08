import { createContext, useContext } from 'react';

/** How much the Felt shrinks the table (1 outside a table), so cards can pick an image for their real size. */
export const TableScale = createContext(1);
export const useTableScale = () => useContext(TableScale);

/**
 * CSS `zoom` lays the table out at its real size, so cards and text are drawn straight at their final pixel size;
 * a fractional `transform: scale()` resamples them (soft card images, blurry text). Older browsers without zoom
 * keep the transform.
 */
export const ZOOM_OK = typeof CSS !== 'undefined' && CSS.supports?.('zoom', '0.5') === true;
