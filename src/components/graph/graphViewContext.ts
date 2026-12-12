import { createContext } from 'react';
import type { ZoomBand } from '../../utils/zoomLabelPolicy';

/**
 * View-only state shared by every edge on the canvas. Kept out of the React Flow edge `data` so a zoom-band
 * change or a hover never rebuilds the edge array (which would re-trigger layout bookkeeping).
 * The default (`high`, nothing hovered) renders every label in full, which is what static renders expect.
 */
export interface GraphViewState {
  zoomBand: ZoomBand;
  hoveredEdgeId: string | null;
  isCompact: boolean;
}

export const GraphViewContext = createContext<GraphViewState>({
  zoomBand: 'high',
  hoveredEdgeId: null,
  isCompact: false,
});
