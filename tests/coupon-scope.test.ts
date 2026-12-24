import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CouponAlreadyRedeemedException, FinanceService } from '../src/finance/finance.service';
import { AuditService } from '../src/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';

test('allows multiple active coupons to target the same course', async () => {
    let createdData: { active: boolean; courses?: { create: { courseId: string }[] } } | undefined;
    const service = new FinanceService(
        {
            course: { count: async () => 1 },
            coupon: {
                findUnique: async () => null,
                findFirst: async () => ({ id: 'existing-active-coupon' }),
                create: async ({ data }: { data: typeof createdData }) => {
                    createdData = data;
                    return { id: 'new-coupon', code: 'NEW' };
                },
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await service.createCoupon({
        name: 'Course offer',
        code: 'NEW',
        type: 'PERCENT',
        value: 10,
        courseIds: ['course-1'],
    });

    assert.equal(createdData?.active, true);
    assert.deepEqual(createdData?.courses?.create, [{ courseId: 'course-1' }]);
});

test('allows activating a coupon even when another active coupon targets the course', async () => {
    let updatedData: { active?: boolean } | undefined;
    const inactiveCoupon = {
        id: 'coupon-2',
        code: 'SECOND',
        type: 'PERCENT',
        value: 10,
        active: false,
        courses: [{ courseId: 'course-1' }],
    };
    const service = new FinanceService(
        {
            coupon: {
                findUnique: async () => inactiveCoupon,
                findFirst: async () => ({ id: 'other-active-coupon' }),
                update: async ({ data }: { data: typeof updatedData }) => {
                    updatedData = data;
                    return { id: 'coupon-2', code: 'SECOND' };
                },
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await service.updateCoupon('coupon-2', { active: true });

    assert.deepEqual(updatedData, { active: true });
});

test('validates one selected coupon when other active coupons also target the course', async () => {
    const service = new FinanceService(
        {
            coupon: {
                findUnique: async () => ({
                    id: 'coupon-1',
                    name: 'First offer',
                    code: 'FIRST',
                    active: true,
                    startsAt: null,
                    expiresAt: null,
                    courses: [{ courseId: 'course-1' }],
                    maxUses: null,
                    type: 'PERCENT',
                    value: 10,
                }),
                findFirst: async () => ({ id: 'other-active-coupon' }),
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    const result = await service.validateCoupon('FIRST', 'course-1', 100);

    assert.equal(result.valid, true);
    assert.equal(result.id, 'coupon-1');
    assert.equal(result.amountOff, 10);
    assert.equal(result.finalAmount, 90);
});

test('rejects a second coupon when the student already redeemed one for the course', async () => {
    let usageLimitChecked = false;
    const service = new FinanceService(
        {
            coupon: {
                findUnique: async () => ({
                    id: 'coupon-2',
                    name: 'Second offer',
                    code: 'SECOND',
                    active: true,
                    startsAt: null,
                    expiresAt: null,
                    courses: [{ courseId: 'course-1' }],
                    maxUses: null,
                    type: 'PERCENT',
                    value: 20,
                }),
            },
            couponRedemption: {
                findFirst: async () => ({ id: 'previous-redemption' }),
                count: async () => {
                    usageLimitChecked = true;
                    return 0;
                },
            },
        } as unknown as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );

    await assert.rejects(
        service.validateCoupon('SECOND', 'course-1', 100, 'student-1'),
        (error: unknown) => error instanceof CouponAlreadyRedeemedException,
    );
    assert.equal(usageLimitChecked, false);
});

test('rejects a second redemption under a different coupon for the same enrollment', async () => {
    let couponLockAcquired = false;
    let redemptionCreated = false;
    const service = new FinanceService(
        {} as PrismaService,
        { logAction: async () => undefined } as unknown as AuditService,
    );
    const tx = {
        coupon: {
            findUnique: async () => ({
                id: 'coupon-2',
                active: true,
                startsAt: null,
                expiresAt: null,
                courses: [{ courseId: 'course-1' }],
                maxUses: null,
                type: 'PERCENT',
                value: 20,
            }),
            update: async () => {
                throw new Error('Coupon usage must not be incremented');
            },
        },
        couponRedemption: {
            findFirst: async () => ({ id: 'previous-redemption', couponId: 'coupon-1' }),
            create: async () => {
                redemptionCreated = true;
                throw new Error('A second coupon redemption must not be created');
            },
        },
        $queryRaw: async () => {
            couponLockAcquired = true;
            return [{ id: 'enrollment-1' }];
        },
    };

    await assert.rejects(
        service.redeemCoupon(tx as never, {
            couponId: 'coupon-2',
            studentId: 'student-1',
            courseId: 'course-1',
            paymentId: 'payment-2',
        }),
        (error: unknown) => error instanceof CouponAlreadyRedeemedException,
    );
    assert.equal(couponLockAcquired, true);
    assert.equal(redemptionCreated, false);
});
