const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const storeSource = fs.readFileSync(path.join(__dirname, '..', 'js', 'store.js'), 'utf8');

async function migrationCount(hostname, serverSeeded = false) {
  let migrations = 0;
  const collections = [
    'users', 'departments', 'scr_requests', 'workflow_stages', 'approvals',
    'feedback', 'notifications', 'development_updates', 'audit_log', 'sla_config'
  ];
  const snapshot = { _meta: serverSeeded ? { seeded: true } : {} };
  collections.forEach((collection) => { snapshot[collection] = []; });

  const context = {
    window: { location: { hostname } },
    localStorage: { getItem: (key) => key === 'scr_seeded' ? 'true' : null },
    fetch: async () => ({ status: 200, ok: true, json: async () => snapshot })
  };
  vm.createContext(context);
  vm.runInContext(`${storeSource}\nglobalThis.Store = Store;`, context);
  context.Store._migrateLocalStorageToServer = async () => { migrations += 1; };
  await context.Store.hydrate();
  return migrations;
}

(async () => {
  assert.equal(await migrationCount('localhost'), 0);
  assert.equal(await migrationCount('127.0.0.1'), 0);
  assert.equal(await migrationCount('10.10.27.169'), 1);
  assert.equal(await migrationCount('10.10.27.169', true), 0);
  console.log('Store migration isolation tests passed.');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
