import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CoursesService } from '../src/courses/courses.service';

function makeService() {
    const opening = {
        id: 'opening-1',
        instructorId: 'batch-instructor',
        archivedAt: null,
        instructorGrants: [],
        course: { instructorId: 'course-owner' },
    };
    const service = Object.create(CoursesService.prototype) as CoursesService;
    (service as any).prisma = {
        courseOpening: {
            findUnique: async () => opening,
        },
    };
    return service;
}

describe('course owner opening authorization', () => {
    test('course owner can manage live-session resources when explicitly allowed', async () => {
        const service = makeService();

        const opening = await service.assertCanManageOpening(
            'opening-1',
            'course-owner',
            Role.INSTRUCTOR,
            'canManageSessions',
            true,
        );

        assert.equal(opening.id, 'opening-1');
    });

    test('course owner is not granted unrelated opening permissions by default', async () => {
        const service = makeService();

        await assert.rejects(
            () => service.assertCanManageOpening(
                'opening-1',
                'course-owner',
                Role.INSTRUCTOR,
                'canManageSessions',
            ),
            ForbiddenException,
        );
    });
});
