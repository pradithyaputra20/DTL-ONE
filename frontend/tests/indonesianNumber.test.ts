import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMinor } from '../src/lib/finance/money';
import { evaluateClientCalc } from '../src/lib/formatters/client';
import {
  formatCanonicalToIndonesian,
  formatIndonesianBlur,
  formatIndonesianInputChange,
  formatIndonesianNumber,
  formatLiveIndonesianInput,
  parseIndonesianNumber,
  parsePastedIndonesianNumber,
  stripRedundantTrailingZeros,
} from '../src/lib/formatters/indonesianNumber';

test('Keystroke-by-keystroke live typing NEVER misinterprets thousands dot as decimal (10000 bug regression)', () => {
  // Simulate typing "1", "0", "0", "0", "0", "0", "0" one character at a time
  const keys = ['1', '0', '0', '0', '0', '0', '0'];
  const expectedDisplay = ['1', '10', '100', '1.000', '10.000', '100.000', '1.000.000'];
  const expectedNumeric = [1, 10, 100, 1000, 10000, 100000, 1000000];

  let current = '';
  for (let i = 0; i < keys.length; i++) {
    const raw = current + keys[i];
    const res = formatLiveIndonesianInput(raw, raw.length, {
      allowDecimal: true,
      allowNegative: false,
      maxDecimals: 2,
    });
    assert.equal(
      res.formatted,
      expectedDisplay[i],
      `After typing key #${i + 1} (${raw}), expected "${expectedDisplay[i]}" but got "${res.formatted}"`
    );
    assert.equal(res.numericValue, expectedNumeric[i]);
    assert.equal(res.nextCursor, expectedDisplay[i].length);
    current = res.formatted;
  }

  // Typing "5000000,59" live
  let decInput = '';
  const seq = ['5', '0', '0', '0', '0', '0', '0', ',', '5', '9'];
  const expSeq = ['5', '50', '500', '5.000', '50.000', '500.000', '5.000.000', '5.000.000,', '5.000.000,5', '5.000.000,59'];
  for (let i = 0; i < seq.length; i++) {
    const raw = decInput + seq[i];
    const res = formatLiveIndonesianInput(raw, raw.length, { allowDecimal: true, maxDecimals: 2 });
    assert.equal(res.formatted, expSeq[i]);
    decInput = res.formatted;
  }
  assert.equal(formatLiveIndonesianInput(decInput, decInput.length, { maxDecimals: 2 }).numericValue, 5000000.59);
});

test('Backspace from 1.000 gives 100 (NEVER 1,00) and mid-string edits preserve cursor', () => {
  // Backspace last digit of "1.000" -> raw "1.00" MUST become "100", NEVER "1,00"
  const afterBackspace = formatLiveIndonesianInput('1.00', 4, { allowDecimal: true, maxDecimals: 2 });
  assert.equal(afterBackspace.formatted, '100');
  assert.equal(afterBackspace.numericValue, 100);
  assert.equal(afterBackspace.nextCursor, 3);

  // Backspace from "10.000" -> "10.00" -> MUST become "1.000"
  const bs10k = formatLiveIndonesianInput('10.00', 5, { allowDecimal: true, maxDecimals: 2 });
  assert.equal(bs10k.formatted, '1.000');
  assert.equal(bs10k.numericValue, 1000);

  // Mid-string insert: "50.000" with "1" inserted after "5" -> "510.000", cursor at 2
  const inserted = formatIndonesianInputChange('510.000', 2);
  assert.equal(inserted.formatted, '510.000');
  assert.equal(inserted.numericValue, 510000);
  assert.equal(inserted.nextCursor, 2);

  // Insert at start: "95.000" cursor at 1
  const startInsert = formatIndonesianInputChange('95.000', 1);
  assert.equal(startInsert.formatted, '95.000');
  assert.equal(startInsert.nextCursor, 1);

  // Typing digit causing new dot keeps caret after typed digit
  const rollover = formatIndonesianInputChange('1000', 4);
  assert.equal(rollover.formatted, '1.000');
  assert.equal(rollover.nextCursor, 5);
});

