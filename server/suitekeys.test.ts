import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db.ts';
import { createChannel, getSecret, setGithubToken } from './notify.ts';
import { setSuiteKeysFile, suiteManaged } from './suitekeys.ts';

test('SWSuite shared keys win over the secrets table, by name and by channel kind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'swunja-keys-'));
  const file = join(dir, 'secrets.json');
  setSuiteKeysFile(join(dir, 'missing', 'secrets.json'));
  const db = openDb(':memory:');
  assert.equal(suiteManaged(), false);
  setGithubToken(db, 'local-token');
  assert.equal(getSecret(db, 'github_token'), 'local-token');
  // a Gotify channel needs a token; inside the suite the shared one is enough
  assert.throws(() => createChannel(db, { name: 'g', kind: 'gotify', config: { url: 'http://gotify.lan' } }), /app token/);

  setSuiteKeysFile(file);
  writeFileSync(file, JSON.stringify({ GITHUB_TOKEN: 'suite-token', GOTIFY_TOKEN: 'suite-gotify', UNIFI_API_KEY: '' }));
  assert.equal(suiteManaged(), true);
  assert.equal(getSecret(db, 'github_token'), 'suite-token');
  const g = createChannel(db, { name: 'g', kind: 'gotify', config: { url: 'http://gotify.lan' } });
  assert.equal(g.has_secret, true);
  assert.equal(getSecret(db, `channel:${g.id}`), 'suite-gotify');
  const w = createChannel(db, { name: 'w', kind: 'webhook', config: { url: 'http://hook.lan' }, secret: 'own' });
  assert.equal(getSecret(db, `channel:${w.id}`), 'own'); // webhooks keep their own token
  assert.equal(getSecret(db, 'unifi'), null); // empty in the suite and nothing saved here
  setSuiteKeysFile(join(dir, 'missing', 'secrets.json'));
});
