import { createHash, randomBytes, randomUUID } from 'crypto';
import { posix } from 'path';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { EnrollmentStatus, Prisma, Role, ScormPackage } from '@prisma/client';
import { XMLParser } from 'fast-xml-parser';
import * as unzipper from 'unzipper';
import { deleteStoredObject, getStoredObject, isMissingStoredObject, isObjectStorageEnabled, storePrivateBuffer } from '../common/upload-storage';
import { PrismaService } from '../prisma/prisma.service';
import { LessonsService } from './lessons.service';

const MAX_ARCHIVE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 500 * 1024 * 1024;
const MAX_FILE_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
const MAX_ARCHIVE_FILES = 2000;
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const LAUNCH_SESSION_MS = 8 * 60 * 60 * 1000;
const SCORM_STATUSES = new Set(['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted']);

const READ_ONLY_CMI_KEYS = new Set([
  'cmi._version',
  'cmi.core.student_id',
  'cmi.core.student_name',
  'cmi.core.credit',
  'cmi.core.entry',
  'cmi.core.lesson_mode',
  'cmi.core.total_time',
  'cmi.launch_data',
  'cmi.core._children',
  'cmi.core.score._children',
  'cmi.comments_from_lms',
  'cmi.student_data._children',
  'cmi.student_data.mastery_score',
  'cmi.student_data.max_time_allowed',
  'cmi.student_data.time_limit_action',
  'cmi.interactions._children',
  'cmi.interactions._count',
  'cmi.objectives._children',
  'cmi.objectives._count',
  'cmi.student_preference._children',
]);

const CMI_KEYS = new Set([
  'cmi.core.lesson_location',
  'cmi.core.lesson_status',
  'cmi.core.score.raw',
  'cmi.core.score.min',
  'cmi.core.score.max',
  'cmi.core.session_time',
  'cmi.core.exit',
  'cmi.suspend_data',
  'cmi.comments',
  'cmi.student_preference.audio',
  'cmi.student_preference.language',
  'cmi.student_preference.speed',
  'cmi.student_preference.text',
]);

interface ArchiveFile {
  path: string;
  buffer: Buffer;
}

interface ParsedPackage {
  title: string;
  identifier: string | null;
  launchPath: string;
  files: ArchiveFile[];
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function array(value: unknown): unknown[] {
  return value === undefined || value === null ? [] : Array.isArray(value) ? value : [value];
}

function attribute(value: unknown, key: string): string | null {
  const found = record(value)[`@_${key}`];
  return typeof found === 'string' && found.trim() ? found.trim() : null;
}

function xmlText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  return typeof record(value)['#text'] === 'string' ? String(record(value)['#text']).trim() : '';
}

export function normalizeArchivePath(value: string): string {
  const packagePath = value.replace(/^(?:\.\/)+/, '');
  if (!packagePath) throw new BadRequestException('The SCORM archive contains an invalid file path.');
  value = packagePath;
  if (!value || value.includes('\0') || value.includes('\\') || value.startsWith('/') || /^[a-z]:/i.test(value)) {
    throw new BadRequestException('The SCORM archive contains an invalid file path.');
  }
  const segments = value.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new BadRequestException('The SCORM archive contains an invalid file path.');
  }
  const normalized = posix.normalize(value);
  if (normalized === '.' || normalized.startsWith('../') || normalized.startsWith('/')) {
    throw new BadRequestException('The SCORM archive contains an invalid file path.');
  }
  return normalized;
}

export function safeHref(basePath: string, href: string): string {
  if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//') || /[?#]/.test(href) || href.includes('\\')) {
    throw new BadRequestException('The SCORM manifest has an unsupported launch URL.');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    throw new BadRequestException('The SCORM manifest has an invalid launch URL.');
  }
  const target = posix.normalize(posix.join(basePath, decoded));
  if (target === '.' || target.startsWith('../') || target.startsWith('/')) {
    throw new BadRequestException('The SCORM manifest launch URL is outside the package.');
  }
  return target;
}

function firstLaunchableItem(items: unknown[]): Record<string, unknown> | null {
  for (const candidate of items) {
    const item = record(candidate);
    if (attribute(item, 'identifierref')) return item;
    const nested = firstLaunchableItem(array(item.item));
    if (nested) return nested;
  }
  return null;
}

