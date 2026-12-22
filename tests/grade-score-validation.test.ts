import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Role } from '@prisma/client';
import { GradesService } from '../src/grades/grades.service';

function makeHarness() {
    const writes: unknown[] = [];
    const prisma: any = {
        enrollment: {
            findUnique: async () => ({ id: 'enrollment-1', openingId: null }),
        },
        assessment: {
            findUnique: async () => ({ id: 'assessment-1', openingId: null, maxScore: 10 }),
        },
        grade: {
            upsert: async (args: unknown) => {
                writes.push(args);
                return args;
            },
        },
    };
    const audit: any = { logAction: async () => undefined };
    const courses: any = {};
    return {
        service: new GradesService(prisma, audit, courses),
        writes,
    };
}

describe('assessment grade validation', () => {
    test('rejects non-finite, negative, and above-maximum scores without writing', async () => {
        const { service, writes } = makeHarness();

        for (const score of [-1, 10.01, Number.NaN, Number.POSITIVE_INFINITY]) {
            await assert.rejects(
                () => service.upsertGrade(
                    { enrollmentId: 'enrollment-1', assessmentId: 'assessment-1', score },
                    'admin-1',
                    Role.ADMIN,
                ),
                /score|numeric/i,
            );
        }

        assert.equal(writes.length, 0);
    });

    test('accepts zero and the assessment maximum', async () => {
        for (const score of [0, 10]) {
            const { service, writes } = makeHarness();
            await service.upsertGrade(
                { enrollmentId: 'enrollment-1', assessmentId: 'assessment-1', score },
                'admin-1',
                Role.ADMIN,
            );
            assert.equal(writes.length, 1);
        }
    });
});
