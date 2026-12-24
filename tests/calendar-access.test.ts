import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CalendarService } from '../src/calendar/calendar.service';

function makeService(opening: any, approved = false) {
    const prisma: any = {
        courseOpening: {
            findUnique: async () => opening,
        },
        enrollment: {
            findFirst: async () => approved ? { id: 'enrollment-1' } : null,
        },
        calendarEvent: {
            findMany: async () => [{ id: 'event-1', titleAr: 'جلسة', openingId: 'opening-1' }],
            create: async ({ data }: any) => ({ id: 'event-2', ...data }),
            findUnique: async () => ({ id: 'event-1', openingId: 'opening-1' }),
            delete: async ({ where }: any) => ({ id: where.id }),
        },
    };
    return new CalendarService(prisma, { logAction: async () => undefined } as any);
}

describe('calendar opening authorization', () => {
    test('an approved student can read their opening calendar', async () => {
        const service = makeService({ id: 'opening-1', instructorId: 'instructor-1', course: { instructorId: 'owner-1' } }, true);
        const events = await service.listEventsForOpening('opening-1', 'student-1', Role.STUDENT);
        assert.equal(events.length, 1);
    });

    test('a reserved or unapproved student cannot read an opening calendar', async () => {
        const service = makeService({ id: 'opening-1', instructorId: 'instructor-1', course: { instructorId: 'owner-1' } }, false);
        await assert.rejects(
            () => service.listEventsForOpening('opening-1', 'student-1', Role.STUDENT),
            ForbiddenException,
        );
    });

    test('an unrelated instructor cannot read the opening calendar', async () => {
        const service = makeService({ id: 'opening-1', instructorId: 'instructor-1', course: { instructorId: 'owner-1' } });
        await assert.rejects(
            () => service.listEventsForOpening('opening-1', 'stranger', Role.INSTRUCTOR),
            ForbiddenException,
        );
    });

    test('the course owner can create a calendar event for the opening', async () => {
        const service = makeService({
            id: 'opening-1',
            instructorId: 'batch-instructor',
            course: { instructorId: 'course-owner' },
        });
        const event = await service.createEvent('opening-1', {
            titleAr: 'موعد',
            titleEn: 'Event',
            startsAt: '2026-10-07T19:00:00.000Z',
            endsAt: '2026-10-07T20:00:00.000Z',
        }, 'course-owner', Role.INSTRUCTOR);

        assert.equal(event.openingId, 'opening-1');
    });

    test('the course owner can delete a calendar event for the opening', async () => {
        const service = makeService({
            id: 'opening-1',
            instructorId: 'batch-instructor',
            course: { instructorId: 'course-owner' },
        });

        assert.deepEqual(
            await service.deleteEvent('event-1', 'course-owner', Role.INSTRUCTOR),
            { ok: true },
        );
    });

    test('unknown openings are not disclosed', async () => {
        const service = makeService(null);
        await assert.rejects(
            () => service.listEventsForOpening('missing', 'student-1', Role.STUDENT),
            NotFoundException,
        );
    });
});
