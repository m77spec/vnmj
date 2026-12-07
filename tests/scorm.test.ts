import assert from 'node:assert/strict';
import test from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { findSco, formatScormTime, normalizeArchivePath, parseScormArchive, parseScormTime, safeHref, validateCmiData } from '../src/lms/scorm.service';

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files: { path: string; contents: string }[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const file of files) {
    const name = Buffer.from(file.path);
    const contents = Buffer.from(file.contents);
    const checksum = crc32(contents);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(contents.length, 18);
    localHeader.writeUInt32LE(contents.length, 22);
    localHeader.writeUInt16LE(name.length, 26);
    localParts.push(localHeader, name, contents);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(contents.length, 20);
    centralHeader.writeUInt32LE(contents.length, 24);
    centralHeader.writeUInt16LE(name.length, 28);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralParts.push(centralHeader, name);
    localOffset += localHeader.length + name.length + contents.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

test('SCORM manifest selects a nested SCO from the default organization', () => {
  const sco = findSco({
    metadata: { schemaversion: '1.2' },
    organizations: {
      '@_default': 'org-1',
      organization: {
        '@_identifier': 'org-1',
        item: {
          '@_identifier': 'chapter',
          item: {
            '@_identifier': 'lesson',
            '@_identifierref': 'resource-1',
            title: 'Lesson 1',
          },
        },
      },
    },
    resources: {
      resource: {
        '@_identifier': 'resource-1',
        '@_adlcp:scormtype': 'sco',
        '@_href': 'lesson/index.html',
      },
    },
  });

  assert.deepEqual(sco, {
    title: 'Lesson 1',
    identifier: null,
    href: 'lesson/index.html',
  });
});

test('SCORM manifest rejects SCORM 2004 and invalid resource types', () => {
  assert.throws(() => findSco({
    metadata: { schemaversion: '2004 4th Edition' },
    organizations: { organization: { item: { '@_identifierref': 'resource-1' } } },
    resources: { resource: { '@_identifier': 'resource-1', '@_adlcp:scormtype': 'sco', '@_href': 'index.html' } },
  }), BadRequestException);

  assert.throws(() => findSco({
    organizations: { organization: { item: { '@_identifierref': 'resource-1' } } },
    resources: { resource: { '@_identifier': 'resource-1', '@_adlcp:scormtype': 'asset', '@_href': 'index.html' } },
  }), BadRequestException);
});

test('SCORM ZIP is checked and extracts only the manifest package root', async () => {
  const manifest = `<manifest identifier="course-1"><metadata><schemaversion>1.2</schemaversion></metadata><organizations default="org-1"><organization identifier="org-1"><item identifier="item-1" identifierref="resource-1"><title>Introduction</title></item></organization></organizations><resources><resource identifier="resource-1" type="webcontent" adlcp:scormtype="sco" href="index.html"/></resources></manifest>`;
  const parsed = await parseScormArchive(createZip([
    { path: 'package/imsmanifest.xml', contents: manifest },
    { path: 'package/index.html', contents: '<html><head></head><body>Lesson</body></html>' },
    { path: 'package/media/lesson.css', contents: 'body { color: black; }' },
    { path: '__MACOSX/._index.html', contents: 'ignored' },
  ]));

  assert.equal(parsed.title, 'Introduction');
  assert.equal(parsed.launchPath, 'index.html');
  assert.deepEqual(parsed.files.map((file) => file.path), ['imsmanifest.xml', 'index.html', 'media/lesson.css']);
  await assert.rejects(() => parseScormArchive(createZip([
    { path: '../escape.html', contents: 'bad' },
    { path: 'imsmanifest.xml', contents: manifest },
  ])), BadRequestException);
});

test('SCORM package paths and launch URLs cannot escape their package directory', () => {
  assert.equal(normalizeArchivePath('module/content/index.html'), 'module/content/index.html');
  assert.equal(normalizeArchivePath('./module/content/index.html'), 'module/content/index.html');
  assert.throws(() => normalizeArchivePath('../outside.html'), BadRequestException);
  assert.throws(() => normalizeArchivePath('module\\outside.html'), BadRequestException);
  assert.equal(safeHref('course', 'content/index.html'), 'course/content/index.html');
  assert.throws(() => safeHref('course', '../../outside.html'), BadRequestException);
  assert.throws(() => safeHref('course', 'https://example.com/launch.html'), BadRequestException);
});

test('SCORM session time accumulates as a standard total_time value', () => {
  assert.equal(parseScormTime('0001:02:03.45'), 3_723_450);
  assert.equal(parseScormTime('02:03'), 123_000);
  assert.equal(formatScormTime(parseScormTime('0001:02:03.45') + parseScormTime('00:00:02.55')), '0001:02:06.00');
  assert.throws(() => parseScormTime('00:61:00'), BadRequestException);
});

test('SCORM runtime state accepts standard writable values and excludes read-only fields', () => {
  assert.deepEqual(validateCmiData({
    'cmi.core.student_id': 'spoofed',
    'cmi.core.lesson_status': 'passed',
    'cmi.core.score.raw': '95',
    'cmi.suspend_data': 'resume-token',
  }), {
    'cmi.core.lesson_status': 'passed',
    'cmi.core.score.raw': '95',
    'cmi.suspend_data': 'resume-token',
  });
});

test('SCORM runtime state rejects unsupported keys, invalid scores, and oversized suspend data', () => {
  assert.throws(() => validateCmiData({ 'cmi.core.lesson_status': 'done' }), BadRequestException);
  assert.throws(() => validateCmiData({ 'cmi.core.score.raw': 'NaN' }), BadRequestException);
  assert.throws(() => validateCmiData({ 'cmi.unsupported': 'value' }), BadRequestException);
  assert.throws(() => validateCmiData({ 'cmi.suspend_data': 'x'.repeat(4097) }), BadRequestException);
});
