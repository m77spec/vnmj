import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CurrenciesService } from '../src/commerce/currencies.service';

describe('currency base changes', () => {
    test('rebases all exchange rates atomically using the supplied market quote', async () => {
        const rows = [
            { code: 'SAR', symbol: 'ر.س', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal', rate: 1, isBase: true },
            { code: 'USD', symbol: '$', nameAr: 'دولار', nameEn: 'US Dollar', rate: 3.75, isBase: false },
            { code: 'YER', symbol: 'ر.ي', nameAr: 'ريال يمني', nameEn: 'Yemeni Rial', rate: 0.0007, isBase: false },
        ];
        let transactionCalls = 0;
        const prisma = {
            currency: {
                findUnique: async ({ where }: { where: { code: string } }) => rows.find((row) => row.code === where.code) ?? null,
                findMany: async () => rows,
                update: async ({ where, data }: { where: { code: string }; data: Record<string, unknown> }) => {
                    const row = rows.find((item) => item.code === where.code)!;
                    Object.assign(row, data);
                    return row;
                },
            },
            $transaction: async (operations: Promise<unknown>[]) => {
                transactionCalls += 1;
                return Promise.all(operations);
            },
        };
        const service = new CurrenciesService(prisma as never);

        await service.upsert('YER', {
            symbol: 'ر.ي',
            nameAr: 'ريال يمني',
            nameEn: 'Yemeni Rial',
            rate: 0.0007,
            isBase: true,
        });

        assert.equal(transactionCalls, 1);
        assert.deepEqual(rows.map(({ code, rate, isBase }) => ({ code, rate, isBase })), [
            { code: 'SAR', rate: 1 / 0.0007, isBase: false },
            { code: 'USD', rate: 3.75 / 0.0007, isBase: false },
            { code: 'YER', rate: 1, isBase: true },
        ]);
    });

    test('does not allow changing the active base currency rate away from one', async () => {
        const prisma = {
            currency: {
                findUnique: async () => ({ code: 'YER', rate: 1, isBase: true }),
                update: async () => assert.fail('base rate update should be rejected'),
            },
        };
        const service = new CurrenciesService(prisma as never);

        await assert.rejects(
            () => service.upsert('YER', {
                symbol: 'ر.ي',
                nameAr: 'ريال يمني',
                nameEn: 'Yemeni Rial',
                rate: 2,
            }),
            /base currency rate must remain 1/i,
        );
    });
});
