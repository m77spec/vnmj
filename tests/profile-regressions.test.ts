import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CertificatesService } from '../src/certificates/certificates.service';
import { UsersService } from '../src/users/users.service';
import { EnrollmentsService } from '../src/enrollments/enrollments.service';
import { Role } from '@prisma/client';

/**
 * Regression tests for two defects found while building the profile redesign.
 * Both are the same shape as the audit findings: a value the page needed was
 * never in the payload it was reading.
 *
 *  1. getPublicById returned `student: { id }` and no name, while the print
 *     page derived one from `student.email`. That field is never present, so
 *     every publicly shared certificate printed the literal "Student" (and
 *     "Instructor") — a verifiable certificate that identifies nobody.
 *  2. PATCH /users/me stored `metadata` verbatim. Once a profile form writes
 *     `avatarUrl`, that let a caller persist a `javascript:` payload or an
 *     off-site tracking pixel straight into an `src` attribute.
 */

const noopService: any = {
    logAction: () => Promise.resolve(),
    notify: () => Promise.resolve(),
};

function certsService(prisma: any) {
    return new CertificatesService(prisma, noopService, noopService);
}

/** getPublicById's exact shape: student metadata in, public name out. */
function publicPrisma(student: any, instructor: any) {
    return {
        certificateTemplate: {
            upsert: () => Promise.resolve({
                academyNameAr: 'أكاديمية Laxalab',
                academyNameEn: 'Laxalab Academy',
                titleAr: 'شهادة إتمام الدورة',
                titleEn: 'Certificate of Completion',
                descriptionAr: 'إتمام الدورة بنجاح.',
                descriptionEn: 'Successful course completion.',
                directorSignatureUrl: null,
                academyStampUrl: null,
                updatedById: 'private-admin-id',
            }),
        },
        certificate: {
            findUnique: () =>
                Promise.resolve({
                    id: 'cert-1',
                    verificationCode: 'ABC',
                    issuingDate: new Date('2026-01-01'),
                    verificationStatus: 'VALID',
                    student,
                    instructor: {
                        ...instructor,
                        certificateInstructorSignature: { signatureUrl: '/uploads/certificates/instructor-signature.png' },
                    },
                    course: {
                        id: 'c1',
                        titleAr: 'دورة',
                        titleEn: 'Course',
                        certificateIssued: true,
                        openings: [{ instructor }],
                    },
                }),
        },
    };
}

