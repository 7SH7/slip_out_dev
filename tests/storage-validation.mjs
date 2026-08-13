import assert from 'node:assert/strict';
import { cleanClientId, cleanCode, validateSharedMap } from '../api/lib/storage.js';

const base = {
  id: 'cm_storage_test',
  name: 'STORAGE TEST',
  difficulty: 3,
  createdAt: '2026-08-13T00:00:00.000Z',
  verifiedAt: '2026-08-13T00:01:00.000Z',
  verified: true,
  tags: ['coop', 'coop', 'short', 'unknown', 'precision', 'trap'],
  layout: {
    spawn: { x: 400, y: 800 },
    exit: { x: 8200, y: 800, r: 118 },
    floors: [{ type: 'ice', x: 80, y: 180, w: 8440, h: 1240 }],
    objects: [{ type: 'pillar', x: 1800, y: 800 }]
  }
};

const clean = validateSharedMap(base);
assert.ok(clean, 'A verified, bounded map should be accepted.');
assert.deepEqual(clean.tags, ['coop', 'short', 'precision'], 'Tags should be deduplicated, allow-listed and capped at three.');
assert.equal(validateSharedMap({ ...base, layout: { ...base.layout, floors: [] } }), null, 'Floorless maps must not reach shared storage.');
assert.equal(validateSharedMap({ ...base, layout: { ...base.layout, objects: [{ type: 'script', x: 500, y: 500 }] } }), null, 'Unknown object types must be rejected.');
assert.equal(validateSharedMap({ ...base, layout: { ...base.layout, exit: { x: 9000, y: 800 } } }), null, 'Out-of-world coordinates must be rejected.');
assert.equal(cleanCode('a2b3c4d'), 'A2B3C4');
assert.equal(cleanClientId('device_client-123'), 'device_client-123');

console.log(JSON.stringify({ ok: true, tags: clean.tags, floors: clean.layout.floors.length, objects: clean.layout.objects.length }));
