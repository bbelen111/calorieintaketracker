import assert from 'node:assert/strict';
import test from 'node:test';
import { ImportFileError } from '../../../../src/utils/imports/files/importFileError.ts';
import { readImportFile } from '../../../../src/utils/imports/files/readImportFile.ts';
import { MAX_UNPACKED_BYTES } from '../../../../src/utils/imports/files/readZip.ts';
import { createZip } from './zipFixture.ts';

const open = async (name: string, content: BlobPart) =>
  readImportFile(new File([content], name));

const openTables = async (name: string, content: BlobPart) => {
  const file = await open(name, content);
  assert.equal(file.kind, 'tables');
  return file.kind === 'tables' ? file.tables : [];
};

const rejects = (name: string, content: BlobPart, message: RegExp) =>
  assert.rejects(
    open(name, content),
    (error) => error instanceof ImportFileError && message.test(error.message)
  );

test('a CSV becomes one table with its header split off', async () => {
  assert.deepEqual(
    await openTables('w.csv', 'Date,Weight\n2026-06-01,82.4\n'),
    [
      {
        name: 'w.csv',
        headers: ['Date', 'Weight'],
        rows: [['2026-06-01', '82.4']],
      },
    ]
  );
});

test('a title above the list is skipped, a missing header is named', async () => {
  const [titled] = await openTables(
    'a.csv',
    'My export\nDate,Weight\n2026-06-01,82\n'
  );
  assert.deepEqual(titled?.headers, ['Date', 'Weight']);
  const [bare] = await openTables('b.csv', '2026-06-01,82\n2026-06-02,81\n');
  assert.deepEqual(bare?.headers, ['Column 1', 'Column 2']);
  assert.equal(bare?.rows.length, 2);
});

test('a zip gives its lists and skips everything else', async () => {
  for (const isStored of [true, false]) {
    const tables = await openTables(
      'export.zip',
      createZip(
        {
          'data/weight.csv': 'Date,Weight\n2026-06-01,82\n',
          'data/photo.jpg': 'not a list',
          '__MACOSX/data/._weight.csv': 'x,y\n1,2\n',
          'steps.csv': 'Date,Steps\n2026-06-01,9000\n',
        },
        { isStored }
      )
    );
    assert.deepEqual(
      tables.map(({ name }) => name),
      ['weight.csv', 'steps.csv']
    );
  }
});

test('a spreadsheet gives its sheets, with Excel dates as serial numbers', async () => {
  const sheet = `<worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Weight &amp; more</t></is></c></row>
    <row r="2"/>
    <row r="3"><c r="A3" s="1"><v>46174</v></c><c r="B3"/><c r="C3"><v>82.4</v></c></row>
  </sheetData></worksheet>`;
  const [table, ...rest] = await openTables(
    'log.xlsx',
    createZip({
      'xl/workbook.xml':
        '<workbook><sheets><sheet name="Body" sheetId="1" r:id="rId3"/><sheet name="Empty" sheetId="2" r:id="rId4"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Id="rId3" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId4"/></Relationships>',
      'xl/sharedStrings.xml':
        '<sst><si><r><t>Da</t></r><r><t>te</t></r><rPh><t>x</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml': sheet,
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
    })
  );
  assert.equal(rest.length, 0);
  assert.deepEqual(table, {
    name: 'Body',
    headers: ['Date', 'Column 2', 'Weight & more'],
    rows: [['46174', '', '82.4']],
  });
});

test('an Energy Map backup is recognised, other JSON is refused', async () => {
  const backup = JSON.stringify({
    app: 'Energy Map',
    formatVersion: 1,
    data: { weightEntries: [] },
  });
  assert.equal((await open('backup.json', backup)).kind, 'backup');
  await rejects('other.json', '{"a": 1}', /isn't an Energy Map export/);
});

test('what cannot be read says why', async () => {
  await rejects(
    'photo.jpg',
    new Uint8Array([1, 0, 2, 0]),
    /nothing the app can read/
  );
  await rejects('empty.csv', '', /nothing the app can read/);
  await rejects('header.csv', 'Date,Weight\n', /nothing the app can read/);
  await rejects(
    'photos.zip',
    createZip({ 'a.jpg': 'x' }),
    /nothing the app can read/
  );
  await rejects(
    'cut.zip',
    createZip({ 'a.csv': 'Date,Weight\n2026-06-01,82\n' }).slice(0, 60),
    /damaged/
  );
  await rejects(
    'locked.zip',
    createZip({ 'a.csv': 'Date,Weight\n1,2\n' }, { flags: 1 }),
    /password/
  );
});

test('a zip that unpacks to far more than it holds is stopped', async () => {
  await rejects(
    'bomb.zip',
    createZip({ 'a.csv': '0'.repeat(MAX_UNPACKED_BYTES + 1) }),
    /too large/
  );
});
