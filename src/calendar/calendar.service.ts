import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Role } from '@prisma/client';

@Injectable()
export class CalendarService {
    constructor(private prisma: PrismaService, private audit: AuditService) {}

    private async getOpeningForStaff(openingId: string, userId: string, userRole: Role) {
        const opening = await this.prisma.courseOpening.findUnique({
            where: { id: openingId },
            select: {
                id: true,
                instructorId: true,
                archivedAt: true,
                course: { select: { instructorId: true } },
            },
        });
        if (!opening || opening.archivedAt) throw new NotFoundException('Opening not found');
        if (
            userRole !== Role.ADMIN &&
            userRole !== Role.COURSE_MANAGER &&
            (userRole !== Role.INSTRUCTOR ||
                (opening.instructorId !== userId && opening.course.instructorId !== userId))
        ) {
            throw new ForbiddenException('You do not manage this opening');
        }
        return opening;
    }

    async createEvent(openingId: string, dto: { titleAr: string; titleEn: string; descriptionAr?: string; descriptionEn?: string; startsAt: string; endsAt: string; eventType?: string }, userId: string, userRole: Role) {
        await this.getOpeningForStaff(openingId, userId, userRole);
        if (!dto.titleAr?.trim() || !dto.startsAt || !dto.endsAt) throw new BadRequestException('title and dates are required');
        const event = await this.prisma.calendarEvent.create({
            data: {
                openingId,
                titleAr: dto.titleAr.trim(),
                titleEn: (dto.titleEn || dto.titleAr).trim(),
                descriptionAr: dto.descriptionAr || null,
                descriptionEn: dto.descriptionEn || null,
                startsAt: new Date(dto.startsAt),
                endsAt: new Date(dto.endsAt),
                eventType: dto.eventType || 'deadline',
            },
        });
        await this.audit.logAction(`Created calendar event "${dto.titleAr}" for opening ${openingId}`, undefined, userId);
        return event;
    }

    async listEventsForOpening(openingId: string, userId: string, userRole: Role) {
        const opening = await this.prisma.courseOpening.findUnique({
            where: { id: openingId },
            select: { id: true, instructorId: true, archivedAt: true, course: { select: { instructorId: true } } },
        });
        if (!opening || opening.archivedAt) throw new NotFoundException('Opening not found');

        if (userRole === Role.STUDENT) {
            const enrollment = await this.prisma.enrollment.findFirst({
                where: { openingId, studentId: userId, status: 'APPROVED' },
                select: { id: true },
            });
            if (!enrollment) throw new ForbiddenException('You are not enrolled in this opening');
        } else if (userRole === Role.INSTRUCTOR) {
            const ownsCourse = opening.course.instructorId === userId;
            if (opening.instructorId !== userId && !ownsCourse) {
                throw new ForbiddenException('You do not manage this opening');
            }
        } else if (userRole !== Role.ADMIN && userRole !== Role.COURSE_MANAGER) {
            throw new ForbiddenException('You do not have access to this calendar');
        }

        return this.prisma.calendarEvent.findMany({
            where: { openingId },
            orderBy: { startsAt: 'asc' },
        });
    }

    async listMyEvents(userId: string) {
        const enrollments = await this.prisma.enrollment.findMany({
            where: { studentId: userId, status: 'APPROVED' },
            select: { openingId: true },
        });
        const openingIds = enrollments.map(e => e.openingId).filter((id): id is string => id !== null);
        return this.prisma.calendarEvent.findMany({
            where: { openingId: { in: openingIds } },
            orderBy: { startsAt: 'asc' },
            include: { opening: { select: { id: true, nameAr: true, nameEn: true, course: { select: { titleAr: true, titleEn: true } } } } },
        });
    }

    async deleteEvent(eventId: string, userId: string, userRole: Role) {
        const event = await this.prisma.calendarEvent.findUnique({ where: { id: eventId } });
        if (!event) throw new NotFoundException('Event not found');
        if (event.openingId) {
            await this.getOpeningForStaff(event.openingId, userId, userRole);
        } else if (userRole !== Role.ADMIN && userRole !== Role.COURSE_MANAGER) {
            throw new ForbiddenException('Not allowed');
        }
        await this.prisma.calendarEvent.delete({ where: { id: eventId } });
        return { ok: true };
    }
}
