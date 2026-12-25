// Hierarchy panel: artboard root + the v2 scene tree (front-to-back), rename, visibility, lock,
// reorder by drag & drop (drop on a row = put in front of it; drop with Alt = into a group).
import { useState } from 'react';
import {
  Eye, EyeOff, Lock, LockOpen, ChevronRight, ChevronDown, Square, Circle, Triangle, Hexagon, Star, Spline, Type, Bone, Image as ImageIcon, Folder, Layers, Copy, Trash2, Scissors,
} from 'lucide-react';
import { useEditor, nodeTypeLabel } from './ctx.js';
import { flattenTree } from './store.js';

function NodeIcon({ n, size = 13 }) {
  const p = { size, strokeWidth: 1.8 };
  if (!n) return <Layers {...p} />;
  if (n.type === 'node') return <Folder {...p} />;
  if (n.type === 'bone') return <Bone {...p} />;
  if (n.type === 'text') return <Type {...p} />;
  if (n.type === 'image') return <ImageIcon {...p} />;
  if (n.type === 'clip') return <Scissors {...p} />;
  const t = n.paths?.[0]?.type;
  if (t === 'rect') return <Square {...p} />;
  if (t === 'ellipse') return <Circle {...p} />;
  if (t === 'triangle') return <Triangle {...p} />;
  if (t === 'polygon') return <Hexagon {...p} />;
  if (t === 'star') return <Star {...p} />;
  return <Spline {...p} />;
}