describe('certificate holder identity', () => {
    test('new certificates retain the instructor identity for signature selection', async () => {
        const created: Array<{ data: Record<string, unknown> }> = [];
        const prisma = {
            courseOpening: {
                findUnique: () => Promise.resolve({
                    id: 'opening-1',
                    courseId: 'course-1',
                    instructorId: 'teacher-1',
                    status: 'ENDED',
                    course: { id: 'course-1', titleAr: 'دورة', titleEn: 'Course', certificateIssued: true },
                }),
            },
            enrollment: {
                findMany: () => Promise.resolve([{ studentId: 'student-1', courseEvaluation: { id: 'evaluation-1' } }]),
            },
            certificate: {
                findFirst: () => Promise.resolve(null),
                create: (args: { data: Record<string, unknown> }) => {
                    created.push(args);
                    return Promise.resolve({ id: 'certificate-1' });
                },
            },
        };
        await certsService(prisma).issueForStudents('opening-1', ['student-1'], 'admin-1', Role.ADMIN);
        assert.equal(created[0].data.instructorId, 'teacher-1');
    });

    test('public verification returns the holder name without exposing account details', async () => {
        const prisma = {
            certificate: {
                findUnique: () => Promise.resolve({
                    id: 'cert-1',
                    verificationCode: 'ABC',
                    issuingDate: new Date('2026-01-01'),
                    verificationStatus: 'VALID',
                    student: { id: 's1', metadata: { nameAr: 'محمد الأحمدي', email: 'private@example.com' } },
                    course: { id: 'c1', titleAr: 'دورة', titleEn: 'Course', certificateIssued: true },
                }),
            },
        };
        const out: any = await certsService(prisma).verifyByCode('ABC');
        assert.equal(out.valid, true);
        assert.equal(out.certificate.holderName, 'محمد الأحمدي');
        assert.deepEqual(out.certificate.student, { id: 's1' });
        assert.ok(!('email' in out.certificate.student));
    });

    test('a revoked certificate is returned as invalid and a missing code has no certificate', async () => {
        const revokedPrisma = {
            certificate: {
                findUnique: () => Promise.resolve({
                    id: 'cert-1',
                    verificationCode: 'ABC',
                    issuingDate: new Date('2026-01-01'),
                    verificationStatus: 'REVOKED',
                    student: null,
                    course: null,
                }),
            },
        };
        const revoked = await certsService(revokedPrisma).verifyByCode('ABC');
        assert.equal(revoked.valid, false);
        assert.equal(revoked.certificate?.verificationStatus, 'REVOKED');

        const missing = await certsService({ certificate: { findUnique: () => Promise.resolve(null) } }).verifyByCode('missing');
        assert.deepEqual(missing, { valid: false, certificate: null });
    });

    test('a public certificate prints the stored name, not "Student"', async () => {
        const prisma = publicPrisma(
            { id: 's1', metadata: { nameEn: 'Mohammed Al-Ahmadi', fullName: 'محمد الأحمدي' } },
            { id: 't1', metadata: { nameEn: 'Sara Instructor' } },
        );
        const out: any = await certsService(prisma).getPublicById('cert-1');
        assert.equal(out.holderName, 'Mohammed Al-Ahmadi');
        assert.equal(out.instructorName, 'Sara Instructor');
        assert.equal(out.instructorSignatureUrl, '/uploads/certificates/instructor-signature.png');
        assert.ok(!('updatedById' in out.template), 'the public certificate must not expose the settings editor identity');
    });

    test('the english name wins over the arabic one, because it is the printed one', async () => {
        const prisma = publicPrisma(
            { id: 's1', metadata: { nameAr: 'محمد الأحمدي', nameEn: 'Mohammed Al-Ahmadi' } },
            { id: 't1', metadata: {} },
        );
        const out: any = await certsService(prisma).getPublicById('cert-1');
        assert.equal(out.holderName, 'Mohammed Al-Ahmadi');
    });

    test('the public payload carries neither the email nor the raw metadata', async () => {
        const prisma = publicPrisma(
            { id: 's1', metadata: { nameEn: 'A', phone: '+966500000000' } },
            { id: 't1', metadata: { nameEn: 'T' } },
        );
        const out: any = await certsService(prisma).getPublicById('cert-1');
        assert.deepEqual(out.student, { id: 's1' }, 'identity stays reduced to an id');
        assert.ok(!('email' in out.student), 'email must stay off a public response');
        assert.ok(!('metadata' in out), 'raw metadata must never be echoed back');
        assert.ok(!('phone' in out), 'phone must never be echoed back');
    });

    test('an anonymous visitor gets no email fragment when no name is set', async () => {
        const prisma = publicPrisma({ id: 's1', metadata: null }, { id: 't1', metadata: null });
        const out: any = await certsService(prisma).getPublicById('cert-1');
        assert.equal(out.holderName, '', 'must be empty, never a slice of the email address');
        assert.equal(out.instructorName, '');
    });

    test('the owner view still returns the identity it always did, plus the name', async () => {
        const prisma = {
            enrollment: {
                findUnique: () => Promise.resolve({
                    status: 'APPROVED',
                    courseEvaluation: { id: 'evaluation-1' },
                }),
            },
            certificate: {
                findUnique: () =>
                    Promise.resolve({
                        id: 'cert-1',
                        studentId: 's1',
                        verificationCode: 'ABC',
                        issuingDate: new Date('2026-01-01'),
                        verificationStatus: 'VALID',
                        student: { id: 's1', email: 'mohammed@example.com', metadata: { nameEn: 'Mohammed A' } },
                        course: { id: 'c1', titleAr: 'د', titleEn: 'C', certificateIssued: true },
                    }),
            },
        };
        const out: any = await certsService(prisma).getOne('cert-1', 's1', 'STUDENT' as any);
        assert.deepEqual(out.student, { id: 's1', email: 'mohammed@example.com' }, 'existing contract preserved');
        assert.equal(out.holderName, 'Mohammed A');
        assert.ok(!('metadata' in out.student), 'metadata is reduced to a derived name, not echoed');
    });
});

