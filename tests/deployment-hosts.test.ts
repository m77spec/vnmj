import assert from 'node:assert/strict';
import test from 'node:test';
import { isAdminFrontendHost } from '../frontend/src/lib/deployment-hosts';

test('admin frontend host recognition accepts only the canonical admin host', () => {
    assert.equal(isAdminFrontendHost('admin.laxacyber.com'), true);
    for (const host of [
        'panel-25dfc5e1b24e43c4af73e4c0e2d6e259.laxalab.com',
        'admin.laxalab.com',
        'm.o2.h.laxalab.com',
    ]) {
        assert.equal(isAdminFrontendHost(host), false, `${host} must not be treated as an admin host`);
    }
});

test('admin frontend host recognition normalizes case and ports without matching lookalikes', () => {
    assert.equal(isAdminFrontendHost('ADMIN.LAXACYBER.COM:443'), true);
    assert.equal(isAdminFrontendHost('not-admin.laxacyber.com'), false);
    assert.equal(isAdminFrontendHost('laxacyber.com'), false);
});
