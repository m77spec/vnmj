import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { CoursesService } from '../src/courses/courses.service';

describe('CoursesService.findSummary', () => {
    test('returns public course details without loading the lesson outline', async () => {
        const instructor = { id: 'instructor-1', createdAt: new Date(), metadata: {} };
        const course = {
            id: 'course-1',
            archivedAt: null,
            instructor,
            openings: [{
                id: 'opening-1',
                instructorId: instructor.id,
                meetLink: 'https://meet.google.com/private-room',
                instructor,
            }],
            _count: { enrollments: 3, modules: 180 },
        };
        let query: any;
        const prisma = {
            course: {
                findFirst: (args: any) => {
                    query = args;
                    return Promise.resolve(course);
                },
            },
        };
        const service = new CoursesService(prisma as never, {} as never, {} as never, {} as never);

        const summary = await service.findSummary(course.id);

        assert.equal(query.where.learningPathCourses.some.path.isPublished, true);
        assert.equal(query.include.modules, undefined);
        assert.equal(query.include.chapters, undefined);
        assert.equal(summary.detailsLoaded, false);
        assert.equal('modules' in summary, false);
        assert.equal('chapters' in summary, false);
        assert.equal('meetLink' in summary.openings[0], false);
        assert.equal(summary._count.modules, 180);
        assert.equal('enrollments' in summary._count, false);
    });

    test('does not return courses outside a published learning path', async () => {
        const service = new CoursesService({
            course: { findFirst: () => Promise.resolve(null) },
        } as never, {} as never, {} as never, {} as never);

        await assert.rejects(() => service.findSummary('unpublished-course'), NotFoundException);
    });
});
