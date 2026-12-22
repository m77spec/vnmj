import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { FinanceExpenseType } from '@prisma/client';
import { AuditService } from '../src/audit/audit.service';
import { FinanceService } from '../src/finance/finance.service';
import { calculateCourseProfit, calculateInstructorEntitlement, calculateNetCollected } from '../src/finance/accounting.math';
import { PrismaService } from '../src/prisma/prisma.service';

const noAudit = { logAction: async () => undefined };

describe('finance accounting calculations', () => {
    test('calculates instructor entitlement from net collected revenue', () => {
        assert.equal(calculateInstructorEntitlement(1_000, 25), 250);
        assert.equal(calculateInstructorEntitlement(1_000, 0), 0);
        assert.equal(calculateInstructorEntitlement(1_000, null), 0);
    });

    test('rounds instructor entitlement to the currency precision', () => {
        assert.equal(calculateInstructorEntitlement(99.99, 33.33), 33.33);
    });

    test('subtracts refunds from collected revenue without going negative', () => {
        assert.equal(calculateNetCollected(1_000, 200), 800);
        assert.equal(calculateNetCollected(100, 250), 0);
    });

    test('subtracts entitlement and only paid operating costs from course profit', () => {
        assert.equal(calculateCourseProfit(1_000, 250, 100), 650);
        assert.equal(calculateCourseProfit(250, 62.5, 200), -12.5);
    });

    test('rejects an operating expense recorded in a different currency than its course opening', async () => {
        let expenseCreated = false;
        const service = new FinanceService(
            {
                courseOpening: {
                    findUnique: async () => ({ id: 'opening-1', currency: 'YER' }),
                },
                financeExpense: {
                    create: async () => {
                        expenseCreated = true;
                        return { id: 'expense-1' };
                    },
                },
            } as unknown as PrismaService,
            noAudit as unknown as AuditService,
        );

        await assert.rejects(
            service.createFinanceExpense({
                type: FinanceExpenseType.OPERATING,
                title: 'Course materials',
                amount: 25,
                currency: 'SAR',
                openingId: 'opening-1',
            }, 'admin-1'),
            (error: unknown) => error instanceof BadRequestException
                && error.message.includes('YER'),
        );
        assert.equal(expenseCreated, false);
    });

    test('rejects an instructor payout recorded in a different currency than its course opening', async () => {
        let entitlementQueried = false;
        const service = new FinanceService(
            {
                $queryRaw: async () => [],
                $transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback({
                    $queryRaw: async () => [],
                    courseOpening: {
                        findUnique: async () => ({
                            id: 'opening-1',
                            currency: 'YER',
                            instructorId: 'instructor-1',
                            instructorSharePercent: 25,
                        }),
                    },
                    payment: {
                        aggregate: async () => {
                            entitlementQueried = true;
                            return { _sum: { amount: 100 } };
                        },
                    },
                }),
            } as unknown as PrismaService,
            noAudit as unknown as AuditService,
        );

        await assert.rejects(
            service.createFinanceExpense({
                type: FinanceExpenseType.INSTRUCTOR_PAYOUT,
                title: 'Instructor payout',
                amount: 25,
                currency: 'SAR',
                openingId: 'opening-1',
                instructorId: 'instructor-1',
            }, 'admin-1'),
            (error: unknown) => error instanceof BadRequestException
                && error.message.includes('YER'),
        );
        assert.equal(entitlementQueried, false);
    });
});
