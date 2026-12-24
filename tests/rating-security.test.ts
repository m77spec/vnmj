import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RatingsService } from '../src/ratings/ratings.service';
import { ReviewsService } from '../src/lms/reviews.service';

test('instructor ratings require an approved enrollment and an integer score', async () => {
    const writes: unknown[] = [];
    let enrollmentLookups = 0;
    const prisma = {
        course: {
            findUnique: async () => ({ id: 'course-1', instructorId: 'instructor-1', archivedAt: null }),
        },
        enrollment: {
            findUnique: async () => {
                enrollmentLookups += 1;
                return { status: 'APPROVED' };
            },
        },
        instructorRating: {
            upsert: async (args: unknown) => {
                writes.push(args);
                return { rating: 4 };
            },
        },
    };
    const service = new RatingsService(prisma as never, { logAction: async () => undefined } as never);

    for (const rating of [0, 2.5, 6, NaN]) {
        await assert.rejects(
            () => service.rateInstructor('course-1', { rating }, 'student-1'),
            BadRequestException,
        );
    }
    assert.equal(enrollmentLookups, 0);

    const approvedPrisma = {
        ...prisma,
        enrollment: { findUnique: async () => ({ status: 'PENDING' }) },
    };
    const unauthorizedService = new RatingsService(approvedPrisma as never, { logAction: async () => undefined } as never);
    await assert.rejects(
        () => unauthorizedService.rateInstructor('course-1', { rating: 4 }, 'student-1'),
        ForbiddenException,
    );
    assert.equal(writes.length, 0);
});

test('approved students can rate and can retrieve only their own rating', async () => {
    let saved: Record<string, unknown> | undefined;
    let privateSelect: Record<string, unknown> | undefined;
    const prisma = {
        course: {
            findUnique: async () => ({ id: 'course-1', instructorId: 'instructor-1', archivedAt: null }),
        },
        enrollment: {
            findUnique: async () => ({ status: 'APPROVED' }),
        },
        instructorRating: {
            upsert: async ({ create }: { create: Record<string, unknown> }) => {
                saved = create;
                return create;
            },
            findUnique: async ({ select }: { select: Record<string, unknown> }) => {
                privateSelect = select;
                return { rating: 4, commentAr: 'جيد', commentEn: 'Good' };
            },
        },
    };
    const service = new RatingsService(prisma as never, { logAction: async () => undefined } as never);

    await service.rateInstructor('course-1', { rating: 4, commentEn: '  Good  ' }, 'student-1');
    assert.equal(saved?.instructorId, 'instructor-1');
    assert.equal(saved?.commentEn, 'Good');

    const mine = await service.getMyCourseRating('course-1', 'student-1');
    assert.equal(mine?.rating, 4);
    assert.deepEqual(privateSelect, { rating: true, commentAr: true, commentEn: true, createdAt: true });
});

test('public instructor ratings and course reviews omit account identifiers', async () => {
    const instructorSelects: Record<string, unknown>[] = [];
    const courseSelects: Record<string, unknown>[] = [];
    const ratings = [{
        rating: 5,
        commentAr: null,
        commentEn: 'Excellent',
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
    }];
    const prisma = {
        instructorRating: {
            findMany: async ({ select }: { select: Record<string, unknown> }) => {
                instructorSelects.push(select);
                return ratings;
            },
        },
        courseReview: {
            findMany: async ({ select }: { select: Record<string, unknown> }) => {
                courseSelects.push(select);
                return ratings;
            },
        },
    };
    const ratingsService = new RatingsService(prisma as never, {} as never);
    const reviewsService = new ReviewsService(prisma as never);

    const instructorRatings = await ratingsService.getInstructorRatings('instructor-1');
    const courseRatings = await ratingsService.getCourseRatings('course-1');
    const courseReviews = await reviewsService.listForCourse('course-1');

    assert.equal(instructorRatings.count, 1);
    assert.equal(courseRatings.count, 1);
    assert.equal(courseReviews.total, 1);
    assert.deepEqual(instructorSelects[0], {
        rating: true,
        commentAr: true,
        commentEn: true,
        createdAt: true,
        course: { select: { id: true, titleAr: true, titleEn: true } },
    });
    assert.deepEqual(instructorSelects[1], { rating: true, commentAr: true, commentEn: true, createdAt: true });
    assert.deepEqual(courseSelects[0], { rating: true, commentAr: true, commentEn: true, createdAt: true });
    for (const payload of [instructorRatings, courseRatings, courseReviews]) {
        const serialized = JSON.stringify(payload);
        assert.equal(serialized.includes('userId'), false);
        assert.equal(serialized.includes('email'), false);
    }
});
