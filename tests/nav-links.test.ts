import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { getActiveNavLink, isNavLinkActive, type NavLink } from '../frontend/src/lib/nav-links';

const links = [
    { name: 'Profile', href: '/dashboard/profile', icon: null, roles: [] },
    { name: 'Certificates', href: '/dashboard/profile?tab=certificates', icon: null, roles: [] },
    { name: 'Signature', href: '/dashboard/instructor-profile?tab=signature', icon: null, roles: [] },
    { name: 'Instructor profile', href: '/dashboard/instructor-profile', icon: null, roles: [] },
    { name: 'Users', href: '/dashboard/admin/users', icon: null, roles: [] },
    { name: 'Students', href: '/dashboard/admin/users/students', icon: null, roles: [] },
] as unknown as NavLink[];

describe('active navigation links', () => {
    test('selects a matching tab link instead of its base profile link', () => {
        assert.equal(isNavLinkActive('/dashboard/profile', links[0], links, 'tab=certificates'), false);
        assert.equal(isNavLinkActive('/dashboard/profile', links[1], links, 'tab=certificates'), true);
        assert.equal(getActiveNavLink('/dashboard/profile', links, 'tab=certificates')?.name, 'Certificates');
    });

    test('keeps the profile active when no special tab matches', () => {
        assert.equal(isNavLinkActive('/dashboard/profile', links[0], links, 'tab=security'), true);
        assert.equal(isNavLinkActive('/dashboard/profile', links[1], links, 'tab=security'), false);
    });

    test('selects the instructor signature tab and preserves nested route matching', () => {
        assert.equal(getActiveNavLink('/dashboard/instructor-profile', links, 'tab=signature')?.name, 'Signature');
        assert.equal(getActiveNavLink('/dashboard/admin/users/students', links)?.name, 'Students');
        assert.equal(isNavLinkActive('/dashboard/admin/users/students', links[4], links), false);
    });
});
