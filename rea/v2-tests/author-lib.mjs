// UI authoring helpers for the v2 editor: every operation here drives the real interface with
// real mouse / keyboard input through rea/v2-drive.mjs (no store calls, no document injection).
//
// Inspector fields are located by their visible label text inside a section (e.g. section
// "Transform", label "X") or inside a scope element (e.g. ".v2-keyframe-editor", ".v2-vertex").
// Hierarchy rows are located by data-name; canvas points through ui.artToPage(x, y).
export function makeAuthor(ui, { quiet = false } = {}) {
  const page = ui.page;
  const t0 = Date.now();
  const elapsed = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
  const note = (...a) => { if (!quiet) console.log(`[${elapsed()}]`, ...a); };
  const sleep = (ms) => page.waitForTimeout(ms);
  const state = () => ui.state();
  const doc = async () => (await ui.state()).doc;
  const byName = (d, name) => Object.values(d.nodes).find((n) => n.name === name) || null;
  const need = (d, name) => { const n = byName(d, name); if (!n) throw new Error(`node not found: "${name}"`); return n; };
  const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

  async function blur() {
    await page.evaluate(() => { const a = document.activeElement; if (a && a !== document.body && typeof a.blur === 'function') a.blur(); });
  }
  /** Click at viewport coordinates only after confirming the expected element holds focus. */
  async function clickInputAt(pt, what) {
    await ui.click(pt.x, pt.y);
    const ok = await page.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      const a = document.activeElement;
      return { hit: el ? el.tagName + '.' + (el.className || '') : null, focused: a ? a.tagName + '.' + (a.className || '') : null, isInput: a && (a.tagName === 'INPUT' || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA') };
    }, [pt.x, pt.y]);
    if (!ok.isInput) throw new Error(`click did not focus an input for ${what}: ${JSON.stringify(ok)}`);
  }

  // ------------------------------------------------------------------------------------------
  // Inspector fields
  // ------------------------------------------------------------------------------------------
  /**
   * Resolve a control inside the Inspector.
   *   q.section  section title prefix in the single-selection Inspector ("Transform", "Paints", ...)
   *   q.scope    CSS selector used instead of a section (".v2-keyframe-editor", ".v2-vertex", ...)
   *   q.card     index into `.v2-paint` cards inside the root; q.cardKind 'fill' | 'stroke'
   *   q.label    visible field label (exact text of .v2-field-text)
   *   q.part     'input' (default) | 'keyd' | 'select' | 'colorhex' | 'box'
   *   q.button   instead of a field: button text inside the root (exact, trimmed)
   *   q.selector instead of everything: raw CSS selector
   *   q.index    pick the n-th match (default 0)
   */
  async function locate(q) {
    const res = await page.evaluate((qq) => {
      let targets = [];
      if (qq.selector) {
        targets = [...document.querySelectorAll(qq.selector)];
      } else {
        let roots;
        if (qq.scope) roots = [...document.querySelectorAll(qq.scope)];
        else {
          const secs = [...document.querySelectorAll('.v2-insp .v2-section')];
          roots = secs.filter((s) => (s.querySelector(':scope > .v2-section-head .v2-section-title')?.textContent || '').includes(qq.section));
        }
        if (!roots.length) return { err: `no section/scope for ${qq.scope || qq.section}` };
        if (qq.button != null) {
          for (const r of roots) {
            if (qq.card != null) {
              const cards = [...r.querySelectorAll('.v2-paint')].filter((c) => !qq.cardKind || c.dataset.paintKind === qq.cardKind);
              for (const b of cards[qq.card] ? cards[qq.card].querySelectorAll('button') : []) if ((b.textContent || '').trim() === qq.button) targets.push(b);
            } else for (const b of r.querySelectorAll('button')) if ((b.textContent || '').trim() === qq.button) targets.push(b);
          }
        } else {
          for (const r of roots) {
            let rr = r;
            if (qq.card != null) {
              const cards = [...r.querySelectorAll('.v2-paint')].filter((c) => !qq.cardKind || c.dataset.paintKind === qq.cardKind);
              rr = cards[qq.card]; if (!rr) continue;
            }
            for (const f of rr.querySelectorAll('.v2-field')) {
              if ((f.querySelector('.v2-field-text')?.textContent || '').trim() !== qq.label) continue;
              const part = qq.part || 'input';
              if (part === 'input') {
                // a field may group several numeric inputs (e.g. Artboard "Size" = width x height):
                // each input is its own target so q.index selects among them.
                for (const el of f.querySelectorAll('input:not([type=checkbox]):not([type=color]), textarea')) targets.push(el);
              } else {
                let el = null;
                if (part === 'keyd') el = f.querySelector('.v2-keyd');
                else if (part === 'select') el = f.querySelector('select');
                else if (part === 'colorhex') el = f.querySelector('input.mono');
                else if (part === 'box') el = f.querySelector('input[type=checkbox]');
                else if (part === 'field') el = f;
                if (el) targets.push(el);
              }
            }
          }
        }
      }
      if (!targets.length) return { err: `not found: ${JSON.stringify(qq)}` };
      const el = targets[qq.index || 0];
      if (!el) return { err: `index ${qq.index} out of range (${targets.length}) for ${JSON.stringify(qq)}` };
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height, disabled: !!el.disabled, tag: el.tagName, count: targets.length };
    }, q);
    if (res.err) throw new Error(res.err);
    return res;
  }

  /** Click a labelled Inspector control (or any CSS selector / button text). */
  async function clickQ(q) {
    const pt = await locate(q);
    if (pt.disabled) throw new Error(`control is disabled: ${JSON.stringify(q)}`);
    await ui.click(pt.x, pt.y);
    await sleep(70);
    return pt;
  }

  /** Click, select all, type a value, commit with Enter into the located input. */
  async function typeQ(q, value, { commit = 'Enter', verify = true } = {}) {
    const pt = await locate({ part: 'input', ...q });
    if (pt.disabled) throw new Error(`input is disabled: ${JSON.stringify(q)}`);
    await clickInputAt(pt, JSON.stringify(q));
    await page.keyboard.press('Control+A');
    await page.keyboard.type(String(value));
    if (commit === 'Enter') await page.keyboard.press('Enter');
    else if (commit === 'blur') await blur();
    await sleep(45);
    void verify;
  }

  const setField = (section, label, value) => typeQ({ section, label }, value);
  const setScopeField = (scope, label, value) => typeQ({ scope, label }, value);

  /** Pick an option in a native <select> found by q: focuses/scopes the real element and lets
   *  Playwright's selectOption set the value, which fires real input + change events (React onChange). */
  async function selectOptionQ(q, valueOrLabel) {
    const res = await page.evaluate((qq) => {
      let el = null;
      const q2 = qq.q;
      if (q2.selector) el = document.querySelectorAll(q2.selector)[q2.index || 0];
      else {
        const secs = [...document.querySelectorAll('.v2-insp .v2-section')].filter((s) => !q2.section || (s.querySelector(':scope > .v2-section-head .v2-section-title')?.textContent || '').includes(q2.section));
        const roots = q2.scope ? [...document.querySelectorAll(q2.scope)] : secs;
        for (const r of roots) {
          for (const f of r.querySelectorAll('.v2-field')) {
            if ((f.querySelector('.v2-field-text')?.textContent || '').trim() !== q2.label) continue;
            el = f.querySelector('select'); if (el) break;
          }
          if (el) break;
        }
      }
      if (!el) return { err: `select not found: ${JSON.stringify(q2)}` };
      if (el.disabled) return { err: `select disabled: ${JSON.stringify(q2)}` };
      window.__authorSelect = el;
      el.scrollIntoView({ block: 'center' });
      return { ok: true, value: el.value, options: [...el.options].map((o) => o.value) };
    }, { q });
    if (res.err) throw new Error(res.err);
    const h = await page.evaluateHandle(() => window.__authorSelect);
    await h.asElement().selectOption(valueOrLabel);
    await sleep(110);
    const got = await page.evaluate(() => window.__authorSelect && window.__authorSelect.value);
    if (String(got) !== String(valueOrLabel)) throw new Error(`selectOptionQ(${JSON.stringify(q)}): value is ${got}, wanted ${valueOrLabel} (options ${res.options.join(',')})`);
  }

  // ------------------------------------------------------------------------------------------
  // Hierarchy
  // ------------------------------------------------------------------------------------------
  async function rowLocator(name) {
    const loc = page.locator(`.v2-tree .v2-row[data-name=${JSON.stringify(name)}]`).first();
    const n = await loc.count();
    if (!n) throw new Error(`hierarchy row not found: "${name}"`);
    return loc;
  }
  /** Real mouse click (optionally Shift) on a Hierarchy row's name. */
  async function clickRow(name, { shift = false } = {}) {
    const loc = await rowLocator(name);
    await loc.scrollIntoViewIfNeeded();
    await sleep(40);
    const nb = await loc.locator('.v2-row-name').boundingBox();
    if (!nb) throw new Error(`row not scrolled into view: "${name}"`);
    const x = nb.x + Math.min(nb.width / 2, 26); const y = nb.y + nb.height / 2;
    if (shift) await page.keyboard.down('Shift');
    try { await ui.click(x, y); } finally { if (shift) await page.keyboard.up('Shift'); }
    await sleep(70);
  }
  async function selectRow(name) {
    await clickRow(name);
    const s = await state(); const n = need(s.doc, name);
    if (!(s.sel.length === 1 && s.sel[0] === n.id)) throw new Error(`selectRow("${name}"): selection is ${JSON.stringify(s.sel)}`);
  }
  /** Click rows in order (first plain, the rest with Shift) — selection order = click order. */
  async function selectRows(names) {
    if (!names.length) throw new Error('selectRows: empty list');
    await clickRow(names[0]);
    for (let i = 1; i < names.length; i += 1) await clickRow(names[i], { shift: true });
    const s = await state(); const ids = names.map((n) => need(s.doc, n).id);
    if (JSON.stringify(ids) !== JSON.stringify(s.sel)) throw new Error(`selectRows(${names.join(', ')}): selection mismatch, got ${s.sel.map((id) => s.doc.nodes[id]?.name).join(', ')}`);
  }
  /** Click the artboard root row → nothing selected (artboard Inspector). */
  async function selectNone() {
    const loc = page.locator('.v2-hier .v2-root-row');
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    await ui.click(b.x + 40, b.y + b.height / 2);
    await sleep(80);
    const s = await state(); if (s.sel.length) throw new Error('selectNone failed');
  }
  /** Rename the selected node through the Inspector name input. */
  async function renameSelected(name) {
    const p = await page.evaluate(() => { const el = document.querySelector('.v2-sel-name'); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    if (!p) throw new Error('renameSelected: no single selection');
    await clickInputAt(p, 'name input');
    await page.keyboard.press('Control+A');
    await page.keyboard.type(name);
    await blur();
    await sleep(70);
    const s = await state(); const n = s.sel.length === 1 ? s.doc.nodes[s.sel[0]] : null;
    if (!n || n.name !== name) throw new Error(`rename failed: wanted "${name}", got "${n && n.name}"`);
  }
  const hotkey = async (k) => { await page.keyboard.press(k); await sleep(90); };

  async function setMode(mode) {
    await clickQ({ selector: `[data-mode="${mode}"]` });
    const s = await state(); if (s.mode !== mode) throw new Error(`mode is ${s.mode}, wanted ${mode}`);
  }
  async function setTool(tool) {
    await clickQ({ selector: `[data-tool="${tool}"]` });
    const s = await state(); if (s.tool !== tool) throw new Error(`tool is ${s.tool}, wanted ${tool}`);
  }

  // ------------------------------------------------------------------------------------------
  // Canvas drawing
  // ------------------------------------------------------------------------------------------
  async function artClick(ax, ay) { const p = await ui.artToPage(ax, ay); await ui.click(p.x, p.y); await sleep(45); }
  async function artDrag(ax0, ay0, ax1, ay1, opts = {}) { const a = await ui.artToPage(ax0, ay0); const b = await ui.artToPage(ax1, ay1); await ui.drag(a.x, a.y, b.x, b.y, { steps: opts.steps || 8 }); await sleep(60); }

  /** Draw a rect / ellipse with the tool by dragging between artboard points. Returns the new node id. */
  async function drawParametric(tool, ax0, ay0, ax1, ay1, name) {
    const before = new Set(Object.keys((await doc()).nodes));
    await setTool(tool);
    await artDrag(ax0, ay0, ax1, ay1, { steps: 10 });
    const s = await state();
    const fresh = Object.keys(s.doc.nodes).filter((id) => !before.has(id));
    expect(fresh.length === 1, `drawParametric(${tool}): expected 1 new node, got ${fresh.length}`);
    expect(s.sel.length === 1 && s.sel[0] === fresh[0], `drawParametric(${tool}): new shape is not selected`);
    await renameSelected(name);
    return fresh[0];
  }

  /** Finish the current pen path: click the first vertex for a closed path or press Enter for an open one. */
  async function closePen(first, closed) {
    if (closed) await artClick(first.x, first.y); else await hotkey('Enter');
    await sleep(120);
    const s = await state();
    expect(s.tool === 'select' && s.sel.length === 1, 'pen path was not finished into a selected shape');
    return s.sel[0];
  }

  // ------------------------------------------------------------------------------------------
  // Node edit (vertex properties)
  // ------------------------------------------------------------------------------------------
  async function enterNodeEdit() {
    await hotkey('Enter');
    const es = await page.evaluate(() => { const s = window.__editor.state; return { nodeEdit: s.nodeEdit, editShapeId: s.editShapeId }; });
    expect(es.nodeEdit && es.editShapeId, 'Enter did not enter node edit');
    return es.editShapeId;
  }
  async function leaveNodeEdit() { await hotkey('Escape'); }

  /** Set the vertex property fields of the currently picked vertex (Vertex panel under Geometry). */
  async function setVertexProps(props) {
    for (const [label, value] of props) {
      if (value === undefined || value === null) continue;
      await setField('Geometry', label, value);
    }
  }
  async function pickVertex(ax, ay) {
    await artClick(ax, ay);
    const vs = await page.evaluate(() => window.__editor.state.vertSel);
    expect(vs, `pickVertex(${ax.toFixed(1)}, ${ay.toFixed(1)}): no vertex was selected`);
    return vs;
  }

  // ------------------------------------------------------------------------------------------
  // Paints (the selected shape's Inspector, Paints section)
  // ------------------------------------------------------------------------------------------
  const paintScope = (kind) => ({ section: 'Paints', card: 0, cardKind: kind });
  async function setPaintButton(kind, text) { await clickQ({ ...paintScope(kind), button: text }); }
  async function setPaintField(kind, label, value) { await typeQ({ ...paintScope(kind), label }, value); }
  async function setPaintColor(kind, hex) {
    await typeQ({ ...paintScope(kind), label: 'Color', part: 'colorhex' }, hex);
  }
  async function setSourceType(kind, type) {
    const label = { solid: 'Solid', linear: 'Linear', radial: 'Radial' }[type];
    await setPaintButton(kind, label);
    const s = await state(); const n = s.doc.nodes[s.sel[0]];
    const src = n.paints.find((p) => p.kind === kind)?.source;
    expect(src && src.type === type, `paint source did not switch to ${type}`);
  }
  const stopInfo = async (kind) => page.evaluate((k) => {
    const secs = [...document.querySelectorAll('.v2-insp .v2-section')].filter((s) => (s.querySelector(':scope > .v2-section-head .v2-section-title')?.textContent || '').startsWith('Paints'));
    const card = secs[0] && [...secs[0].querySelectorAll('.v2-paint')].find((c) => c.dataset.paintKind === k);
    if (!card) return null;
    return [...card.querySelectorAll('.v2-stop')].map((row) => ({ id: row.dataset.stop, hex: row.querySelector('input.mono')?.value, pos: parseFloat(row.querySelector('.v2-num')?.value) }));
  }, kind);
  async function setStopField(kind, stopId, field, value) {
    const res = await page.evaluate(([k, id, f]) => {
      const secs = [...document.querySelectorAll('.v2-insp .v2-section')].filter((s) => (s.querySelector(':scope > .v2-section-head .v2-section-title')?.textContent || '').startsWith('Paints'));
      const card = secs[0] && [...secs[0].querySelectorAll('.v2-paint')].find((c) => c.dataset.paintKind === k);
      const row = card && card.querySelector(`.v2-stop[data-stop="${id}"]`);
      if (!row) return null;
      const el = f === 'hex' ? row.querySelector('input.mono') : row.querySelector('.v2-num');
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, [kind, stopId, field]);
    if (!res) throw new Error(`stop row not found: ${stopId}`);
    await clickInputAt(res, `stop ${field}`);
    await page.keyboard.press('Control+A');
    await page.keyboard.type(String(value));
    await page.keyboard.press('Enter');
    await sleep(55);
  }
  async function addStop(kind) {
    await clickQ({ ...paintScope(kind), selector: '.v2-insp .v2-paint[data-paint-kind="' + kind + '"] .v2-stops-head .v2-mini-btn', index: 0 });
  }
  /** Bring the gradient stops to exactly `targets` ([{position, color}] in any order). */
  async function setStops(kind, targets) {
    let rows = await stopInfo(kind);
    if (!rows) throw new Error('no gradient paint card found');
    while (rows.length < targets.length) { await addStop(kind); await sleep(60); rows = await stopInfo(kind); }
    if (rows.length !== targets.length) throw new Error(`setStops: have ${rows.length} stops, want ${targets.length}`);
    const sorted = [...targets].sort((a, b) => a.position - b.position);
    const done = new Set();
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      rows = await stopInfo(kind);
      const avail = rows.filter((r) => !done.has(r.id)).sort((a, b) => a.pos - b.pos);
      const pick = avail[avail.length - 1];
      if (!pick) throw new Error('setStops: ran out of stop rows');
      done.add(pick.id);
      const t = sorted[i];
      if ((pick.hex || '').toLowerCase() !== t.color.toLowerCase()) await setStopField(kind, pick.id, 'hex', t.color);
      if (Math.abs(pick.pos - t.position) > 1e-9) await setStopField(kind, pick.id, 'pos', t.position);
    }
    rows = await stopInfo(kind);
    const got = rows.map((r) => `${r.pos}:${(r.hex || '').toLowerCase()}`).sort().join(' ');
    const want = sorted.map((t) => `${t.position}:${t.color.toLowerCase()}`).sort().join(' ');
    expect(got === want, `setStops mismatch:\n  got  ${got}\n  want ${want}`);
  }

  // ------------------------------------------------------------------------------------------
  // Timeline / animation
  // ------------------------------------------------------------------------------------------
  async function seek(frame) {
    await ui.fillSel('.v2-frame-input', String(frame));
    await sleep(45);
    const s = await state(); expect(Math.round(s.frame) === Math.round(frame), `seek(${frame}): frame is ${s.frame}`);
  }
  /** Click a keyframe diamond in the Timeline row for "<nodeName>.<prop>" at `frame`. */
  async function clickTimelineKey(trackName, frame) {
    const res = await page.evaluate(([tr, f]) => {
      const row = [...document.querySelectorAll('.v2-tl-row')].find((r) => r.dataset.track === tr);
      if (!row) return { err: `no timeline row ${tr}` };
      const key = [...row.querySelectorAll('.v2-tl-key')].find((k) => (k.title || '').includes(`@ frame ${f} (`));
      if (!key) return { err: `no key @ frame ${f} in ${tr}: ${[...row.querySelectorAll('.v2-tl-key')].map((k) => k.title).join(' | ')}` };
      key.scrollIntoView({ block: 'nearest', inline: 'center' });
      const r = key.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, [trackName, frame]);
    if (res.err) throw new Error(res.err);
    await ui.click(res.x, res.y);
    await sleep(70);
    const ks = await page.evaluate(() => window.__editor.state.keySel);
    expect(ks && ks.frame === frame, `clickTimelineKey(${trackName}, ${frame}): keySel is ${JSON.stringify(ks)}`);
  }

  return {
    page, note, sleep, state, doc, byName, need, expect, blur,
    locate, clickQ, typeQ, setField, setScopeField, selectOptionQ,
    clickRow, selectRow, selectRows, selectNone, renameSelected, hotkey, setMode, setTool,
    artClick, artDrag, drawParametric, closePen,
    enterNodeEdit, leaveNodeEdit, setVertexProps, pickVertex,
    setPaintButton, setPaintField, setPaintColor, setSourceType, setStops, stopInfo, addStop,
    seek, clickTimelineKey,
  };
}