test('Livin by Mandiri blur padding and focus zero-stripping match PRD table exactly', () => {
  const cases: Array<[string, string, number]> = [
    ['100', '100,00', 100],
    ['1.000', '1.000,00', 1000],
    ['10.000', '10.000,00', 10000],
    ['100.000', '100.000,00', 100000],
    ['1.000.000', '1.000.000,00', 1000000],
    ['5.000.000', '5.000.000,00', 5000000],
    ['5.000.000,5', '5.000.000,50', 5000000.5],
    ['5.000.000,59', '5.000.000,59', 5000000.59],
  ];
  for (const [input, expectedDisplay, expectedNum] of cases) {
    const res = formatIndonesianBlur(input, { allowDecimal: true, maxDecimals: 2, padDecimals: 2 });
    assert.equal(res.formatted, expectedDisplay);
    assert.equal(res.numericValue, expectedNum);
    assert.equal(toMinor(res.numericValue!), Math.round(expectedNum * 100));
  }

  assert.equal(stripRedundantTrailingZeros('10.000,00'), '10.000');
  assert.equal(stripRedundantTrailingZeros('5.000.000,50'), '5.000.000,5');
  assert.equal(stripRedundantTrailingZeros('5.000.000,59'), '5.000.000,59');
  assert.equal(formatCanonicalToIndonesian(5000000.59, { padDecimals: 2, maxDecimals: 2 }), '5.000.000,59');
  assert.equal(formatCanonicalToIndonesian(10000, { padDecimals: 2, maxDecimals: 2 }), '10.000,00');
});

test('Indonesian number formatting, smart paste, and precision preserved', () => {
  assert.equal(formatIndonesianNumber(5000), '5.000');
  assert.equal(formatIndonesianNumber(500000), '500.000');
  assert.equal(formatIndonesianNumber(50000000), '50.000.000');
  assert.equal(formatIndonesianNumber(5000000.59), '5.000.000,59');
  assert.equal(formatIndonesianNumber('5000000.59'), '5.000.000,59');
  assert.equal(formatIndonesianNumber('5.000.000,59'), '5.000.000,59');
  assert.equal(formatIndonesianNumber(-25000, { allowNegative: true }), '-25.000');
  assert.equal(formatIndonesianNumber('5000,'), '5.000,');

  assert.equal(parsePastedIndonesianNumber('Rp 5.000.000,59').numericValue, 5000000.59);
  assert.equal(parsePastedIndonesianNumber('10.000,00').numericValue, 10000);
  assert.equal(parsePastedIndonesianNumber('5,000,000.59').numericValue, 5000000.59);
  assert.equal(parsePastedIndonesianNumber('5000000.59').formatted, '5.000.000,59');

  assert.equal(parseIndonesianNumber('5.000'), 5000);
  assert.equal(parseIndonesianNumber('5.000.000,59'), 5000000.59);
  assert.equal(parseIndonesianNumber('5,000,000.59'), 5000000.59);
  assert.equal(parseIndonesianNumber('-1.250,5'), -1250.5);
  assert.equal(parseIndonesianNumber(''), null);
});

test('evaluateClientCalc handles Indonesian padded, plain, and expression strings', () => {
  assert.equal(evaluateClientCalc('10.000'), 10000);
  assert.equal(evaluateClientCalc('10.000,00'), 10000);
  assert.equal(evaluateClientCalc('5.000.000,59'), 5000000.59);
  assert.equal(evaluateClientCalc('125000 + 25000'), 150000);
  assert.equal(evaluateClientCalc('50.000 + 25.000'), 75000);
  assert.equal(evaluateClientCalc('5.000.000,50 + 0,50'), 5000001);
  assert.equal(evaluateClientCalc('500.000 / 4'), 125000);
  assert.equal(evaluateClientCalc('100 × 2,5'), 250);
});
