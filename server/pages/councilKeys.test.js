import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { councilKeys } from './councilKeys.js';

test('a council that was public gets a new key once, loses its public file and keeps the old key for its films', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'council-keys-')), code = 'a-test-council-code';
  try {
    const first = councilKeys(dir, code);
    assert.deepEqual(councilKeys(dir, code), first);                       // stable from pass to pass
    fs.writeFileSync(path.join(dir, 'council.json'), '{}');
    const next = councilKeys(dir, code);
    assert.equal(fs.existsSync(path.join(dir, 'council.json')), false);
    assert.notEqual(next.salt, first.salt);
    assert.notDeepEqual(next.key, first.key);
    assert.deepEqual(next.old, { [first.salt]: first.key });
    assert.deepEqual(councilKeys(dir, code), next);                        // changed once, not every pass
    fs.writeFileSync(path.join(dir, 'council.json'), '{}');
    assert.equal(councilKeys(dir, ''), null);
    assert.equal(fs.existsSync(path.join(dir, 'council.json')), false);    // never left public, even without a code
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
