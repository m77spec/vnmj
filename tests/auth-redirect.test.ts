import assert from 'node:assert/strict';
import test from 'node:test';
import { getLoginRedirectUrl, getPostAuthRedirect } from '../frontend/src/lib/auth-redirect';

test('login redirect preserves the requested internal page and query', () => {
    assert.equal(
        getLoginRedirectUrl('/dashboard/courses/course-42/player', '?lesson=3'),
        '/login?redirect=%2Fdashboard%2Fcourses%2Fcourse-42%2Fplayer%3Flesson%3D3',
    );
    assert.equal(
        getLoginRedirectUrl('/dashboard/courses/course-42/player', '?lesson=3', true),
        '/login?redirect=%2Fdashboard%2Fcourses%2Fcourse-42%2Fplayer%3Flesson%3D3&sessionExpired=1',
    );
});

test('login redirect does not loop from login or registration pages', () => {
    assert.equal(getLoginRedirectUrl('/login', '?redirect=%2Fdashboard'), '/login');
    assert.equal(getLoginRedirectUrl('/register', '?step=2'), '/login');
    assert.equal(getLoginRedirectUrl('/login', '', true), '/login?sessionExpired=1');
});

test('post-auth redirects reject external and malformed destinations', () => {
    assert.equal(getPostAuthRedirect('//example.com'), '/dashboard');
    assert.equal(getPostAuthRedirect('/\\example.com'), '/dashboard');
    assert.equal(getPostAuthRedirect('/dashboard?tab=messages'), '/dashboard?tab=messages');
});
