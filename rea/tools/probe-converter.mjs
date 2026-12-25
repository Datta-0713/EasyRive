// Probe the official Rive CLI's data-converter semantics by binding a view-model number to a dot's x
// through a converter and measuring the dot's centroid in the CLI screenshot.
//   node rea/tools/probe-converter.mjs [--only=range|op] [--clone]
// Writes projects/screenshots to rea/captures/_probe-conv/ (deleted after the results are recorded).
import { mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../../src/editor/scene/index.js';
import { writeProject } from './export-rml.mjs';
import { runRive } from './rive.mjs';
import { readPng } from './png.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', 'captures', '_probe-conv');

function baseDoc(convProps) {
  const doc = S.createDocument({ name: 'ConvProbe', width: 400, height: 240, fill: '#14161b' });
  const dot = S.createShape('rect', 0, 120, 30, 30, { name: 'Dot', color: '#ffffff', geometry: { cornerRadius: 0 } });
  S.addNode(doc, dot, null, 0);
  const vm = S.createViewModel('V');
  const p = S.createVmProperty('number', 'v', { default: 0 });
  vm.properties.push(p); vm.instances[0].values[p.id] = 0;
  doc.viewModels.push(vm);
  doc.artboard.viewModelId = vm.id;
  doc.artboard.viewModelInstanceId = vm.instances[0].id;
  const conv = S.createConverter('rangeMapper', convProps);
  doc.converters.push(conv);
  dot.binds = [{ property: 'x', vmId: vm.id, propertyId: p.id, converterId: conv.id }];
  return { doc, dot, vm, p, conv };
}

/** Centroid x of bright pixels in a PNG (the white dot on the dark fill). */
function dotCentroid(file) {
  const img = readPng(file);
  let sum = 0, n = 0, minX = 1e9, maxX = -1;
  for (let y = 0; y < img.height; y += 1) {
    for (let x = 0; x < img.width; x += 1) {
      const i = (y * img.width + x) * 4;
      const lum = 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
      if (lum > 110 && img.data[i + 3] > 128) { sum += x; n += 1; if (x < minX) minX = x; if (x > maxX) maxX = x; }
    }
  }
  if (!n) return null;
  return { cx: sum / n, n, minX, maxX, w: img.width, h: img.height };
}

let seq = 0;
function run(doc, convXml, data) {
  seq += 1;
  const dir = resolve(root, `p${String(seq).padStart(3, '0')}`);
  mkdirSync(dir, { recursive: true });
  writeProject(dir, doc, 'probe');
  const rmlPath = resolve(dir, 'scene.rml');
  let rml = readFileSync(rmlPath, 'utf8');
  const re = /<DataConverterRangeMapper [^>]*\/>/;
  const m = re.exec(rml);
  if (!m) throw new Error('converter element not found in generated RML');
  const realId = /id="([^"]+)"/.exec(m[0])[1];
  rml = rml.replace(re, convXml.replace('id="0:20"', `id="${realId}"`));
  writeFileSync(rmlPath, rml, 'utf8');
  const out = resolve(dir, 'cli.png');
  const r = runRive([dir, `--data=v=${data}`, `--screenshot=${out}`], { timeout: 60000 });
  const built = /built \(([^)]*)\)/.exec(r.stderr)?.[1] || /verified \(([^)]*)\)/.exec(r.stderr)?.[1] || '';
  const c = existsSync(out) ? dotCentroid(out) : null;
  return { dir, status: r.status, built, err: r.status === 0 ? '' : r.stderr.split('\n').slice(-3).join(' | '), centroid: c, rml };
}

const convAttr = (flags = [], extra = '') => {
  const base = `minInput="0" maxInput="1" minOutput="0" maxOutput="400" name="Map" id="0:20"`;
  const f = flags.map((k) => ` ${k}="true"`).join('');
  return `<DataConverterRangeMapper ${base}${f}${extra ? ' ' + extra : ''}/>`;
};

const only = process.argv.find((a) => a.startsWith('--only='))?.split('=')[1];
const clone = process.argv.includes('--clone');
if (existsSync(root)) rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

