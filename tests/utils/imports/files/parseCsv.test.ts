import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeText,
  parseCsv,
} from '../../../../src/utils/imports/files/parseCsv.ts';

test('quotes keep separators, line breaks and doubled quotes', () => {
  assert.deepEqual(
    parseCsv('Name,kcal\r\n"Rice, ""white""\ncooked", 130 \r\n'),
    [
      ['Name', 'kcal'],
      ['Rice, "white"\ncooked', '130'],
    ]
  );
});

test('empty lines go, empty cells stay', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b,c\n\n,,\n1,,3'), [
    ['a', 'b', 'c'],
    ['1', '', '3'],
  ]);
});

test('the separator comes from the first line, outside quotes', () => {
  assert.deepEqual(parseCsv('"a,b,c";d\n1,5;2'), [
    ['a,b,c', 'd'],
    ['1,5', '2'],
  ]);
  assert.deepEqual(parseCsv('a\tb\n1\t2')[1], ['1', '2']);
});

test('text that is not UTF-8 is still read', () => {
  assert.equal(decodeText(new Uint8Array([75, 0xe4, 115, 101])), 'Käse');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 65, 0, 66, 0])), 'AB');
});
