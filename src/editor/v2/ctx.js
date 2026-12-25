import { createContext, useContext, useSyncExternalStore } from 'react';

export const EditorCtx = createContext(null);

/** Subscribe to the editor store and return it (store.state holds the live UI state). */
export function useEditor() {
  const store = useContext(EditorCtx);
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  return store;
}

export function nodeTypeLabel(n) {
  if (!n) return '';
  if (n.type === 'shape') {
    const p = n.paths?.[0];
    return { rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', polygon: 'Polygon', star: 'Star', points: 'Path' }[p?.type] || 'Shape';
  }
  return { node: 'Group', bone: 'Bone', text: 'Text', image: 'Image', clip: 'Clip' }[n.type] || n.type;
}

export const fmt = (v, digits = 2) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '';
  const p = 10 ** digits;
  return String(Math.round(v * p) / p);
};
export const deg = (rad) => ((rad || 0) * 180) / Math.PI;
export const rad = (d) => ((d || 0) * Math.PI) / 180;
