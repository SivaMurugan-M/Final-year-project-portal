import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDraftStorageKey,
  clearAllAdminDrafts,
  purgeOtherAdminDrafts,
  readActiveEditEntity,
  readAdminDraft,
  removeAdminDraft,
  writeActiveEditEntity,
  writeAdminDraft
} from '../src/utils/adminDrafts.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(index) {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
}

test('Admin drafts are isolated by admin identity, form type, and project ID', () => {
  globalThis.sessionStorage = createMemoryStorage();

  const adminA = { id: 1, username: 'adminA' };
  const adminB = { id: 2, username: 'adminB' };

  assert.equal(readAdminDraft(null, 'project', 'new'), null);

  writeAdminDraft(adminA, 'project', 'new', {
    domainId: '3',
    title: 'AI Traffic Optimizer',
    abstract: 'Draft abstract copied from external document.'
  });
  writeAdminDraft(adminA, 'project', '42', {
    domainId: '3',
    title: 'Edited Project 42',
    abstract: 'Updated abstract for existing project 42.'
  });
  writeAdminDraft(adminA, 'domain', 'new', {
    name: 'Quantum Computing',
    description: 'Post-quantum algorithms and simulators'
  });

  // Same admin restores exact drafts per form & project ID
  const restoredNewProj = readAdminDraft(adminA, 'project', 'new');
  assert.equal(restoredNewProj.title, 'AI Traffic Optimizer');
  assert.equal(restoredNewProj.abstract, 'Draft abstract copied from external document.');

  const restoredEditProj = readAdminDraft(adminA, 'project', '42');
  assert.equal(restoredEditProj.title, 'Edited Project 42');

  const restoredDomain = readAdminDraft(adminA, 'domain', 'new');
  assert.equal(restoredDomain.name, 'Quantum Computing');

  // Another admin never sees adminA's drafts
  assert.equal(readAdminDraft(adminB, 'project', 'new'), null);
  assert.equal(readAdminDraft(adminB, 'project', '42'), null);
  assert.equal(readAdminDraft(adminB, 'domain', 'new'), null);

  // Purging when adminB authenticates removes adminA's drafts while preserving adminB's
  writeAdminDraft(adminB, 'project', 'new', {
    domainId: '1',
    title: 'Admin B Draft',
    abstract: 'Isolated draft for admin B.'
  });
  purgeOtherAdminDrafts(adminB);
  assert.equal(readAdminDraft(adminA, 'project', 'new'), null);
  assert.equal(readAdminDraft(adminB, 'project', 'new').title, 'Admin B Draft');

  // Keys contain no passwords or CSRF/session tokens
  const key = buildDraftStorageKey(adminB, 'project', 'new');
  const raw = globalThis.sessionStorage.getItem(key);
  assert.ok(!raw.includes('password'));
  assert.ok(!raw.includes('csrfToken'));
});

test('Clearing a saved draft or logging out removes stored drafts safely', () => {
  globalThis.sessionStorage = createMemoryStorage();
  const admin = { id: 1, username: 'admin' };

  writeAdminDraft(admin, 'project', 'new', { domainId: '1', title: 'Draft Title', abstract: 'Draft Abstract' });
  writeAdminDraft(admin, 'domain', 'new', { name: 'Edge AI', description: 'TinyML systems' });
  writeActiveEditEntity(admin, 'project', '15');
  assert.equal(readActiveEditEntity(admin, 'project'), '15');

  // Removing saved project draft does not remove unrelated domain draft
  removeAdminDraft(admin, 'project', 'new');
  assert.equal(readAdminDraft(admin, 'project', 'new'), null);
  assert.equal(readAdminDraft(admin, 'domain', 'new').name, 'Edge AI');

  // Explicit logout clears all admin drafts and active edit markers
  clearAllAdminDrafts();
  assert.equal(readAdminDraft(admin, 'domain', 'new'), null);
  assert.equal(readActiveEditEntity(admin, 'project'), null);
});
