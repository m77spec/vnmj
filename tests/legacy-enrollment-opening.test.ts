import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { EnrollmentStatus } from '@prisma/client';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';

function makeService(options?: { canClaimSeat?: boolean; openingCourseId?: string }) {
    const enrollment: any = {
        id: 'enrollment-1',
        studentId: 'student-1',
        courseId: 'course-1',
        openingId: null,
        status: EnrollmentStatus.APPROVED,
    };
    const calls: string[] = [];
    const tx: any = {
        $queryRaw: async () => options?.canClaimSeat === false ? [] : [{ id: 'opening-1' }],
        enrollment: {
            updateMany: async ({ where, data }: any) => {
                if (
                    enrollment.id !== where.id ||
                    enrollment.status !== where.status ||
                    enrollment.openingId !== where.openingId
                ) return { count: 0 };
                Object.assign(enrollment, data);
                return { count: 1 };
            },
            findUniqueOrThrow: async () => ({ ...enrollment }),
        },
    };
    const prisma: any = {
        enrollment: {
            findUnique: async () => ({ ...enrollment }),
        },
        courseOpening: {
            findUnique: async () => ({
                id: 'opening-1',
                courseId: options?.openingCourseId ?? 'course-1',
            }),
        },
        $transaction: async (callback: (client: any) => Promise<unknown>) => {
            const before = { ...enrollment };
            try {
                return await callback(tx);
            } catch (error) {
                Object.assign(enrollment, before);
                throw error;
            }
        },
    };
    const service = new EnrollmentsService(
        prisma,
        { logAction: async () => calls.push('audit') } as any,
        {} as any,
        {
            getOrCreateRoomForOpening: async () => ({ id: 'room-1' }),
            syncRoomMembers: async () => calls.push('chat-sync'),
        } as any,
        {} as any,
        {} as any,
        {} as any,
    );
    return { service, enrollment, calls };
}

describe('legacy enrollment opening assignment', () => {
    test('staff-selected opening is stored, seat is claimed, and chat membership is refreshed', async () => {
        const { service, calls } = makeService();
        const result = await service.assignLegacyEnrollmentOpening('enrollment-1', 'opening-1', 'admin-1');

        assert.equal(result.openingId, 'opening-1');
        assert.deepEqual(calls, ['audit', 'chat-sync']);
    });

    test('refuses to assign an opening from another course', async () => {
        const { service, enrollment } = makeService({ openingCourseId: 'different-course' });

        await assert.rejects(
            () => service.assignLegacyEnrollmentOpening('enrollment-1', 'opening-1', 'admin-1'),
            BadRequestException,
        );
        assert.equal(enrollment.openingId, null);
    });

    test('does not leave an assignment behind if the batch has no available seat', async () => {
        const { service, enrollment } = makeService({ canClaimSeat: false });

        await assert.rejects(
            () => service.assignLegacyEnrollmentOpening('enrollment-1', 'opening-1', 'admin-1'),
        );
        assert.equal(enrollment.openingId, null);
    });
});
