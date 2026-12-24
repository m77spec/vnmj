import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    isValidSignedLessonMediaRequest,
    signLessonMediaReferences,
} from '../src/common/lesson-media';

test('lesson media URLs are signed, path-bound, and expire', () => {
    const previousSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-signing';
    try {
        const result = signLessonMediaReferences({
            videoUrl: '/uploads/lessons/lesson-123.mp4',
            files: [{ url: '/uploads/lessons/lesson-456.pdf' }],
            external: { url: 'https://example.test/resource' },
        });
        const videoUrl = new URL(result.videoUrl, 'https://api.example.test');
        const fileUrl = new URL(result.files[0].url, 'https://api.example.test');

        assert.equal(isValidSignedLessonMediaRequest(
            videoUrl.pathname,
            videoUrl.searchParams.get('expires'),
            videoUrl.searchParams.get('signature'),
        ), true);
        assert.equal(isValidSignedLessonMediaRequest(
            '/uploads/lessons/another-file.mp4',
            videoUrl.searchParams.get('expires'),
            videoUrl.searchParams.get('signature'),
        ), false);
        assert.equal(isValidSignedLessonMediaRequest(
            fileUrl.pathname,
            fileUrl.searchParams.get('expires'),
            fileUrl.searchParams.get('signature'),
            Number(videoUrl.searchParams.get('expires')) * 1000,
        ), false);
        assert.equal(result.external.url, 'https://example.test/resource');
    } finally {
        if (previousSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = previousSecret;
    }
});
