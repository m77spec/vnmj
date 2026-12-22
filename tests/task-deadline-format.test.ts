import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, isAfterDeadline } from '../frontend/src/lib/format';

describe('task deadline dates', () => {
    const dueDate = '2026-12-21T00:00:00.000Z';

    test('a submission on the due date is not marked late', () => {
        assert.equal(isAfterDeadline('2026-12-21T23:59:59.999Z', dueDate), false);
    });

    test('a submission after the due date is marked late', () => {
        assert.equal(isAfterDeadline('2026-12-22T00:00:00.000Z', dueDate), true);
    });

    test('missing or invalid dates are not treated as late', () => {
        assert.equal(isAfterDeadline('2026-12-22T00:00:00.000Z', null), false);
        assert.equal(isAfterDeadline('not-a-date', dueDate), false);
        assert.equal(isAfterDeadline('2026-12-22T00:00:00.000Z', 'not-a-date'), false);
    });

    test('deadline display uses the stored calendar date in UTC', () => {
        assert.equal(formatDate(dueDate, { locale: 'en', timeZone: 'UTC' }), 'December 21, 2026');
    });
});