export function findSco(manifest: Record<string, unknown>) {
  const organizations = record(manifest.organizations);
  const organizationList = array(organizations.organization).map(record);
  if (organizationList.length === 0) throw new BadRequestException('The SCORM manifest has no organization.');
  const selectedOrganization = organizationList.find((item) => attribute(organizations, 'default') === attribute(item, 'identifier'))
    ?? organizationList[0];
  const schemaVersion = xmlText(record(manifest.metadata).schemaversion);
  if (schemaVersion && schemaVersion !== '1.2') {
    throw new BadRequestException('Only SCORM 1.2 packages are supported.');
  }
  const item = firstLaunchableItem(array(selectedOrganization.item));
  const resourceId = item && attribute(item, 'identifierref');
  if (!resourceId) throw new BadRequestException('The SCORM manifest has no launchable SCO.');
  const resources = array(record(manifest.resources).resource).map(record);
  const resource = resources.find((candidate) => attribute(candidate, 'identifier') === resourceId);
  const scormType = resource && (attribute(resource, 'adlcp:scormtype') ?? attribute(resource, 'scormtype'));
  const href = resource && attribute(resource, 'href');
  if (!resource || scormType?.toLowerCase() !== 'sco' || !href) {
    throw new BadRequestException('The SCORM manifest does not reference a SCORM 1.2 SCO.');
  }
  return {
    title: xmlText(item?.title) || xmlText(selectedOrganization.title) || 'SCORM lesson',
    identifier: attribute(manifest, 'identifier'),
    href,
  };
}

export async function parseScormArchive(buffer: Buffer): Promise<ParsedPackage> {
  if (buffer.length < 4 || buffer.length > MAX_ARCHIVE_BYTES ||
    !([0x03, 0x05, 0x07].includes(buffer[2]) && buffer[0] === 0x50 && buffer[1] === 0x4b)) {
    throw new BadRequestException('Upload a valid SCORM ZIP archive no larger than 100 MB.');
  }

  let directory: unzipper.CentralDirectory;
  try {
    directory = await unzipper.Open.buffer(buffer);
  } catch {
    throw new BadRequestException('The uploaded ZIP archive is damaged or unsupported.');
  }
  if (directory.files.length > MAX_ARCHIVE_FILES) {
    throw new BadRequestException(`The SCORM archive cannot contain more than ${MAX_ARCHIVE_FILES} files.`);
  }

  let totalUncompressed = 0;
  const paths = new Set<string>();
  const archiveFiles: ArchiveFile[] = [];
  for (const entry of directory.files) {
    const rawPath = entry.path.replace(/\/+$/, '');
    if (!rawPath || rawPath === '.') continue;
    const path = normalizeArchivePath(rawPath);
    if (paths.has(path)) throw new BadRequestException('The SCORM archive contains duplicate file paths.');
    paths.add(path);
    const unixMode = (entry.externalFileAttributes >>> 16) & 0xf000;
    if (unixMode === 0xa000 || (entry.flags & 1) !== 0 || !['File', 'Directory'].includes(entry.type)) {
      throw new BadRequestException('The SCORM archive contains an unsupported file type.');
    }
    if (entry.type === 'Directory') continue;
    if (entry.uncompressedSize > MAX_FILE_UNCOMPRESSED_BYTES) {
      throw new BadRequestException('Each SCORM file must be 20 MB or smaller after extraction.');
    }
    totalUncompressed += entry.uncompressedSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new BadRequestException('The SCORM archive exceeds the 500 MB extracted-size limit.');
    }
    if (entry.uncompressedSize > Math.max(1024 * 1024, entry.compressedSize * 200)) {
      throw new BadRequestException('The SCORM archive has an unsafe compression ratio.');
    }
    const stream = entry.stream();
    const chunks: Buffer[] = [];
    let actualSize = 0;
    try {
      for await (const chunk of stream) {
        const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        actualSize += part.length;
        if (actualSize > MAX_FILE_UNCOMPRESSED_BYTES ||
          totalUncompressed - entry.uncompressedSize + actualSize > MAX_TOTAL_UNCOMPRESSED_BYTES) {
          stream.destroy();
          throw new BadRequestException('The SCORM archive exceeds the extracted-size limit.');
        }
        chunks.push(part);
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('The SCORM archive contains a damaged file.');
    }
    if (actualSize !== entry.uncompressedSize) {
      throw new BadRequestException('The SCORM archive contains a damaged file.');
    }
    archiveFiles.push({ path, buffer: Buffer.concat(chunks, actualSize) });
  }

  const manifestEntry = archiveFiles.find((file) => file.path.toLowerCase().endsWith('/imsmanifest.xml') || file.path.toLowerCase() === 'imsmanifest.xml');
  if (!manifestEntry || manifestEntry.buffer.length > MAX_MANIFEST_BYTES) {
    throw new BadRequestException('The ZIP must contain a valid imsmanifest.xml no larger than 5 MB.');
  }
  const basePath = posix.dirname(manifestEntry.path) === '.' ? '' : posix.dirname(manifestEntry.path);
  let manifest: Record<string, unknown>;
  try {
    const manifestXml = manifestEntry.buffer.toString('utf8').replace(/<!DOCTYPE[^>]*>/gi, '');
    const parsed = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      parseTagValue: false,
      processEntities: false,
      trimValues: true,
    }).parse(manifestXml);
    manifest = record(parsed.manifest);
  } catch {
    throw new BadRequestException('The SCORM manifest is not valid XML.');
  }
  if (!Object.keys(manifest).length) throw new BadRequestException('The SCORM manifest is invalid.');

  const sco = findSco(manifest);
  const launchPath = safeHref(basePath, sco.href);
  const launchFile = archiveFiles.find((file) => file.path === launchPath);
  if (!launchFile || !/\.html?$/i.test(launchPath)) {
    throw new BadRequestException('The SCORM launch file must be an HTML file included in the archive.');
  }

  const packageFiles = archiveFiles
    .filter((file) => !basePath || file.path.startsWith(`${basePath}/`))
    .map((file) => ({
      path: basePath ? file.path.slice(basePath.length + 1) : file.path,
      buffer: file.buffer,
    }));
  const relativeLaunchPath = basePath ? launchPath.slice(basePath.length + 1) : launchPath;
  return {
    title: sco.title.slice(0, 200),
    identifier: sco.identifier?.slice(0, 200) ?? null,
    launchPath: relativeLaunchPath,
    files: packageFiles,
  };
}