describe('profile metadata sanitiser', () => {
    const clean = (input: Record<string, unknown>) =>
        (new UsersService({} as any, noopService, {} as any) as any).sanitizeProfileMetadata(input);

    test('keeps the profile fields the form writes, trimmed', () => {
        const out = clean({ nameEn: '  Mohammed  ', country: 'Saudi Arabia', phone: '+966500000000' });
        assert.equal(out.nameEn, 'Mohammed');
        assert.equal(out.country, 'Saudi Arabia');
        assert.equal(out.phone, '+966500000000');
    });

    test('accepts a real uploads path for the avatar', () => {
        assert.equal(clean({ avatarUrl: '/uploads/avatars/me.png' }).avatarUrl, '/uploads/avatars/me.png');
    });

    test('rejects any avatar that is not one of our uploads', () => {
        const rejected = [
            'javascript:alert(1)',
            'https://evil.example/pixel.png',
            '//evil.example/pixel.png',
            'data:image/svg+xml;base64,AAAA',
            '/uploads/../etc/passwd',
            '/uploads/avatars/me.png?x=<script>',
        ];
        for (const bad of rejected) {
            assert.equal(clean({ avatarUrl: bad }).avatarUrl, undefined, `must reject: ${bad}`);
        }
    });

    test('caps field length and drops unknown keys', () => {
        const out = clean({ nameEn: 'x'.repeat(500), isAdmin: true, passwordHash: 'leak' });
        assert.equal(out.nameEn.length, 120, 'long input is truncated, not stored whole');
        assert.equal(out.isAdmin, undefined, 'a profile form cannot grant itself a role');
        assert.equal(out.passwordHash, undefined);
    });

    test('an empty avatar clears the picture', () => {
        assert.equal(clean({ avatarUrl: '' }).avatarUrl, null);
    });

    /**
     * Regression: these five are collected by /auth/register and displayed by
     * the profile, but they were missing from the allowlist, so PATCH /users/me
     * deleted them the first time a student saved their own profile. The merge
     * spreads the sanitised result over the stored value, so an absent key is a
     * deletion, not a no-op.
     */
    test('every field collected at signup survives a profile save', () => {
        const signupFields = {
            fullName: 'محمد',
            phone: '+966500000000',
            gender: 'MALE',
            birthDate: '2001-05-04',
            university: 'King Saud University',
            specialty: 'Computer Science',
            studyStatus: 'STUDENT',
            studyLevel: 'Third year',
        };
        const out = clean({ ...signupFields });
        for (const [key, value] of Object.entries(signupFields)) {
            assert.equal(out[key], value, `PATCH /users/me must not delete "${key}"`);
        }
    });

    test('the two Arabic/English name fields and the country are editable', () => {
        const out = clean({ nameAr: 'محمد أحمد', nameEn: 'Mohammed A', country: 'Saudi Arabia' });
        assert.equal(out.nameAr, 'محمد أحمد');
        assert.equal(out.nameEn, 'Mohammed A');
        assert.equal(out.country, 'Saudi Arabia');
    });

    test('a birth date keeps only the calendar-day shape the register DTO accepts', () => {
        assert.equal(clean({ birthDate: '2001-05-04' }).birthDate, '2001-05-04');
        for (const bad of ['04/05/2001', 'yesterday', '2001-5-4 ', 'not a date at all']) {
            assert.equal(clean({ birthDate: bad }).birthDate, undefined, `must reject: ${bad}`);
        }
    });

    test('a full ISO timestamp normalises to its calendar day', () => {
        // JSON.stringify(Date) yields an ISO instant; the length cap trims it to
        // the day, which is what the rest of the app renders.
        assert.equal(clean({ birthDate: '2001-05-04T00:00:00.000Z' }).birthDate, '2001-05-04');
    });

    /**
     * Regression: the instructor CV fields live in the same metadata blob, and
     * the merge spreads the sanitised result over the stored value, so leaving
     * them out of the allowlist made a teacher's job title and years of
     * experience disappear the first time they saved any other field.
     */
    test('every instructor CV field survives a profile save', () => {
        const cv = {
            jobTitleAr: 'مهندس برمجيات',
            jobTitleEn: 'Software Engineer',
            bio: 'نبذة',
            bioEn: 'A bio',
            experienceYears: 8,
        };
        const out = clean({ ...cv });
        for (const [key, value] of Object.entries(cv)) {
            assert.equal(out[key], value, `PATCH /users/me must not delete "${key}"`);
        }
    });

    test('years of experience is clamped to a believable number', () => {
        assert.equal(clean({ experienceYears: 12 }).experienceYears, 12);
        assert.equal(clean({ experienceYears: '7' }).experienceYears, 7, 'form inputs hand back strings');
        assert.equal(clean({ experienceYears: 12.6 }).experienceYears, 13, 'rounded to a whole year');
        assert.equal(clean({ experienceYears: 9999 }).experienceYears, 80, 'capped');
        assert.equal(clean({ experienceYears: -5 }).experienceYears, undefined, 'negative is nonsense');
        assert.equal(clean({ experienceYears: 'many' }).experienceYears, undefined);
        assert.equal(clean({ experienceYears: '' }).experienceYears, null, 'blank clears it');
    });

    test('caps the length of the CV text fields', () => {
        const out = clean({ jobTitleEn: 'x'.repeat(400), bioEn: 'y'.repeat(900) });
        assert.equal(out.jobTitleEn.length, 120);
        assert.equal(out.bioEn.length, 500);
    });

    test('the academic fields are length-capped like the rest', () => {
        const out = clean({ university: 'u'.repeat(300), studyLevel: 's'.repeat(300) });
        assert.equal(out.university.length, 120);
        assert.equal(out.studyLevel.length, 80);
    });
});

