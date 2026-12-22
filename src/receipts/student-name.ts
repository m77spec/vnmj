const arabicName = /[\u0600-\u06ff]/u;

function readNamePart(metadata: Record<string, unknown>, keys: string[]): string {
    for (const key of keys) {
        const value = metadata[key];
        if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return '';
}

export function getReceiptStudentName(value: unknown): string {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'غير مسجل';
    const metadata = value as Record<string, unknown>;

    const firstName = readNamePart(metadata, ['firstNameAr', 'firstName', 'givenName']);
    const fatherName = readNamePart(metadata, ['fatherNameAr', 'fatherName']);
    const familyName = readNamePart(metadata, ['familyNameAr', 'familyName', 'lastName', 'surname']);
    if (firstName && fatherName && familyName) {
        return [firstName, fatherName, familyName].join(' ');
    }

    for (const key of ['nameAr', 'fullName', 'nameEn']) {
        const name = metadata[key];
        if (typeof name !== 'string' || !name.trim()) continue;

        const parts = name.trim().split(/\s+/);
        if (arabicName.test(name) && parts.length === 3) return parts.reverse().join(' ');
        return name.trim();
    }

    return 'غير مسجل';
}