function isIndexedCmiKey(key: string): boolean {
  return /^cmi\.(?:interactions|objectives)\.\d+\.(?:id|time|type|weighting|student_response|result|latency|description|status|score\.(?:raw|min|max)|objectives\._count|objectives\.\d+\.id|correct_responses\._count|correct_responses\.\d+\.pattern)$/.test(key);
}

function isReadOnlyCmiKey(key: string): boolean {
  return READ_ONLY_CMI_KEYS.has(key) ||
    /^cmi\.interactions\.\d+\.(?:objectives|correct_responses)\._count$/.test(key);
}

function maxCmiLength(key: string): number {
  if (key === 'cmi.suspend_data') return 4096;
  if (key === 'cmi.comments') return 4096;
  if (key.endsWith('.description')) return 250;
  if (key.endsWith('.student_response')) return 1000;
  return 255;
}

export function parseScormTime(value: string): number {
  if (!value) return 0;
  const match = /^(?:(\d{2,4}):)?(\d{2}):(\d{2})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new BadRequestException('Invalid SCORM session time.');
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const centiseconds = Number((match[4] ?? '0').padEnd(2, '0'));
  if (minutes > 59 || seconds > 59) throw new BadRequestException('Invalid SCORM session time.');
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + centiseconds * 10;
}

export function formatScormTime(milliseconds: number): string {
  const bounded = Math.min(Math.max(0, Math.floor(milliseconds)), 35999999990);
  const totalCentiseconds = Math.floor(bounded / 10);
  const hours = Math.floor(totalCentiseconds / 360000);
  const minutes = Math.floor((totalCentiseconds % 360000) / 6000);
  const seconds = Math.floor((totalCentiseconds % 6000) / 100);
  const centiseconds = totalCentiseconds % 100;
  return `${String(hours).padStart(4, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centiseconds).padStart(2, '0')}`;
}

