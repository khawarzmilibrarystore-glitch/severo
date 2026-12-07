import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleDocAppendRequests,
  buildMimeEmailBase64Url,
  decodeBase64UrlToUtf8,
  extractPlainTextFromGmailPayload,
  extractTextFromGoogleDoc,
  isValidGoogleId,
  sanitizeMimeHeaderValue,
} from './workspaceParsers.ts';

test('sanitizeMimeHeaderValue blocks CRLF header injection', () => {
  const dirty = "user@example.com\r\nBcc: evil@attacker.test\nSubject: Fake";
  const clean = sanitizeMimeHeaderValue(dirty);
  assert.equal(clean.includes('\r'), false);
  assert.equal(clean.includes('\n'), false);
});

test('buildMimeEmailBase64Url encodes Arabic UTF-8 email safely', () => {
  const encoded = buildMimeEmailBase64Url({
    to: 'customer@example.com\r\n',
    subject: 'فاتورة مكتبة الخوارزمي',
    body: 'مرحبًا بكم في مكتبة الخوارزمي.\nالإجمالي: 345.00 ج.م',
  });
  const decoded = decodeBase64UrlToUtf8(encoded);
  assert.match(decoded, /^To: customer@example\.com\r\n/);
  assert.match(decoded, /Subject: =\?UTF-8\?B\?/);
  assert.match(decoded, /مرحبًا بكم في مكتبة الخوارزمي/);
});

test('extractPlainTextFromGmailPayload prefers text/plain and strips unsafe HTML safely', () => {
  const plain = extractPlainTextFromGmailPayload({
    mimeType: 'multipart/alternative',
    parts: [
      {
        mimeType: 'text/plain',
        body: {
          data: Buffer.from('Hello from supplier', 'utf8').toString('base64url'),
        },
      },
      {
        mimeType: 'text/html',
        body: {
          data: Buffer.from('<script>alert(1)</script><p>HTML</p>', 'utf8').toString('base64url'),
        },
      },
    ],
  });
  assert.equal(plain, 'Hello from supplier');

  const htmlFallback = extractPlainTextFromGmailPayload({
    mimeType: 'text/html',
    body: {
      data: Buffer.from('<style>body{color:red}</style><script>evil()</script><p>Order #PO-101</p><p>Confirmed</p>', 'utf8').toString('base64url'),
    },
  });
  assert.equal(htmlFallback.includes('<script>'), false);
  assert.equal(htmlFallback.includes('evil()'), false);
  assert.match(htmlFallback, /Order #PO-101/);
  assert.match(htmlFallback, /Confirmed/);
});

test('extractTextFromGoogleDoc extracts headings, paragraphs, tables and endIndex', () => {
  const parsed = extractTextFromGoogleDoc({
    title: 'Al-Khwarizmi Monthly Report',
    body: {
      content: [
        {
          endIndex: 25,
          paragraph: {
            paragraphStyle: { namedStyleType: 'HEADING_1' },
            elements: [{ textRun: { content: 'Daily Sales Summary\n' } }],
          },
        },
        {
          endIndex: 55,
          paragraph: {
            paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
            elements: [{ textRun: { content: 'Net sales: EGP 1,250.00\n' } }],
          },
        },
        {
          endIndex: 90,
          table: {
            tableRows: [
              {
                tableCells: [
                  { content: [{ paragraph: { elements: [{ textRun: { content: 'Pen' } }] } }] },
                  { content: [{ paragraph: { elements: [{ textRun: { content: '345.00' } }] } }] },
                ],
              },
            ],
          },
        },
      ],
    },
  });

  assert.equal(parsed.title, 'Al-Khwarizmi Monthly Report');
  assert.equal(parsed.endIndex, 90);
  assert.equal(parsed.sections.length, 3);
  assert.equal(parsed.sections[0].type, 'heading');
  assert.equal(parsed.sections[2].type, 'table');
  assert.match(parsed.sections[2].text, /Pen \| 345\.00/);
});

test('buildGoogleDocAppendRequests and isValidGoogleId work safely', () => {
  assert.equal(isValidGoogleId('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms'), true);
  assert.equal(isValidGoogleId('../etc/passwd'), false);

  const req = buildGoogleDocAppendRequests('Appended Note', 55);
  assert.equal(req[0].insertText.location.index, 54);
  assert.match(req[0].insertText.text, /^\n\nAppended Note\n$/);
});
