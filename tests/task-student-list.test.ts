import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { TasksService } from '../src/tasks/tasks.service';
import { ForbiddenException } from '@nestjs/common';
import { EnrollmentStatus, Role } from '@prisma/client';

describe('student task batch resolution', () => {
    test('resolves a legacy enrollment to the single course opening', async () => {
        let enrollmentQuery: any;
        const service = new TasksService(
            {
                enrollment: {
                    findFirst: async (args: any) => {
                        enrollmentQuery = args;
                        return { openingId: null };
                    },
                },
                courseOpening: {
                    findMany: async () => [{ id: 'opening-1' }],
                },
            } as any,
            {} as any,
            {} as any,
            {} as any,
        );

        assert.equal(await service.getStudentOpeningId('student-1', 'course-1'), 'opening-1');
        assert.equal(enrollmentQuery.where.status, EnrollmentStatus.APPROVED);
    });

    test('does not guess a batch when a legacy enrollment has multiple openings', async () => {
        const service = new TasksService(
            {
                enrollment: {
                    findFirst: async () => ({ openingId: null }),
                },
                courseOpening: {
                    findMany: async () => [{ id: 'opening-1' }, { id: 'opening-2' }],
                },
            } as any,
            {} as any,
            {} as any,
            {} as any,
        );

        assert.equal(await service.getStudentOpeningId('student-1', 'course-1'), null);
    });

    test('reserved students cannot list tasks for the opening', async () => {
        const enrollmentQueries: any[] = [];
        const service = new TasksService(
            {
                courseOpening: {
                    findUnique: async () => ({ id: 'opening-1', courseId: 'course-1' }),
                },
                enrollment: {
                    findFirst: async (args: any) => {
                        enrollmentQueries.push(args);
                        return null;
                    },
                    findMany: async (args: any) => {
                        enrollmentQueries.push(args);
                        return [];
                    },
                },
            } as any,
            {} as any,
            {} as any,
            {} as any,
        );

        await assert.rejects(
            () => service.listTasks('opening-1', 'student-1', Role.STUDENT),
            ForbiddenException,
        );
        assert.ok(enrollmentQueries.length > 0);
        assert.ok(enrollmentQueries.every((query) => query.where.status === EnrollmentStatus.APPROVED));
    });
});