export function validateCmiData(value: unknown): Record<string, string> {
  const input = record(value);
  const entries = Object.entries(input);
  if (entries.length > 500) throw new BadRequestException('The SCORM runtime state contains too many values.');
  const validated: Record<string, string> = {};
  for (const [key, raw] of entries) {
    if (isReadOnlyCmiKey(key)) continue;
    if (!(CMI_KEYS.has(key) || isIndexedCmiKey(key))) {
      throw new BadRequestException(`Unsupported SCORM 1.2 data-model element: ${key}`);
    }
    if (typeof raw !== 'string' || raw.length > maxCmiLength(key)) {
      throw new BadRequestException(`Invalid value for SCORM element: ${key}`);
    }
    if (key === 'cmi.core.lesson_status' && !SCORM_STATUSES.has(raw)) {
      throw new BadRequestException('Invalid SCORM lesson status.');
    }
    if (/^cmi\.core\.score\.(?:raw|min|max)$/.test(key) || /^cmi\.(?:interactions|objectives)\.\d+\.score\.(?:raw|min|max)$/.test(key)) {
      if (raw !== '' && (!Number.isFinite(Number(raw)) || Math.abs(Number(raw)) > 100000)) {
        throw new BadRequestException(`Invalid numeric score for SCORM element: ${key}`);
      }
    }
    if (key === 'cmi.core.session_time') parseScormTime(raw);
    validated[key] = raw;
  }
  if (Buffer.byteLength(JSON.stringify(validated), 'utf8') > 64 * 1024) {
    throw new BadRequestException('The SCORM runtime state exceeds the 64 KB limit.');
  }
  return validated;
}

function mimeType(path: string): string {
  const extension = posix.extname(path).toLowerCase();
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.xhtml': 'application/xhtml+xml',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.bmp': 'image/bmp',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.m4v': 'video/mp4',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
  };
  return types[extension] ?? 'application/octet-stream';
}

function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => ({
    '<': '\\u003c',
    '>': '\\u003e',
    '&': '\\u0026',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029',
  })[char] ?? char);
}

function scormApiScript(initialData: Record<string, string>): string {
  const data = scriptSafeJson(initialData);
  const writableKeys = scriptSafeJson([...CMI_KEYS]);
  return `<script>
(function(){
var cmi=${data};
var writable=${writableKeys};
var initialized=false;
var errorCode="0";
var statuses=["passed","completed","failed","incomplete","browsed","not attempted"];
var readonly={"cmi._version":1,"cmi.core.student_id":1,"cmi.core.student_name":1,"cmi.core.credit":1,"cmi.core.entry":1,"cmi.core.lesson_mode":1,"cmi.core.total_time":1,"cmi.launch_data":1,"cmi.comments_from_lms":1,"cmi.student_data.mastery_score":1,"cmi.student_data.max_time_allowed":1,"cmi.student_data.time_limit_action":1,"cmi.core._children":1,"cmi.core.score._children":1,"cmi.student_data._children":1,"cmi.student_preference._children":1,"cmi.interactions._children":1,"cmi.interactions._count":1,"cmi.objectives._children":1,"cmi.objectives._count":1};
function dynamicReadonly(k){return /^cmi\\.interactions\\.\\d+\\.(objectives|correct_responses)\\._count$/.test(k)}
function indexed(k){return /^cmi\\.(interactions|objectives)\\.\\d+\\.(id|time|type|weighting|student_response|result|latency|description|status|score\\.(raw|min|max)|objectives\\._count|objectives\\.\\d+\\.id|correct_responses\\._count|correct_responses\\.\\d+\\.pattern)$/.test(k)}
function supported(k){return !!readonly[k]||dynamicReadonly(k)||writable.indexOf(k)>=0||indexed(k)}
function valid(k,v){if(readonly[k]||dynamicReadonly(k)||!supported(k))return false;if(k==="cmi.core.lesson_status"&&statuses.indexOf(v)<0)return false;if(k==="cmi.suspend_data"&&v.length>4096)return false;if(k.indexOf(".score.")>=0&&v!==""&&(!Number.isFinite(Number(v))||Math.abs(Number(v))>100000))return false;return true}
function count(prefix){var max=-1;Object.keys(cmi).forEach(function(k){var index=k.slice(prefix.length+1).split(".")[0];if(index!==""&&Number.isFinite(Number(index))&&String(Number(index))===index)max=Math.max(max,Number(index))});return String(max+1)}
function notify(){try{parent.postMessage({__laxalabScorm12:true,command:"commit",cmiData:cmi},"*")}catch(e){}}
window.API={
LMSInitialize:function(){if(initialized){errorCode="101";return "false"}initialized=true;errorCode="0";return "true"},
LMSFinish:function(){if(!initialized){errorCode="301";return "false"}notify();initialized=false;errorCode="0";return "true"},
LMSGetValue:function(k){if(!initialized){errorCode="301";return ""}if(!supported(k)){errorCode="401";return ""}errorCode="0";if(k.endsWith("._count"))return count(k.slice(0,-7));return typeof cmi[k]==="undefined"?"":String(cmi[k])},
LMSSetValue:function(k,v){if(!initialized){errorCode="301";return "false"}v=String(v);if(!valid(k,v)){errorCode="402";return "false"}cmi[k]=v;errorCode="0";return "true"},
LMSCommit:function(){if(!initialized){errorCode="301";return "false"}notify();errorCode="0";return "true"},
LMSGetLastError:function(){return errorCode},
LMSGetErrorString:function(code){return ({"0":"No error","101":"Already initialized","301":"Not initialized","401":"Not implemented","402":"Invalid set value"}[String(code)]||"Unknown error")},
LMSGetDiagnostic:function(code){return this.LMSGetErrorString(code)}
};
window.addEventListener("pagehide",notify);
})();
</script>`;
}

