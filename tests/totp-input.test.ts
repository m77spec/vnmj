import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTotpInput } from '../frontend/src/lib/totp-code';

test('TOTP input normalizes Arabic-Indic and Persian numerals', () => {
    assert.equal(normalizeTotpInput('١٢٣٤٥٦'), '123456');
    assert.equal(normalizeTotpInput('۱۲۳۴۵۶'), '123456');
});

test('TOTP input strips non-digits and caps the code at six digits', () => {
    assert.equal(normalizeTotpInput('12 34-56x789'), '123456');
});
