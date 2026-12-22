import assert from 'node:assert/strict';
import test from 'node:test';
import { isRefreshCredentialRejected } from '../frontend/src/lib/auth-refresh-policy';

test('refresh credential rejection expires the current session', () => {
    assert.equal(isRefreshCredentialRejected({ response: { status: 401 } }), true);
    assert.equal(isRefreshCredentialRejected({ response: { status: 403 } }), true);
});

test('temporary refresh failures preserve the session for recovery', () => {
    assert.equal(isRefreshCredentialRejected({ response: { status: 500 } }), false);
    assert.equal(isRefreshCredentialRejected({ response: { status: 503 } }), false);
    assert.equal(isRefreshCredentialRejected({ message: 'Network Error' }), false);
    assert.equal(isRefreshCredentialRejected(null), false);
});