const results = [];
function row(label, r, data) {
  const c = r.centroid;
  results.push({ label, status: r.status, built: r.built, data, cx: c ? Number(c.cx.toFixed(2)) : null, n: c?.n ?? 0, span: c ? [c.minX, c.maxX] : null, err: r.err });
  console.log(`${label.padEnd(44)} v=${String(data).padEnd(6)} cli=${r.status} built=[${r.built}] cx=${c ? c.cx.toFixed(2) : 'none'} px=${c?.n ?? 0} x=[${c ? c.minX + '..' + c.maxX : '-'}] ${r.err}`);
}

if (!only || only === 'range') {
  // Baseline: plain linear map 0..1 -> 0..400
  const { doc } = baseDoc({});
  for (const v of [0.25, 0.5, 0.75, 1.25, -0.25]) row('linear 0..1 -> 0..400', run(doc, convAttr(), v), v);
  // clampLower / clampUpper
  row('clampLower v=1.25', run(doc, convAttr(['clampLower']), 1.25), 1.25);
  row('clampLower v=-0.25', run(doc, convAttr(['clampLower']), -0.25), -0.25);
  row('clampUpper v=1.25', run(doc, convAttr(['clampUpper']), 1.25), 1.25);
  row('clampUpper v=-0.25', run(doc, convAttr(['clampUpper']), -0.25), -0.25);
  row('clampLower+clampUpper v=1.25', run(doc, convAttr(['clampLower', 'clampUpper']), 1.25), 1.25);
  // modulo (wrap) outside the input range
  for (const v of [1.25, 2.25, -0.25, 0.5]) row('modulo v=' + v, run(doc, convAttr(['modulo']), v), v);
  row('modulo+clampLower v=1.25', run(doc, convAttr(['modulo', 'clampLower']), 1.25), 1.25);
  row('modulo+clampUpper v=1.25', run(doc, convAttr(['modulo', 'clampUpper']), 1.25), 1.25);
  // reverse
  for (const v of [0.25, 0.75]) row('reverse v=' + v, run(doc, convAttr(['reverse']), v), v);
  row('reverse+modulo v=1.25', run(doc, convAttr(['reverse', 'modulo']), 1.25), 1.25);
  // interpolation (default cubic easing? hold?)
  row('interp hold v=0.75', run(doc, convAttr([], 'interpolationType="hold"'), 0.75), 0.75);
  row('interp cubic v=0.25', run(doc, convAttr([], 'interpolationType="cubic"'), 0.25), 0.25);
  row('interp cubic v=0.5', run(doc, convAttr([], 'interpolationType="cubic"'), 0.5), 0.5);
  row('interp cubic v=0.75', run(doc, convAttr([], 'interpolationType="cubic"'), 0.75), 0.75);
  // asymmetric output range + reverse
  row('reverse out 100..300 v=0.25', run(doc, `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="100" maxOutput="300" reverse="true" name="Map" id="0:20"/>`, 0.25), 0.25);
}

if (!only || only === 'op') {
  const { doc } = baseDoc({});
  const ops = ['add', 'subtract', 'multiply', 'divide', 'modulo', 'squareRoot', 'power', 'exp', 'log', 'cosine', 'sine', 'tangent', 'acosine', 'asine', 'atangent', 'atangent2', 'round', 'floor', 'ceil'];
  // (v, value) pairs chosen so the result lands on the 400px artboard for most ops
  const pairs = [[8.6, 2], [64, 2], [3.75, 1.5], [0.6, 0.25], [100, 3], [1.5, 0.5], [12, 3]];
  for (const op of ops) {
    let got = null;
    for (const [v, b] of pairs) {
      const xml = `<DataConverterOperationValue operationType="${op}" operationValue="${b}" name="Op" id="0:20"/>`;
      const r = run(doc, xml, v);
      const c = r.centroid;
      if (r.status !== 0) { got = { v, b, r, note: 'build error' }; break; }
      if (c && c.n > 100 && c.minX > 0 && c.maxX < 399) { got = { v, b, r }; break; }
      if (!got) got = { v, b, r, note: 'off-artboard' };
    }
    const { v, b, r } = got;
    row(`op ${op} (v=${v}, value=${b})${got.note ? ' [' + got.note + ']' : ''}`, r, v);
  }
}

