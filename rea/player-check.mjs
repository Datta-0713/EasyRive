// Build a sample document and export it through the real buildPlayerHtml(), so the standalone
// player can be loaded in headless Chrome by a capture scenario (rea/scenarios/player.json).
// Usage: node rea/player-check.mjs  ->  writes rea/.tmp/player-check/player.html + project.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnimation, createInitialProject, createShape, createStateMachine } from '../src/editor/model.js';
import { buildPlayerHtml } from '../src/editor/player.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '.tmp', 'player-check');
mkdirSync(outDir, { recursive: true });

const p = createInitialProject();
const box = createShape('rect', 180, 180, 140, 140, '#ff6a1a', { name: 'Box', radius: 18 });
const badge = createShape('star', 440, 110, 120, 120, '#a5ff2a', { name: 'Badge' });
p.layers = [badge, box];
p.viewModels = [{ id: 'vm-1', name: 'Control', props: [{ id: 'vp-1', name: 'fade', type: 'number', value: 55 }] }];
box.bindings = [{ prop: 'opacity', vmId: 'vm-1', propId: 'vp-1' }];

const idle = createAnimation('Idle', 2000);
const spin = createAnimation('Spin', 1500);
idle.tracks[box.id] = { y: [{ t: 0, value: 180, ease: 'easeInOut', mode: 'bezier' }, { t: 0.5, value: 130, ease: 'easeInOut', mode: 'bezier' }, { t: 1, value: 180, ease: 'easeInOut', mode: 'bezier' }] };
spin.tracks[badge.id] = { rotation: [{ t: 0, value: 0, ease: 'linear', mode: 'linear' }, { t: 1, value: 360, ease: 'linear', mode: 'linear' }] };
spin.tracks[box.id] = { scaleX: [{ t: 0, value: 1, ease: 'easeInOut', mode: 'bezier' }, { t: 0.5, value: 1.3, ease: 'easeInOut', mode: 'bezier' }, { t: 1, value: 1, ease: 'easeInOut', mode: 'bezier' }], scaleY: [{ t: 0, value: 1, ease: 'easeInOut', mode: 'bezier' }, { t: 0.5, value: 1.3, ease: 'easeInOut', mode: 'bezier' }, { t: 1, value: 1, ease: 'easeInOut', mode: 'bezier' }] };
p.animations = [idle, spin];
const sm = createStateMachine(idle.id);
sm.inputs = [{ id: 'inp-go', name: 'go', type: 'trigger', value: false }];
sm.transitions = [...(sm.transitions || []), { id: 'tr-go', from: 'any', to: spin.id, condition: 'trigger', inputId: 'inp-go' }];
p.stateMachine = sm;
p.name = 'Player check';

const html = buildPlayerHtml(p);
writeFileSync(join(outDir, 'player.html'), html, 'utf8');
writeFileSync(join(outDir, 'project.json'), JSON.stringify(p, null, 2), 'utf8');
console.log('player.html', html.length, 'chars · layers', p.layers.length, '· transitions', sm.transitions.length);