/**
 * The profile's "my courses" tab shows a completion percentage. It is computed
 * in getMyEnrollments so there is one definition of the number, and these lock
 * the degenerate cases: a course with no lessons must read as unknown rather
 * than 0% or NaN, and progress must never exceed 100.
 */
describe('course completion percentage', () => {
    const svc = (rows: any[]) => {
        const prisma = {
            enrollment: { findMany: () => Promise.resolve(rows) },
        };
        return new EnrollmentsService(prisma as any, noopService, noopService as any, {} as any, {} as any);
    };
    const row = (modules: number, done: number) => ({
        id: 'e1',
        course: { id: 'c1', _count: { modules } },
        _count: { lessonProgress: done },
    });

    test('a course with no lessons reports unknown, not 0% and not NaN', async () => {
        const out: any = await svc([row(0, 0)]).getMyEnrollments('s1');
        assert.equal(out[0].progressPercent, null);
    });

    test('a half-finished course reports 50', async () => {
        const out: any = await svc([row(4, 2)]).getMyEnrollments('s1');
        assert.equal(out[0].progressPercent, 50);
    });

    test('a finished course reports 100', async () => {
        const out: any = await svc([row(10, 10)]).getMyEnrollments('s1');
        assert.equal(out[0].progressPercent, 100);
    });

    test('progress is capped at 100 even if the counts disagree', async () => {
        const out: any = await svc([row(3, 7)]).getMyEnrollments('s1');
        assert.equal(out[0].progressPercent, 100, 'a stale progress row must not render 233%');
    });

    test('a course with one lesson reads 0% before anything is finished', async () => {
        const out: any = await svc([row(1, 0)]).getMyEnrollments('s1');
        assert.equal(out[0].progressPercent, 0);
    });

    test('the existing enrollment payload is left intact', async () => {
        const original = { ...row(4, 1), status: 'APPROVED', opening: { id: 'o1', status: 'OPEN' } };
        const out: any = await svc([original]).getMyEnrollments('s1');
        assert.equal(out[0].id, 'e1');
        assert.equal(out[0].status, 'APPROVED');
        assert.deepEqual(out[0].opening, { id: 'o1', status: 'OPEN' }, 'my-courses still reads these');
        assert.equal(out[0].course._count.modules, 4, 'the raw count is still available');
    });

    test('selects the opening currency for localized my-courses prices', async () => {
        let query: any;
        const prisma = {
            enrollment: { findMany: (args: any) => { query = args; return Promise.resolve([]); } },
        };
        const service = new EnrollmentsService(prisma as any, noopService, noopService as any, {} as any, {} as any);

        await service.getMyEnrollments('s1');

        assert.equal(query.include.opening.select.currency, true);
    });
});

