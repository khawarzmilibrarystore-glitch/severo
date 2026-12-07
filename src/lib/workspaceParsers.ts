export const SCOPES: readonly string[] = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/documents.readonly',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
];

export function isValidGoogleId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,128}$/.test(id.trim());
}

export function sanitizeMimeHeaderValue(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

export function encodeUtf8ToBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function decodeBase64UrlToUtf8(data: string): string {
  if (!data) return '';
  const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function encodeRfc2047Subject(subject: string): string {
  const clean = sanitizeMimeHeaderValue(subject);
  // Encode non-ASCII subjects cleanly via UTF-8 Base64 RFC 2047
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function buildMimeEmailBase64Url(params: { to: string; subject: string; body: string }): string {
  const to = sanitizeMimeHeaderValue(params.to);
  const subject = encodeRfc2047Subject(params.subject);
  const body = params.body.replace(/\r\n/g, '\n');

  const raw = [
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    body,
  ].join('\r\n');

  return encodeUtf8ToBase64Url(raw);
}

export interface GmailHeaderLike {
  name?: string;
  value?: string;
}

export interface GmailPartLike {
  mimeType?: string;
  body?: { data?: string };
  headers?: GmailHeaderLike[];
  parts?: GmailPartLike[];
}

export function getGmailHeader(headers: GmailHeaderLike[] | undefined, name: string): string {
  if (!headers) return '';
  const target = name.toLowerCase();
  return headers.find((h) => (h.name || '').toLowerCase() === target)?.value || '';
}

function htmlToSafePlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(br|p|div|li|tr|h[1-6])[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractPlainTextFromGmailPayload(payload?: GmailPartLike): string {
  if (!payload) return '';

  const plainParts: string[] = [];
  const htmlParts: string[] = [];

  const walk = (part: GmailPartLike) => {
    const mime = (part.mimeType || '').toLowerCase();
    if (part.body?.data) {
      const decoded = decodeBase64UrlToUtf8(part.body.data);
      if (mime === 'text/plain' || mime === '') {
        plainParts.push(decoded);
      } else if (mime === 'text/html') {
        htmlParts.push(decoded);
      }
    }
    if (Array.isArray(part.parts)) {
      part.parts.forEach(walk);
    }
  };

  walk(payload);

  if (plainParts.length > 0) {
    return plainParts.join('\n\n').trim();
  }
  if (htmlParts.length > 0) {
    return htmlToSafePlainText(htmlParts.join('\n\n'));
  }
  return '';
}

export interface GoogleDocSection {
  type: 'heading' | 'paragraph' | 'table';
  text: string;
}

export interface GoogleDocLike {
  documentId?: string;
  title?: string;
  body?: {
    content?: Array<{
      endIndex?: number;
      paragraph?: {
        paragraphStyle?: { namedStyleType?: string };
        elements?: Array<{ textRun?: { content?: string } }>;
      };
      table?: {
        tableRows?: Array<{
          tableCells?: Array<{
            content?: Array<{
              paragraph?: {
                elements?: Array<{ textRun?: { content?: string } }>;
              };
            }>;
          }>;
        }>;
      };
    }>;
  };
}

export function extractTextFromGoogleDoc(doc: GoogleDocLike): {
  title: string;
  endIndex: number;
  sections: GoogleDocSection[];
} {
  const title = doc.title || 'Untitled Document';
  const content = doc.body?.content || [];
  let maxEndIndex = 1;
  const sections: GoogleDocSection[] = [];

  for (const el of content) {
    if (typeof el.endIndex === 'number' && el.endIndex > maxEndIndex) {
      maxEndIndex = el.endIndex;
    }

    if (el.paragraph?.elements) {
      const raw = el.paragraph.elements.map((e) => e.textRun?.content || '').join('').trim();
      if (raw) {
        const styleType = el.paragraph.paragraphStyle?.namedStyleType || '';
        const isHeading = styleType.startsWith('HEADING_') || styleType === 'TITLE' || styleType === 'SUBTITLE';
        sections.push({
          type: isHeading ? 'heading' : 'paragraph',
          text: raw,
        });
      }
    } else if (el.table?.tableRows) {
      const rowTexts = el.table.tableRows
        .map((row) =>
          (row.tableCells || [])
            .map((cell) =>
              (cell.content || [])
                .map((c) => (c.paragraph?.elements || []).map((e) => e.textRun?.content || '').join('').trim())
                .filter(Boolean)
                .join(' '),
            )
            .join(' | '),
        )
        .filter((line) => line.replace(/\|/g, '').trim().length > 0);
      if (rowTexts.length > 0) {
        sections.push({
          type: 'table',
          text: rowTexts.join('\n'),
        });
      }
    }
  }

  return { title, endIndex: maxEndIndex, sections };
}

export function buildGoogleDocAppendRequests(text: string, endIndex: number) {
  const cleanText = text.trim();
  const safeIndex = Math.max(1, endIndex - 1);
  const insertText = safeIndex > 1 ? `\n\n${cleanText}\n` : `${cleanText}\n`;
  return [
    {
      insertText: {
        location: { index: safeIndex },
        text: insertText,
      },
    },
  ];
}
