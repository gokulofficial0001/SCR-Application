const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'js', 'scr-manager.js'), 'utf8');
let resolveSave;
let storeCalls = 0;
let workflowWrites = 0;
let auditWrites = 0;
let notificationWrites = 0;

const context = vm.createContext({
  Auth: {
    currentUser: () => ({ id: 'user-1', name: 'Test Requester' })
  },
  Store: {
    getAll: () => [],
    addSCR: () => {
      storeCalls++;
      return new Promise(resolve => { resolveSave = resolve; });
    },
    add: () => { workflowWrites++; }
  },
  Utils: {
    similarity: () => 0,
    today: () => '2026-12-10',
    nowISO: () => '2026-12-10T00:00:00.000Z'
  },
  Audit: {
    log: () => { auditWrites++; }
  },
  Notifications: {
    notifySCRCreated: () => { notificationWrites++; }
  }
});

vm.runInContext(`${source}\nglobalThis.__SCRManager = SCRManager;`, context);
const manager = context.__SCRManager;
const data = {
  description: 'Concurrency test request',
  moduleName: 'Test module',
  requestType: 'New',
  department: 'IT'
};

async function run() {
  const firstSubmission = manager.createSCR(data);
  assert.equal(storeCalls, 1, 'first submission should reach Store.addSCR');

  const secondSubmission = await manager.createSCR(data);
  assert.equal(secondSubmission.duplicateSubmit, true, 'concurrent submit should be ignored');
  assert.equal(storeCalls, 1, 'concurrent submit must not create another SCR');

  resolveSave({ scr: { id: 'scr-1', scrNumber: '177' }, pending: false });
  const result = await firstSubmission;
  assert.equal(result.success, true);
  assert.equal(workflowWrites, 1, 'only one workflow row should be added');
  assert.equal(auditWrites, 1, 'only one creation audit should be written');
  assert.equal(notificationWrites, 1, 'only one notification batch should be created');

  context.Store.addSCR = async () => {
    storeCalls++;
    throw new Error('simulated server failure');
  };
  await assert.rejects(manager.createSCR(data), /simulated server failure/);
  assert.equal(manager._createInProgress, false, 'failed save should release the guard');

  context.Store.addSCR = async () => {
    storeCalls++;
    return { scr: { id: 'scr-2', scrNumber: '178' }, pending: false };
  };
  const retryResult = await manager.createSCR(data);
  assert.equal(retryResult.success, true, 'a later retry should be allowed');
  assert.equal(storeCalls, 3);

  console.log('Requester concurrent-submit guard tests passed.');
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
