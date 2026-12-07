import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  buildGoogleDocAppendRequests,
  buildMimeEmailBase64Url,
  extractPlainTextFromGmailPayload,
  extractTextFromGoogleDoc,
  getGmailHeader,
  isValidGoogleId,
  SCOPES,
  type GmailPartLike,
  type GoogleDocLike,
  type GoogleDocSection,
} from './workspaceParsers';

const firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}

let isSigningIn = false;
// Access token stored strictly in JS memory (never localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function initGoogleWorkspaceAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) {
  return onAuthStateChanged(auth, (user) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to retrieve Google Workspace access token');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'Google Workspace authorization expired. Please sign in again.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

async function googleApiFetch<T>(url: string, accessToken: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${accessToken}`);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 || res.status === 403) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401) {
      cachedAccessToken = null;
      throw new WorkspaceAuthExpiredError();
    }
    throw new Error(`Google Workspace permission error (${res.status}): ${errText || res.statusText}`);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let parsedMsg = text;
    try {
      const json = JSON.parse(text) as { error?: { message?: string } };
      if (json.error?.message) parsedMsg = json.error.message;
    } catch {
      // keep text
    }
    throw new Error(parsedMsg || `Google API request failed (${res.status})`);
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  labelIds: string[];
  bodyText: string;
}

export async function listGmailMessages(
  accessToken: string,
  query = '',
  maxResults = 15,
): Promise<GmailMessageSummary[]> {
  const qs = new URLSearchParams({ maxResults: String(maxResults) });
  if (query.trim()) qs.set('q', query.trim());

  const list = await googleApiFetch<{ messages?: Array<{ id: string; threadId: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${qs.toString()}`,
    accessToken,
  );

  const ids = (list.messages || []).slice(0, maxResults);
  const details = await Promise.all(ids.map((m) => getGmailMessageDetail(accessToken, m.id)));
  return details;
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string,
): Promise<GmailMessageSummary> {
  if (!isValidGoogleId(messageId)) {
    throw new Error('Invalid Gmail message identifier');
  }
  const msg = await googleApiFetch<{
    id: string;
    threadId: string;
    snippet?: string;
    labelIds?: string[];
    payload?: GmailPartLike;
  }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
    accessToken,
  );

  const headers = msg.payload?.headers;
  return {
    id: msg.id,
    threadId: msg.threadId,
    subject: getGmailHeader(headers, 'Subject') || '(No Subject)',
    from: getGmailHeader(headers, 'From') || 'Unknown',
    to: getGmailHeader(headers, 'To') || '',
    date: getGmailHeader(headers, 'Date') || '',
    snippet: msg.snippet || '',
    labelIds: msg.labelIds || [],
    bodyText: extractPlainTextFromGmailPayload(msg.payload) || msg.snippet || '',
  };
}

export async function sendGmailMessage(
  accessToken: string,
  params: { to: string; subject: string; body: string },
): Promise<{ id: string; threadId: string }> {
  const raw = buildMimeEmailBase64Url(params);
  return googleApiFetch<{ id: string; threadId: string }>(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ raw }),
    },
  );
}

export async function trashGmailMessage(accessToken: string, messageId: string): Promise<void> {
  if (!isValidGoogleId(messageId)) {
    throw new Error('Invalid Gmail message identifier');
  }
  await googleApiFetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}/trash`,
    accessToken,
    { method: 'POST' },
  );
}

export interface DriveDocSummary {
  id: string;
  name: string;
  modifiedTime: string;
  webViewLink?: string;
}

export interface ParsedGoogleDoc {
  documentId: string;
  title: string;
  endIndex: number;
  sections: GoogleDocSection[];
}

export async function listGoogleDocs(accessToken: string, search = ''): Promise<DriveDocSummary[]> {
  const escaped = search.trim().replace(/'/g, "\\'");
  const qParts = ["mimeType='application/vnd.google-apps.document'", 'trashed=false'];
  if (escaped) {
    qParts.push(`name contains '${escaped}'`);
  }
  const qs = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '20',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime,webViewLink)',
  });

  const res = await googleApiFetch<{ files?: DriveDocSummary[] }>(
    `https://www.googleapis.com/drive/v3/files?${qs.toString()}`,
    accessToken,
  );
  return res.files || [];
}

export async function getGoogleDoc(accessToken: string, documentId: string): Promise<ParsedGoogleDoc> {
  if (!isValidGoogleId(documentId)) {
    throw new Error('Invalid Google Docs document ID');
  }
  const doc = await googleApiFetch<GoogleDocLike>(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}`,
    accessToken,
  );
  const parsed = extractTextFromGoogleDoc(doc);
  return {
    documentId: doc.documentId || documentId,
    ...parsed,
  };
}

export async function createGoogleDoc(
  accessToken: string,
  title: string,
  initialBodyText?: string,
): Promise<ParsedGoogleDoc> {
  const created = await googleApiFetch<{ documentId: string; title: string }>(
    'https://docs.googleapis.com/v1/documents',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ title: title.trim() || 'Severo Document' }),
    },
  );

  if (initialBodyText && initialBodyText.trim()) {
    await appendTextToGoogleDoc(accessToken, created.documentId, initialBodyText, 1);
  }

  return getGoogleDoc(accessToken, created.documentId);
}

export async function appendTextToGoogleDoc(
  accessToken: string,
  documentId: string,
  text: string,
  endIndex: number,
): Promise<void> {
  if (!isValidGoogleId(documentId)) {
    throw new Error('Invalid Google Docs document ID');
  }
  const requests = buildGoogleDocAppendRequests(text, endIndex);
  await googleApiFetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(documentId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ requests }),
    },
  );
}