if (only === 'range2') {
  const { doc } = baseDoc({});
  const t = (label, flags, v, extra = '') => row(label, run(doc, convAttr(flags, extra), v), v);
  t('modulo+clampUpper v=2.25', ['modulo', 'clampUpper'], 2.25);
  t('modulo+clampUpper v=1.0', ['modulo', 'clampUpper'], 1.0);
  t('modulo v=1.0', ['modulo'], 1.0);
  t('modulo v=2.0', ['modulo'], 2.0);
  t('modulo+clampLower v=-0.25', ['modulo', 'clampLower'], -0.25);
  t('modulo+clampLower+clampUpper v=2.25', ['modulo', 'clampLower', 'clampUpper'], 2.25);
  t('modulo+clampLower+clampUpper v=-0.25', ['modulo', 'clampLower', 'clampUpper'], -0.25);
  t('clampLower+reverse v=-0.25', ['clampLower', 'reverse'], -0.25);
  t('modulo+reverse v=-0.25', ['modulo', 'reverse'], -0.25);
  t('modulo+reverse v=0.25', ['modulo', 'reverse'], 0.25);
  t('modulo+reverse v=1.25', ['modulo', 'reverse'], 1.25);
  t('hold v=0.25', [], 0.25, 'interpolationType="hold"');
  t('hold v=0.45', [], 0.45, 'interpolationType="hold"');
  t('hold v=0.55', [], 0.55, 'interpolationType="hold"');
  t('cubicValue v=0.25', [], 0.25, 'interpolationType="cubicValue"');
  t('elastic v=0.25', [], 0.25, 'interpolationType="elastic"');
  // non-zero minInput + modulo
  row('modulo in 10..20 out 0..400 v=25', run(doc, `<DataConverterRangeMapper minInput="10" maxInput="20" minOutput="0" maxOutput="400" modulo="true" name="Map" id="0:20"/>`, 25), 25);
  row('modulo in 10..20 out 0..400 v=5', run(doc, `<DataConverterRangeMapper minInput="10" maxInput="20" minOutput="0" maxOutput="400" modulo="true" name="Map" id="0:20"/>`, 5), 5);
  // wrap rule at exact negative integers / multiples (u = 1 + fmod(u,1) for u < 0 ?)
  for (const v of [-1, -2, -1.25, 3, 1.0001]) t('modulo v=' + v, ['modulo'], v);
  for (const v of [2, 3, -2, -3, -0.5]) t('modulo+reverse v=' + v, ['modulo', 'reverse'], v);
}