/**
 * Avatar upload. The dangerous inputs are a file whose bytes contradict its
 * declared Content-Type, and a stored avatar path that tries to escape the
 * uploads directory when the previous picture is deleted.
 */
describe('avatar upload', () => {
    // hasValidSignature reads the file from disk, so these are real files with
    // real bytes: a PNG signature, and text pretending to be one.
    const TMP = join(tmpdir(), 'laxalab-avatar-test');
    mkdirSync(TMP, { recursive: true });
    const writeFixture = (name: string, bytes: number[] | string) => {
        const p = join(TMP, name);
        writeFileSync(p, typeof bytes === 'string' ? bytes : Buffer.from(bytes));
        return p;
    };
    const realPng = writeFixture('avatar-1.png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const notAnImage = writeFixture('evil.png', '<?php system($_GET["c"]); ?>');

    const svc = (existing: Record<string, unknown> | null) => {
        const written: any[] = [];
        const prisma = {
            user: {
                findUnique: () => Promise.resolve({ metadata: existing }),
                update: (args: any) => {
                    written.push(args);
                    return Promise.resolve({ id: 'u1', metadata: args.data.metadata });
                },
            },
        };
        return {
            written,
            service: new UsersService(prisma as any, noopService, {} as any),
        };
    };
    const png = () => ({ path: realPng, filename: 'avatar-1.png', mimetype: 'image/png' });

    test('a real image is stored under /uploads/avatars', async () => {
        const { service } = svc({ fullName: 'M' });
        const out: any = await service.setAvatar('u1', png() as any);
        assert.equal(out.avatarUrl, '/uploads/avatars/avatar-1.png');
    });

    test('a file whose bytes are not an image is rejected', async () => {
        // A PHP script or an HTML page renamed to .png and sent as image/png.
        const lying = { path: notAnImage, filename: 'evil.png', mimetype: 'image/png' };
        const { service, written } = svc(null);
        await assert.rejects(() => service.setAvatar('u1', lying as any), /not a valid image/i);
        assert.equal(written.length, 0, 'a rejected upload must not be recorded');
    });

    test('a missing file is rejected rather than stored', async () => {
        const ghost = { path: join(TMP, 'does-not-exist.png'), filename: 'ghost.png', mimetype: 'image/png' };
        const { service, written } = svc(null);
        await assert.rejects(() => service.setAvatar('u1', ghost as any), /not a valid image/i);
        assert.equal(written.length, 0);
    });

    test('the stored path cannot point outside the avatars folder', async () => {
        // A crafted stored value must not make the cleanup unlink something
        // outside uploads/avatars when the picture is replaced.
        const { service, written } = svc({ avatarUrl: '/uploads/avatars/../../etc/passwd' });
        await service.setAvatar('u1', png() as any);
        assert.equal(
            (written[0].data.metadata as any).avatarUrl,
            '/uploads/avatars/avatar-1.png',
            'the new path is regenerated, never taken from the old value',
        );
    });

    test('other profile fields survive an avatar change', async () => {
        const { service, written } = svc({ fullName: 'M', country: 'SA', nameEn: 'M A' });
        await service.setAvatar('u1', png() as any);
        const md: any = written[0].data.metadata;
        assert.equal(md.fullName, 'M');
        assert.equal(md.country, 'SA');
        assert.equal(md.nameEn, 'M A');
        assert.equal(md.avatarUrl, '/uploads/avatars/avatar-1.png');
    });
});