export default function Hierarchy() {
  const store = useEditor();
  const s = store.state;
  const doc = s.doc;
  const rows = flattenTree(doc);
  const [editing, setEditing] = useState(null);
  const [collapsed, setCollapsed] = useState(() => new Set());
  const [dragId, setDragId] = useState(null);
  const [dropId, setDropId] = useState(null);

  const hasKids = (id) => (doc.nodes[id]?.children || []).length > 0;
  const visibleRows = rows.filter((r) => {
    if (r.depth === 0) return true;
    // hide rows whose ancestor is collapsed
    let p = doc.nodes[r.id]?.parent;
    while (p) { if (collapsed.has(p)) return false; p = doc.nodes[p]?.parent; }
    return true;
  });

  function onDrop(ev, target) {
    ev.preventDefault();
    const id = dragId || ev.dataTransfer.getData('text/plain');
    setDropId(null); setDragId(null);
    if (!id || !target || id === target.id) return;
    const tn = doc.nodes[target.id];
    if (ev.altKey && tn && (tn.type === 'node')) { store.reparent(id, target.id, 0); return; }
    // insert in front of the target row
    const list = target.id === '__artboard__' ? doc.artboard.children : (doc.nodes[tn.parent]?.children || doc.artboard.children);
    const idx = target.id === '__artboard__' ? 0 : Math.max(0, list.indexOf(target.id));
    store.reparent(id, target.id === '__artboard__' ? null : (tn.parent ?? null), idx);
  }

  return (
    <div className="v2-hier">
      <div className="v2-panel-head">
        <span>Hierarchy</span>
        <span className="v2-count">{rows.length}</span>
      </div>
      <div
        className={`v2-row v2-root-row ${s.sel.length === 0 ? 'sel' : ''} ${dropId === '__artboard__' ? 'drop' : ''}`}
        onClick={() => store.select([])}
        onDragOver={(e) => { e.preventDefault(); setDropId('__artboard__'); }}
        onDragLeave={() => setDropId(null)}
        onDrop={(e) => onDrop(e, { id: '__artboard__' })}
        title="Artboard (click to edit artboard properties)"
      >
        <Layers size={13} strokeWidth={1.8} />
        <span className="v2-row-name">{doc.name || 'Artboard'}</span>
        <span className="v2-row-dim">{Math.round(doc.artboard.width)}×{Math.round(doc.artboard.height)}</span>
      </div>
      <div className="v2-tree" onDragOver={(e) => e.preventDefault()}>
        {visibleRows.map((r) => {
          const n = doc.nodes[r.id]; if (!n) return null;
          const sel = s.sel.includes(r.id);
          const kids = hasKids(r.id);
          return (
            <div
              key={r.id}
              data-node={r.id}
              data-name={n.name}
              className={`v2-row ${sel ? 'sel' : ''} ${dropId === r.id ? 'drop' : ''} ${n.visible === false ? 'hidden' : ''}`}
              style={{ paddingLeft: 8 + r.depth * 14 }}
              draggable={!s.nodeEdit}
              onDragStart={(e) => { setDragId(r.id); e.dataTransfer.setData('text/plain', r.id); e.dataTransfer.effectAllowed = 'move'; }}
              onDragEnd={() => { setDragId(null); setDropId(null); }}
              onDragOver={(e) => { e.preventDefault(); if (dropId !== r.id) setDropId(r.id); }}
              onDragLeave={() => { if (dropId === r.id) setDropId(null); }}
              onDrop={(e) => onDrop(e, r)}
              onClick={(e) => { if (!s.nodeEdit) store.select(r.id, e.shiftKey); }}
              onDoubleClick={() => setEditing(r.id)}
              title={`${nodeTypeLabel(n)}${n.locked ? ' (locked)' : ''}`}
            >
              <button
                className="v2-caret"
                style={{ visibility: kids ? 'visible' : 'hidden' }}
                onClick={(e) => { e.stopPropagation(); const c = new Set(collapsed); if (c.has(r.id)) c.delete(r.id); else c.add(r.id); setCollapsed(c); }}
                tabIndex={-1}
              >
                {collapsed.has(r.id) ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
              </button>
              <NodeIcon n={n} />
              {editing === r.id ? (
                <input
                  className="v2-rename"
                  autoFocus
                  defaultValue={n.name}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== n.name) store.rename(r.id, v); setEditing(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') setEditing(null); }}
                />
              ) : <span className="v2-row-name">{n.name}</span>}
              <span className="v2-row-actions">
                <button className={`v2-icon-btn ${n.visible === false ? 'off' : ''}`} title={n.visible === false ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); store.toggleFlag(r.id, 'visible'); }}>
                  {n.visible === false ? <EyeOff size={12} /> : <Eye size={12} />}
                </button>
                <button className={`v2-icon-btn ${n.locked ? 'on' : ''}`} title={n.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); store.toggleFlag(r.id, 'locked'); }}>
                  {n.locked ? <Lock size={12} /> : <LockOpen size={12} />}
                </button>
              </span>
            </div>
          );
        })}
        {!rows.length && <div className="v2-empty">No layers yet. Pick a shape tool (R, O, S…) or the pen (P) and draw on the stage.</div>}
      </div>
      <div className="v2-panel-foot">
        <button className="v2-foot-btn" title="Group selection (Ctrl+G)" onClick={() => store.addGroup()}><Folder size={13} /></button>
        <button className="v2-foot-btn" data-hier="add-child-bone" title="Add a child bone to the selected bone (hangs from its tip)" disabled={!store.selectedBones().length} onClick={() => store.addChildBone()}><Bone size={13} /><span style={{ fontSize: 10, marginLeft: -2 }}>+</span></button>
        <button className="v2-foot-btn" title="Ungroup (Ctrl+Shift+G)" disabled={!s.sel.length} onClick={() => store.ungroupSelected()}><Scissors size={13} /></button>
        <button className="v2-foot-btn" title="Duplicate (Ctrl+D)" disabled={!s.sel.length} onClick={() => store.duplicateSelected()}><Copy size={13} /></button>
        <button className="v2-foot-btn danger" title="Delete (Del)" disabled={!s.sel.length} onClick={() => store.deleteSelected()}><Trash2 size={13} /></button>
        <div className="v2-spacer" />
        <button className="v2-foot-btn" title="Bring forward (])" disabled={!s.sel.length} onClick={() => store.reorderSelected('forward')}>↑</button>
        <button className="v2-foot-btn" title="Send backward ([)" disabled={!s.sel.length} onClick={() => store.reorderSelected('backward')}>↓</button>
      </div>
    </div>
  );
}
