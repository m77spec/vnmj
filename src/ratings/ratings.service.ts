import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { EnrollmentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class RatingsService {
    constructor(private prisma: PrismaService, private audit: AuditService) {}

    async rateInstructor(
        courseId: string,
        dto: { rating: number; commentAr?: string; commentEn?: string },
        userId: string,
    ) {
        if (!Number.isInteger(dto?.rating) || dto.rating < 1 || dto.rating > 5) {
            throw new BadRequestException('Rating must be an integer between 1 and 5');
        }
        for (const comment of [dto.commentAr, dto.commentEn]) {
            if (comment !== undefined && comment !== null && (typeof comment !== 'string' || comment.length > 2000)) {
                throw new BadRequestException('Rating comments must be at most 2000 characters');
            }
        }

        const course = await this.prisma.course.findUnique({
            where: { id: courseId },
            select: { id: true, instructorId: true, archivedAt: true },
        });
        if (!course) throw new NotFoundException('Course not found');
        if (course.archivedAt) throw new NotFoundException('Course not found');

        const enrollment = await this.prisma.enrollment.findUnique({
            where: { studentId_courseId: { studentId: userId, courseId } },
            select: { status: true },
        });
        if (enrollment?.status !== EnrollmentStatus.APPROVED) {
            throw new ForbiddenException('Only approved students can rate an instructor');
        }

        const rating = await this.prisma.instructorRating.upsert({
            where: { courseId_userId: { courseId, userId } },
            update: { rating: dto.rating, commentAr: dto.commentAr?.trim() || null, commentEn: dto.commentEn?.trim() || null },
            create: {
                courseId,
                instructorId: course.instructorId,
                userId,
                rating: dto.rating,
                commentAr: dto.commentAr?.trim() || null,
                commentEn: dto.commentEn?.trim() || null,
            },
        });
        await this.audit.logAction(`Rated instructor for course ${courseId}: ${dto.rating} stars`, undefined, userId);
        return rating;
    }

    async getInstructorRatings(instructorId: string) {
        const ratings = await this.prisma.instructorRating.findMany({
            where: { instructorId },
            select: {
                rating: true,
                commentAr: true,
                commentEn: true,
                createdAt: true,
                course: { select: { id: true, titleAr: true, titleEn: true } },
            },
            orderBy: { createdAt: 'desc' },
        });
        const avg = ratings.length > 0 ? ratings.reduce((s, r) => s + r.rating, 0) / ratings.length : 0;
        return { ratings, average: Math.round(avg * 10) / 10, count: ratings.length };
    }

    async getCourseRatings(courseId: string) {
        const ratings = await this.prisma.instructorRating.findMany({
            where: { courseId },
            select: {
                rating: true,
                commentAr: true,
                commentEn: true,
                createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
        });
        const avg = ratings.length > 0 ? ratings.reduce((s, r) => s + r.rating, 0) / ratings.length : 0;
        return { ratings, average: Math.round(avg * 10) / 10, count: ratings.length };
    }

    async getMyCourseRating(courseId: string, userId: string) {
        const enrollment = await this.prisma.enrollment.findUnique({
            where: { studentId_courseId: { studentId: userId, courseId } },
            select: { status: true },
        });
        if (enrollment?.status !== EnrollmentStatus.APPROVED) {
            throw new ForbiddenException('Only approved students can view their instructor rating');
        }
        return this.prisma.instructorRating.findUnique({
            where: { courseId_userId: { courseId, userId } },
            select: { rating: true, commentAr: true, commentEn: true, createdAt: true },
        });
    }

    async deleteRating(ratingId: string, userId: string) {
        const rating = await this.prisma.instructorRating.findUnique({ where: { id: ratingId } });
        if (!rating) throw new NotFoundException('Rating not found');
        if (rating.userId !== userId) throw new ForbiddenException('Not your rating');
        await this.prisma.instructorRating.delete({ where: { id: ratingId } });
        return { ok: true };
    }
}