if (only === 'interp') {
  const { doc } = baseDoc({});
  // nested KeyFrameInterpolator child (ease-in 0.42,0,1,1): u=0.5 -> 0.3154 -> out 126.2 (linear would be 200)
  const cubic = `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" interpolationType="cubic" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="0.42" y1="0" x2="1" y2="1"/>\n    </DataConverterRangeMapper>`;
  for (const v of [0.25, 0.5, 0.75]) row('cubic+interp easeIn v=' + v, run(doc, cubic, v), v);
  const cubic2 = `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" interpolationType="cubic" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="0.42" y1="0" x2="0.58" y2="1"/>\n    </DataConverterRangeMapper>`;
  for (const v of [0.25, 0.5]) row('cubic+interp easeInOut v=' + v, run(doc, cubic2, v), v);
  for (const v of [0.001, 0.02, 0.1]) row('hold v=' + v, run(doc, convAttr([], 'interpolationType="hold"'), v), v);
  // cubic with a nested interpolator but interpolationType left at its default (linear)
  const cubic3 = `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="0.42" y1="0" x2="1" y2="1"/>\n    </DataConverterRangeMapper>`;
  row('nested interp but linear type v=0.5', run(doc, cubic3, 0.5), 0.5);
  // out-of-range inputs through cubic easing: does the CLI clamp u before easing, or extrapolate?
  for (const v of [1.25, 2, 1.0, 0.0, -0.25]) row('cubic easeIn v=' + v, run(doc, cubic, v), v);
  const cubicInOut = `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" interpolationType="cubic" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="0.42" y1="0" x2="0.58" y2="1"/>\n    </DataConverterRangeMapper>`;
  for (const v of [1.25, -0.25]) row('cubic easeInOut v=' + v, run(doc, cubicInOut, v), v);
  // extrapolated cubic: output 200..600 so y in roughly -0.5..1.5 stays visible (x = 200 + 400*y)
  const cubicWide = (e, type) => `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="200" maxOutput="600" interpolationType="${type}" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="${e[0]}" y1="${e[1]}" x2="${e[2]}" y2="${e[3]}"/>\n    </DataConverterRangeMapper>`;
  for (const v of [1.25, 2, 0.5, -0.25]) {
    const r = run(doc, cubicWide([0.42, 0, 1, 1], 'cubic'), v);
    const c = r.centroid;
    results.push({ label: `cubicExt easeIn v=${v}`, v, status: r.status, cx: c ? Number(c.cx.toFixed(2)) : null, y: c && c.minX > 0 && c.maxX < 399 ? Number((((c.cx + 0.5) - 200) / 400).toFixed(4)) : null, err: r.err });
    console.log(`cubicExt easeIn v=${v}`.padEnd(30) + ` cli=${r.status} cx=${c ? c.cx.toFixed(2) : 'none'} y=${c && c.minX > 0 && c.maxX < 399 ? (((c.cx + 0.5) - 200) / 400).toFixed(4) : 'clipped'} ${r.err}`);
  }
  // Extrapolation on both sides. Reversed output ranges keep the dot on the artboard:
  //   out 600..200  -> x = 600 - 400*y  (y in -0.0..1.5 visible), y = (600 - (cx+0.5)) / 400
  //   out 200..0    -> x = 200 - 200*y  (negative y moves right), y = 1 - (cx+0.5) / 200
  const cubicR = (e, type, o0, o1) => `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="${o0}" maxOutput="${o1}" interpolationType="${type}" name="Map" id="0:20">\n        <CubicEaseInterpolator x1="${e[0]}" y1="${e[1]}" x2="${e[2]}" y2="${e[3]}"/>\n    </DataConverterRangeMapper>`;
  const extCases = [
    ['easeIn', [0.42, 0, 1, 1]], ['easeInOut', [0.42, 0, 0.58, 1]], ['asym', [0.42, 0.3, 0.58, 0.7]], ['lin', [0.42, 0.42, 0.58, 0.58]],
  ];
  for (const [name, e] of extCases) {
    for (const v of [1.25, 2]) {
      const r = run(doc, cubicR(e, 'cubic', 600, 200), v);
      const c = r.centroid;
      const y = c && c.minX > 0 && c.maxX < 399 ? (600 - (c.cx + 0.5)) / 400 : null;
      results.push({ label: `ext-hi ${name} v=${v}`, v, cx: c ? c.cx : null, y: y == null ? null : Number(y.toFixed(4)) });
      console.log(`ext-hi ${name} v=${v}`.padEnd(26) + ` cx=${c ? c.cx.toFixed(2) : 'none'} => y=${y == null ? 'clipped' : y.toFixed(4)}`);
    }
    for (const v of [-0.25, -0.5]) {
      const r = run(doc, cubicR(e, 'cubic', 200, 0), v);
      const c = r.centroid;
      const y = c && c.minX > 0 && c.maxX < 399 ? 1 - (c.cx + 0.5) / 200 : null;
      results.push({ label: `ext-lo ${name} v=${v}`, v, cx: c ? c.cx : null, y: y == null ? null : Number(y.toFixed(4)) });
      console.log(`ext-lo ${name} v=${v}`.padEnd(26) + ` cx=${c ? c.cx.toFixed(2) : 'none'} => y=${y == null ? 'clipped' : y.toFixed(4)}`);
    }
  }
  // elastic + cubicValue nested interpolators on a range mapper (out 0..300 -> x = 300*y)
  const elasticXml = `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="300" interpolationType="elastic" name="Map" id="0:20">\n        <ElasticInterpolator easingValue="1" amplitude="1" period="0.4"/>\n    </DataConverterRangeMapper>`;
  for (const v of [0.25, 0.5, 0.75, 1.25, -0.25]) {
    const r = run(doc, elasticXml, v);
    const c = r.centroid;
    const y = c && c.minX > 0 && c.maxX < 399 ? (c.cx + 0.5) / 300 : null;
    results.push({ label: `elastic v=${v}`, v, cx: c ? c.cx : null, y: y == null ? null : Number(y.toFixed(4)) });
    console.log(`elastic v=${v}`.padEnd(26) + ` cx=${c ? c.cx.toFixed(2) : 'none'} => y=${y == null ? 'clipped' : y.toFixed(4)}`);
  }
  const cvXml = (e, i0 = 0, i1 = 400) => `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="${i0}" maxOutput="${i1}" interpolationType="cubicValue" name="Map" id="0:20">\n        <CubicValueInterpolator x1="${e[0]}" y1="${e[1]}" x2="${e[2]}" y2="${e[3]}"/>\n    </DataConverterRangeMapper>`;
  for (const v of [0.25, 0.5, 0.75, 1.25, -0.25]) {
    const r = run(doc, cvXml([0.42, 0, 0.58, 1]), v);
    const c = r.centroid;
    results.push({ label: `cubicValue v=${v}`, v, status: r.status, cx: c ? c.cx : null, err: r.err });
    console.log(`cubicValue v=${v}`.padEnd(26) + ` cli=${r.status} cx=${c ? c.cx.toFixed(2) : 'none'} ${r.err}`);
  }
  // range mapper with modulo + hold
  row('hold+modulo v=1.25', run(doc, `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" modulo="true" interpolationType="hold" name="Map" id="0:20"/>`, 1.25), 1.25);
  row('hold v=0.0 (modulo)', run(doc, `<DataConverterRangeMapper minInput="0" maxInput="1" minOutput="0" maxOutput="400" modulo="true" interpolationType="hold" name="Map" id="0:20"/>`, 0), 0);
}