@Injectable()
export class ScormService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lessons: LessonsService,
  ) {}

  async uploadPackage(openingId: string, moduleId: string, file: Express.Multer.File, actorId: string, role: Role) {
    if (!file?.buffer?.length) throw new BadRequestException('A SCORM ZIP file is required.');
    if (file.buffer.length > MAX_ARCHIVE_BYTES) throw new BadRequestException('SCORM archives must be 100 MB or smaller.');
    if (!file.originalname.toLowerCase().endsWith('.zip')) throw new BadRequestException('Upload a .zip SCORM package.');
    if (!isObjectStorageEnabled()) {
      throw new ServiceUnavailableException('Shared R2 storage must be configured before SCORM packages can be uploaded.');
    }

    await this.lessons.assertCanUploadOpeningFile(openingId, actorId, role);
    const opening = await this.prisma.courseOpening.findUnique({ where: { id: openingId }, select: { courseId: true } });
    const module = await this.prisma.module.findUnique({ where: { id: moduleId }, select: { courseId: true, openingId: true } });
    if (!opening || !module || module.courseId !== opening.courseId || (module.openingId && module.openingId !== openingId)) {
      throw new NotFoundException('Lesson not found in this course batch.');
    }

    const parsed = await parseScormArchive(file.buffer);
    const existing = await this.prisma.scormPackage.findUnique({
      where: { openingId_moduleId: { openingId, moduleId } },
      select: { id: true, storagePrefix: true, files: true },
    });
    const packageId = existing?.id ?? randomUUID();
    const storageId = randomUUID();
    const storagePrefix = `uploads/private/scorm/${storageId}`;
    const storedKeys: string[] = [];

    let saved: ScormPackage;
    try {
      for (const item of parsed.files) {
        const directory = posix.dirname(item.path);
        const key = await storePrivateBuffer(
          `private/scorm/${storageId}${directory === '.' ? '' : `/${directory}`}`,
          posix.basename(item.path),
          item.buffer,
          mimeType(item.path),
        );
        storedKeys.push(key);
      }

      saved = await this.prisma.$transaction(async (transaction) => {
        const packageRecord = await transaction.scormPackage.upsert({
          where: { openingId_moduleId: { openingId, moduleId } },
          create: {
            id: packageId,
            openingId,
            moduleId,
            title: parsed.title,
            storagePrefix,
            launchPath: parsed.launchPath,
            manifestIdentifier: parsed.identifier,
            files: parsed.files.map((item) => item.path),
          },
          update: {
            title: parsed.title,
            storagePrefix,
            launchPath: parsed.launchPath,
            manifestIdentifier: parsed.identifier,
            files: parsed.files.map((item) => item.path),
          },
        });
        if (existing) {
          await transaction.scormAttempt.deleteMany({ where: { scormPackageId: packageRecord.id } });
          await transaction.scormLaunchSession.deleteMany({ where: { scormPackageId: packageRecord.id } });
        }
        return packageRecord;
      });

    } catch (error) {
      await Promise.all(storedKeys.map((key) => deleteStoredObject(key)));
      throw error;
    }
    if (existing) {
      await Promise.all(existing.files.map((path) => deleteStoredObject(`${existing.storagePrefix}/${path}`)));
    }
    return { id: saved.id, title: saved.title, launchPath: saved.launchPath };
  }

  async start(packageId: string, enrollmentId: string, studentId: string) {
    const enrollment = await this.prisma.enrollment.findUnique({
      where: { id: enrollmentId },
      select: { id: true, studentId: true, status: true, openingId: true, courseId: true },
    });
    if (!enrollment || enrollment.studentId !== studentId || enrollment.status !== EnrollmentStatus.APPROVED) {
      throw new ForbiddenException('An approved enrollment is required to launch this SCORM lesson.');
    }
    const scormPackage = await this.prisma.scormPackage.findUnique({ where: { id: packageId } });
    if (!scormPackage) {
      throw new NotFoundException('SCORM package not found for this course batch.');
    }
    const progress = await this.lessons.courseProgress(enrollment.courseId, studentId);
    if (scormPackage.openingId !== progress.openingId) {
      throw new NotFoundException('SCORM package not found for this course batch.');
    }
    const moduleProgress = progress.modules.find((item) => item.id === scormPackage.moduleId);
    if (!moduleProgress) throw new NotFoundException('Lesson not found in this course.');
    if (moduleProgress.locked) throw new ConflictException('Pass the required quiz before opening this lesson.');

    const user = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { email: true },
    });
    const studentName = user?.email || studentId;
    const attempt = await this.prisma.scormAttempt.upsert({
      where: { enrollmentId_scormPackageId: { enrollmentId, scormPackageId: packageId } },
      create: {
        enrollmentId,
        scormPackageId: packageId,
        cmiData: {
          'cmi.core.student_id': studentId,
          'cmi.core.student_name': studentName,
          'cmi.core.credit': 'credit',
          'cmi.core.lesson_mode': 'normal',
          'cmi.core.entry': 'ab-initio',
          'cmi.core.lesson_status': 'not attempted',
          'cmi.core.total_time': '0000:00:00.00',
          'cmi._version': '3.4',
          'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
          'cmi.core.score._children': 'raw,min,max',
          'cmi.student_data._children': 'mastery_score,max_time_allowed,time_limit_action',
          'cmi.student_preference._children': 'audio,language,speed,text',
          'cmi.interactions._children': 'id,objectives,time,type,correct_responses,weighting,student_response,result,latency,description',
          'cmi.interactions._count': '0',
          'cmi.objectives._children': 'id,score,status',
          'cmi.objectives._count': '0',
          'cmi.comments_from_lms': '',
        },
      },
      update: {},
      select: { cmiData: true, totalTime: true },
    });

    const rawToken = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + LAUNCH_SESSION_MS);
    const totalTimeBase = attempt.totalTime || '0000:00:00.00';
    await this.prisma.scormLaunchSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.scormLaunchSession.create({
      data: {
        tokenHash: createHash('sha256').update(rawToken).digest('hex'),
        expiresAt,
        totalTimeBase,
        enrollmentId,
        scormPackageId: packageId,
      },
    });

    return {
      launchUrl: `/lms/scorm/content/${rawToken}/${scormPackage.launchPath.split('/').map(encodeURIComponent).join('/')}`,
      sessionToken: rawToken,
      expiresAt,
      cmiData: attempt.cmiData,
    };
  }

  private async resolveSession(rawToken: string) {
    if (!/^[a-f0-9]{64}$/.test(rawToken)) throw new ForbiddenException('SCORM launch session is invalid or expired.');
    const session = await this.prisma.scormLaunchSession.findUnique({
      where: { tokenHash: createHash('sha256').update(rawToken).digest('hex') },
      include: {
        enrollment: { select: { id: true, studentId: true, status: true } },
        scormPackage: true,
      },
    });
    if (!session || session.expiresAt <= new Date() || session.enrollment.status !== EnrollmentStatus.APPROVED) {
      throw new ForbiddenException('SCORM launch session is invalid or expired.');
    }
    return session;
  }

  async getContent(rawToken: string, requestedPath: string) {
    const session = await this.resolveSession(rawToken);
    if (!requestedPath || requestedPath.includes('\\') || requestedPath.includes('\0') || requestedPath.startsWith('/') ||
      requestedPath.split('/').some((part) => !part || part === '.' || part === '..')) {
      throw new NotFoundException('SCORM content not found.');
    }
    const path = posix.normalize(requestedPath);
    if (path === '.' || path.startsWith('../') || path.split('/').some((part) => !part || part === '.' || part === '..') ||
      !session.scormPackage.files.includes(path)) {
      throw new NotFoundException('SCORM content not found.');
    }

    let stored;
    try {
      stored = await getStoredObject(`${session.scormPackage.storagePrefix}/${path}`);
    } catch (error) {
      if (isMissingStoredObject(error)) throw new NotFoundException('SCORM content is no longer available.');
      throw error;
    }
    const buffer = Buffer.from(await stored.body.transformToByteArray());
    const contentType = mimeType(path);
    const isHtml = /\.html?$/i.test(path);
    if (path !== session.scormPackage.launchPath || !isHtml) return { buffer, contentType, isHtml };

    const attempt = await this.prisma.scormAttempt.findUnique({
      where: {
        enrollmentId_scormPackageId: {
          enrollmentId: session.enrollmentId,
          scormPackageId: session.scormPackageId,
        },
      },
      select: { cmiData: true },
    });
    const cmiData = record(attempt?.cmiData) as Record<string, string>;
    if (cmiData['cmi.suspend_data'] || cmiData['cmi.core.lesson_location']) cmiData['cmi.core.entry'] = 'resume';
    cmiData['cmi.core.total_time'] = session.totalTimeBase;
    cmiData['cmi.core.session_time'] = '';
    const apiScript = scormApiScript(cmiData);
    let html = buffer.toString('utf8');
    if (/<\/head\s*>/i.test(html)) html = html.replace(/<\/head\s*>/i, `${apiScript}</head>`);
    else html = `${apiScript}${html}`;
    return { buffer: Buffer.from(html), contentType, isHtml: true };
  }

  async saveProgress(rawToken: string, studentId: string, data: unknown) {
    const session = await this.resolveSession(rawToken);
    if (session.enrollment.studentId !== studentId) throw new ForbiddenException('This SCORM session belongs to another student.');
    const updates = validateCmiData(record(data).cmiData);
    const prior = await this.prisma.scormAttempt.findUnique({
      where: {
        enrollmentId_scormPackageId: {
          enrollmentId: session.enrollmentId,
          scormPackageId: session.scormPackageId,
        },
      },
      select: { cmiData: true },
    });
    if (!prior) throw new NotFoundException('SCORM attempt not found.');
    const authoritative = record(prior.cmiData);
    const next = { ...authoritative, ...updates };
    const status = typeof next['cmi.core.lesson_status'] === 'string' ? next['cmi.core.lesson_status'] : 'not attempted';
    const rawScore = typeof next['cmi.core.score.raw'] === 'string' && next['cmi.core.score.raw'] !== ''
      ? Number(next['cmi.core.score.raw'])
      : null;
    const sessionTime = updates['cmi.core.session_time'] ?? '';
    const totalTime = formatScormTime(parseScormTime(session.totalTimeBase) + parseScormTime(sessionTime));
    next['cmi.core.total_time'] = totalTime;
    await this.prisma.scormAttempt.update({
      where: {
        enrollmentId_scormPackageId: {
          enrollmentId: session.enrollmentId,
          scormPackageId: session.scormPackageId,
        },
      },
      data: {
        cmiData: next as Prisma.InputJsonValue,
        lessonStatus: status,
        scoreRaw: rawScore,
        totalTime,
      },
    });

    if (status === 'completed' || status === 'passed') {
      const enrollment = await this.prisma.enrollment.findUnique({
        where: { id: session.enrollmentId },
        select: { courseId: true },
      });
      if (enrollment) {
        const progress = await this.lessons.courseProgress(enrollment.courseId, studentId);
        const module = progress.modules.find((item) => item.id === session.scormPackage.moduleId);
        if (module && module.canComplete && !module.completed) {
          await this.lessons.markComplete(session.enrollmentId, session.scormPackage.moduleId, studentId);
        }
      }
    }
    return { saved: true, lessonStatus: status, scoreRaw: rawScore };
  }
}
