const LOCALIZED_DIGITS = /[٠-٩۰-۹]/g;

export function normalizeTotpInput(value: string): string {
    return value
        .replace(LOCALIZED_DIGITS, (digit) => {
            const codePoint = digit.codePointAt(0)!;
            const zero = codePoint >= 0x06f0 ? 0x06f0 : 0x0660;
            return String(codePoint - zero);
        })
        .replace(/\D/g, '')
        .slice(0, 6);
}