if (only === 'prec') {
  // Precision probes: chain op -> rangeMapper(-4..4 -> 0..400) in a DataConverterGroup so small / negative /
  // radian outputs land on the widest possible part of the artboard (out = cx/50 - 4 approximately).
  const { doc } = baseDoc({});
  const chain = (opXml) => `<DataConverterGroup name="G" id="0:20">\n        <DataConverterGroupItem converterId="0:900"/>\n        <DataConverterGroupItem converterId="0:901"/>\n    </DataConverterGroup>\n    ${opXml.replace('id="0:20"', 'id="0:900"')}\n    <DataConverterRangeMapper minInput="-4" maxInput="4" minOutput="0" maxOutput="400" name="Scale" id="0:901"/>`;
  const opXml = (op, b) => `<DataConverterOperationValue operationType="${op}" operationValue="${b}" name="Op" id="0:20"/>`;
  const cases = [
    ['atangent2', 8.6, 2], ['atangent2', 2, 8.6], ['atangent2', -8.6, 2], ['atangent2', -2, -8.6],
    ['acosine', 0.6, 0], ['asine', 0.6, 0], ['cosine', 0.6, 0], ['sine', 0.6, 0], ['tangent', 0.6, 0], ['atangent', 0.6, 0],
    ['log', 20, 10], ['exp', 0.6, 0], ['power', 0.6, 2], ['squareRoot', 0.36, 0],
    ['round', 2.5, 0], ['round', 3.5, 0], ['round', -2.5, 0], ['floor', 2.7, 0], ['ceil', 2.1, 0],
    ['modulo', -0.6, 2], ['divide', 0.6, 0],
  ];
  for (const [op, v, b] of cases) {
    const r = run(doc, chain(opXml(op, b)), v);
    const c = r.centroid;
    const out = c && c.minX > 0 && c.maxX < 399 ? (c.cx + 0.5) / 50 - 4 : null;
    results.push({ label: `prec ${op}(${v},${b})`, op, v, b, status: r.status, cx: c ? Number(c.cx.toFixed(2)) : null, out: out == null ? null : Number(out.toFixed(3)), span: c ? [c.minX, c.maxX] : null, err: r.err });
    console.log(`prec ${op}(${v}, ${b})`.padEnd(30) + ` cli=${r.status} cx=${c ? c.cx.toFixed(2) : 'none'} x=[${c ? c.minX + '..' + c.maxX : '-'}] => outâ‰ˆ${out == null ? 'clipped/none' : out.toFixed(3)} ${r.err}`);
  }
}

writeFileSync(resolve(root, 'results.json'), JSON.stringify(results, null, 1), 'utf8');
if (clone) console.log('clone comparison not wired in this probe');
