import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { FinanceService } from '../src/finance/finance.service';
import { PrismaService } from '../src/prisma/prisma.service';

test('prevents an active course coupon from overlapping an existing active coupon', async () => {
    let createCalled = false;
    let observedWhere: Prisma.CouponWhereInput | undefined;
    const service = new FinanceService(
        {
            course: { count: async () => 1 },
            coupon: { findUnique: async () => null },
            $transaction: async (callback: (tx: unknown) => Promise<unknown>, options: { isolationLevel: string }) => {
                assert.equal(options.isolationLevel, Prisma.TransactionIsolationLevel.Serializable);
                return callback({
                    coupon: {
                        findFirst: async ({ where }: { where: Prisma.CouponWhereInput }) => {
                            observedWhere = where;
                            return { id: 'existing-coupon' };
                        },
                        create: async () => {
                            createCalled = true;
                            return { id: 'new-coupon', code: 'NEW' };
                        },
                    },
                });
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await assert.rejects(
        service.createCoupon({
            name: 'Course offer',
            code: 'NEW',
            type: 'PERCENT',
            value: 10,
            courseIds: ['course-1'],
        }),
        (error: unknown) => error instanceof ConflictException
            && error.message === 'Only one active coupon can apply to each course',
    );
    assert.deepEqual(
        (observedWhere?.OR?.[1] as { courses: { some: { courseId: { in: string[] } } } }).courses.some.courseId.in,
        ['course-1'],
    );
    assert.equal(createCalled, false);
});

test('prevents an all-course coupon from overlapping any active coupon', async () => {
    let observedWhere: Prisma.CouponWhereInput | undefined;
    const service = new FinanceService(
        {
            course: { count: async () => 0 },
            coupon: { findUnique: async () => null },
            $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
                coupon: {
                    findFirst: async ({ where }: { where: Prisma.CouponWhereInput }) => {
                        observedWhere = where;
                        return { id: 'existing-coupon' };
                    },
                },
            }),
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await assert.rejects(
        service.createCoupon({
            name: 'Global offer',
            code: 'GLOBAL',
            type: 'PERCENT',
            value: 10,
        }),
        (error: unknown) => error instanceof ConflictException,
    );
    assert.deepEqual(observedWhere, { active: true });
});

test('prevents activating an existing course coupon when another active coupon owns that course', async () => {
    let updateCalled = false;
    const inactiveCoupon = { id: 'coupon-2', active: false, courses: [{ courseId: 'course-1' }] };
    const service = new FinanceService(
        {
            coupon: { findUnique: async () => inactiveCoupon },
            $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
                coupon: {
                    findUnique: async () => inactiveCoupon,
                    findFirst: async () => ({ id: 'active-coupon' }),
                    update: async () => {
                        updateCalled = true;
                        return { id: 'coupon-2', code: 'SECOND' };
                    },
                },
            }),
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await assert.rejects(
        service.updateCoupon('coupon-2', { active: true }),
        (error: unknown) => error instanceof ConflictException,
    );
    assert.equal(updateCalled, false);
});

test('does not preview a coupon when legacy active targeting overlaps the course', async () => {
    const service = new FinanceService(
        {
            coupon: {
                findUnique: async () => ({
                    id: 'coupon-1',
                    active: true,
                    startsAt: null,
                    expiresAt: null,
                    courses: [{ courseId: 'course-1' }],
                    maxUses: null,
                    type: 'PERCENT',
                    value: 10,
                }),
                findFirst: async () => ({ id: 'coupon-2' }),
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await assert.rejects(
        service.validateCoupon('FIRST', 'course-1', 100),
        (error: unknown) => error instanceof ConflictException,
    );
});
