import React, { useCallback, useEffect, useState } from 'react';
import {
  ExternalLink,
  FilePlus2,
  FileText,
  LogOut,
  Mail,
  PenSquare,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  appendTextToGoogleDoc,
  createGoogleDoc,
  getGoogleDoc,
  listGmailMessages,
  listGoogleDocs,
  sendGmailMessage,
  trashGmailMessage,
  type DriveDocSummary,
  type GmailMessageSummary,
  type ParsedGoogleDoc,
} from '../lib/googleWorkspace';
import { formatEgp } from '../lib/posCalculations';
import { isValidGoogleId } from '../lib/workspaceParsers';
import type { Customer, Supplier } from '../types/pos';
import { GoogleSignInButton } from './GoogleSignInButton';

type ConfirmAction =
  | { kind: 'send_email'; to: string; subject: string; body: string }
  | { kind: 'trash_email'; message: GmailMessageSummary }
  | { kind: 'append_doc'; documentId: string; title: string; endIndex: number; text: string };

export function WorkspaceHubView() {
  const {
    lang,
    t,
    account,
    meta,
    apiFetch,
    can,
    notify,
    googleUser,
    googleAccessToken,
    googleNeedsAuth,
    googleSigningIn,
    connectGoogleWorkspace,
    disconnectGoogleWorkspace,
    handleWorkspaceError,
  } = useApp();

  const bizName =
    lang === 'ar'
      ? account?.nameAr || meta?.settings.business.nameAr || 'Severo'
      : account?.nameEn || meta?.settings.business.nameEn || 'Severo';

  const [subTab, setSubTab] = useState<'gmail' | 'docs'>('gmail');

  // POS contacts for quick email autofill
  const [contacts, setContacts] = useState<Array<{ label: string; email: string }>>([]);

  // Gmail state
  const [gmailQuery, setGmailQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingGmail, setLoadingGmail] = useState(false);
  const [selectedMsg, setSelectedMsg] = useState<GmailMessageSummary | null>(null);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  // Google Docs state
  const [docsQuery, setDocsQuery] = useState('');
  const [docsList, setDocsList] = useState<DriveDocSummary[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<ParsedGoogleDoc | null>(null);
  const [openDocIdInput, setOpenDocIdInput] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocBody, setNewDocBody] = useState('');
  const [appendText, setAppendText] = useState('');
  const [creatingDoc, setCreatingDoc] = useState(false);

  // Mandatory confirmation dialog state for mutating/destructive operations
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  useEffect(() => {
    async function loadContacts() {
      const list: Array<{ label: string; email: string }> = [];
      try {
        if (can('customers.view')) {
          const cRes = await apiFetch<{ customers: Customer[] }>('/api/customers');
          for (const c of cRes.customers) {
            if (c.email && c.email.includes('@')) {
              list.push({ label: `${c.full_name} (${t('عميل', 'Customer')})`, email: c.email });
            }
          }
        }
        if (can('inventory.view')) {
          const sRes = await apiFetch<{ suppliers: Supplier[] }>('/api/suppliers');
          for (const s of sRes.suppliers) {
            if (s.email && s.email.includes('@')) {
              list.push({ label: `${s.name} (${t('مورد', 'Supplier')})`, email: s.email });
            }
          }
        }
      } catch {
        // ignore contact prefill errors
      }
      setContacts(list);
    }
    void loadContacts();
  }, [apiFetch, can, t]);

  const loadInbox = useCallback(async () => {
    if (!googleAccessToken || googleNeedsAuth) return;
    setLoadingGmail(true);
    try {
      const list = await listGmailMessages(googleAccessToken, gmailQuery, 15);
      setMessages(list);
      if (list.length > 0 && !selectedMsg) {
        setSelectedMsg(list[0]);
      }
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setLoadingGmail(false);
    }
  }, [gmailQuery, googleAccessToken, googleNeedsAuth, handleWorkspaceError, notify, selectedMsg]);

  const loadDocs = useCallback(async () => {
    if (!googleAccessToken || googleNeedsAuth) return;
    setLoadingDocs(true);
    try {
      const files = await listGoogleDocs(googleAccessToken, docsQuery);
      setDocsList(files);
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setLoadingDocs(false);
    }
  }, [docsQuery, googleAccessToken, googleNeedsAuth, handleWorkspaceError, notify]);

  useEffect(() => {
    if (googleAccessToken && !googleNeedsAuth) {
      if (subTab === 'gmail') {
        void loadInbox();
      } else {
        void loadDocs();
      }
    }
  }, [googleAccessToken, googleNeedsAuth, subTab, loadInbox, loadDocs]);

  async function buildLivePosSummaryText(): Promise<string> {
    try {
      const dash = await apiFetch<{
        kpis: {
          transactionCount: number;
          grossSales: number;
          netSales: number;
          discounts: number;
          refunds: number;
          lowStockCount: number;
          outOfStockCount: number;
        };
      }>('/api/dashboard?range=today');

      const lines = [
        `${bizName} — ${t('التقرير اليومي (Severo)', 'Daily Store Summary (Severo)')}`,
        `${t('التاريخ:', 'Date:')} ${new Date().toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-EG')}`,
        '----------------------------------------',
        `${t('عدد الفواتير:', 'Transactions:')} ${dash.kpis.transactionCount}`,
        `${t('إجمالي المبيعات:', 'Gross Sales:')} ${formatEgp(dash.kpis.grossSales, lang)}`,
        `${t('صافي المبيعات:', 'Net Sales:')} ${formatEgp(dash.kpis.netSales, lang)}`,
        `${t('الخصومات:', 'Discounts:')} ${formatEgp(dash.kpis.discounts, lang)}`,
        `${t('المرتجعات:', 'Refunds:')} ${formatEgp(dash.kpis.refunds, lang)}`,
        `${t('أصناف منخفضة المخزون:', 'Low Stock Alerts:')} ${dash.kpis.lowStockCount}`,
        `${t('أصناف نافدة:', 'Out of Stock Items:')} ${dash.kpis.outOfStockCount}`,
      ];
      return lines.join('\n');
    } catch {
      return `${bizName} — ${t('ملخص عمليات نظام الكاشير Severo', 'Severo POS Summary')}`;
    }
  }

  async function handleOpenDocById(docId: string) {
    if (!googleAccessToken) return;
    const trimmed = docId.trim();
    if (!isValidGoogleId(trimmed)) {
      notify('error', t('معرّف مستند Google Docs غير صالح', 'Invalid Google Docs document ID'));
      return;
    }
    try {
      const parsed = await getGoogleDoc(googleAccessToken, trimmed);
      setSelectedDoc(parsed);
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    }
  }

  async function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newDocTitle.trim()) return;
    setCreatingDoc(true);
    try {
      const doc = await createGoogleDoc(googleAccessToken, newDocTitle, newDocBody);
      setSelectedDoc(doc);
      setNewDocTitle('');
      setNewDocBody('');
      notify('success', t(`تم إنشاء المستند "${doc.title}" في Google Docs`, `Created Google Doc "${doc.title}"`));
      await loadDocs();
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setCreatingDoc(false);
    }
  }

  async function executeConfirmedWorkspaceAction() {
    if (!confirmAction || !googleAccessToken) return;
    setExecutingConfirm(true);
    try {
      if (confirmAction.kind === 'send_email') {
        await sendGmailMessage(googleAccessToken, {
          to: confirmAction.to,
          subject: confirmAction.subject,
          body: confirmAction.body,
        });
        setComposeSubject('');
        setComposeBody('');
        notify('success', t(`تم إرسال الرسالة إلى ${confirmAction.to}`, `Email sent to ${confirmAction.to}`));
        await loadInbox();
      } else if (confirmAction.kind === 'trash_email') {
        await trashGmailMessage(googleAccessToken, confirmAction.message.id);
        if (selectedMsg?.id === confirmAction.message.id) {
          setSelectedMsg(null);
        }
        notify('info', t('تم نقل الرسالة إلى سلة المهملات في Gmail', 'Email moved to Gmail Trash'));
        await loadInbox();
      } else if (confirmAction.kind === 'append_doc') {
        await appendTextToGoogleDoc(
          googleAccessToken,
          confirmAction.documentId,
          confirmAction.text,
          confirmAction.endIndex,
        );
        setAppendText('');
        notify('success', t(`تم تحديث المستند "${confirmAction.title}"`, `Updated Google Doc "${confirmAction.title}"`));
        const refreshed = await getGoogleDoc(googleAccessToken, confirmAction.documentId);
        setSelectedDoc(refreshed);
      }
      setConfirmAction(null);
    } catch (err) {
      notify('error', handleWorkspaceError(err));
    } finally {
      setExecutingConfirm(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header & Connection Status */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-ink">
            {t('البريد والمستندات (Gmail & Google Docs)', 'Gmail & Google Docs Workspace')}
          </h1>
          <p className="text-sm text-brand-ink/70">
            {t(
              'مراسلة العملاء والموردين عبر Gmail، وإنشاء وقراءة وتحديث تقارير المكتبة في Google Docs',
              'Communicate with customers and suppliers via Gmail, and create, read, and update store documents in Google Docs',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {googleUser && !googleNeedsAuth && googleAccessToken ? (
            <div className="glass-parchment rounded-xl px-3.5 py-2 flex items-center gap-3 text-xs">
              <div>
                <p className="font-semibold text-brand-primary">{googleUser.displayName || 'Google Account'}</p>
                <p dir="ltr" className="font-mono-tabular text-brand-ink/70">
                  {googleUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void disconnectGoogleWorkspace()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-ink/10 hover:bg-[#9B2C2C] hover:text-white font-medium transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('فصل الحساب', 'Disconnect')}</span>
              </button>
            </div>
          ) : (
            <GoogleSignInButton
              onClick={() => void connectGoogleWorkspace()}
              disabled={googleSigningIn}
              label={googleSigningIn ? t('جاري الربط...', 'Connecting...') : 'Sign in with Google'}
            />
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-brand-ink/10 w-fit">
        <button
          type="button"
          onClick={() => setSubTab('gmail')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
            subTab === 'gmail' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
          }`}
        >
          <Mail className="w-4 h-4" />
          <span>{t('صندوق Gmail والمراسلات', 'Gmail Inbox & Compose')}</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('docs')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
            subTab === 'docs' ? 'bg-brand-primary text-brand-on-primary' : 'text-brand-ink'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>{t('مستندات Google Docs', 'Google Docs & Reports')}</span>
        </button>
      </div>

      {/* Auth Gate Card when not connected */}
      {(!googleAccessToken || googleNeedsAuth) ? (
        <div className="glass-parchment rounded-2xl p-8 text-center max-w-xl mx-auto space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-brand-ink">
            {t('ربط حساب Google Workspace', 'Connect Your Google Workspace Account')}
          </h2>
          <p className="text-sm text-brand-ink/75 leading-relaxed">
            {t(
              'سجّل الدخول بحساب Google لمنح التطبيق إذن قراءة وإرسال رسائل Gmail وإدارة مستندات Google Docs، مع تأكيد صريح قبل أي إرسال أو تعديل.',
              'Sign in with Google to read and send Gmail messages and view, create, or update Google Docs with explicit confirmation before any write action.',
            )}
          </p>
          <div className="pt-2 flex justify-center">
            <GoogleSignInButton
              onClick={() => void connectGoogleWorkspace()}
              disabled={googleSigningIn}
              label={googleSigningIn ? t('جاري تسجيل الدخول...', 'Signing in...') : 'Sign in with Google'}
            />
          </div>
        </div>
      ) : subTab === 'gmail' ? (
        /* GMAIL WORKSPACE VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Inbox List (5 cols) */}
          <div className="lg:col-span-5 glass-parchment rounded-2xl p-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadInbox();
              }}
              className="flex items-center gap-2"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3" />
                <input
                  type="search"
                  value={gmailQuery}
                  onChange={(e) => setGmailQuery(e.target.value)}
                  placeholder={t('بحث في رسائل Gmail...', 'Search Gmail messages...')}
                  className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadInbox()}
                aria-label={t('تحديث البريد', 'Refresh Gmail')}
                className="p-2 rounded-xl bg-brand-primary text-brand-on-primary"
              >
                <RefreshCw className={`w-4 h-4 ${loadingGmail ? 'animate-spin' : ''}`} />
              </button>
            </form>

            {loadingGmail ? (
              <p className="py-8 text-center text-xs text-brand-ink/70">{t('جاري تحميل البريد...', 'Loading Gmail messages...')}</p>
            ) : messages.length === 0 ? (
              <p className="py-8 text-center text-xs text-brand-ink/65">{t('لا توجد رسائل مطابقة', 'No messages found')}</p>
            ) : (
              <div className="divide-y divide-[#302724]/10 max-h-[520px] overflow-y-auto">
                {messages.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMsg(m)}
                    className={`w-full text-start p-3 rounded-xl transition-colors space-y-1 ${
                      selectedMsg?.id === m.id ? 'bg-brand-primary text-brand-on-primary' : 'hover:bg-white/60'
                    }`}
                  >
                    <p className="text-xs font-bold truncate">{m.subject}</p>
                    <p className={`text-[11px] truncate ${selectedMsg?.id === m.id ? 'text-brand-on-primary/80' : 'text-brand-ink/75'}`}>
                      {m.from}
                    </p>
                    <p className={`text-[11px] line-clamp-2 ${selectedMsg?.id === m.id ? 'text-brand-on-primary/70' : 'text-brand-ink/60'}`}>
                      {m.snippet}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Reading Pane & Compose (7 cols) */}
          <div className="lg:col-span-7 space-y-5">
            {selectedMsg && (
              <div className="glass-parchment rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-ink/15 pb-3">
                  <div className="space-y-1 min-w-0">
                    <h2 className="text-base font-bold text-brand-ink">{selectedMsg.subject}</h2>
                    <p className="text-xs text-brand-ink/75 break-all">
                      <strong>{t('من:', 'From:')}</strong> {selectedMsg.from}
                    </p>
                    {selectedMsg.date && (
                      <p dir="ltr" className="text-[11px] font-mono-tabular text-brand-ink/60 text-start">
                        {selectedMsg.date}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const emailMatch = selectedMsg.from.match(/<([^>]+)>/);
                        setComposeTo(emailMatch ? emailMatch[1] : selectedMsg.from);
                        setComposeSubject(selectedMsg.subject.startsWith('Re:') ? selectedMsg.subject : `Re: ${selectedMsg.subject}`);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-white border border-brand-ink/20 text-xs font-semibold text-brand-primary"
                    >
                      {t('رد', 'Reply')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ kind: 'trash_email', message: selectedMsg })}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#9B2C2C]/10 text-[#9B2C2C] text-xs font-semibold hover:bg-[#9B2C2C] hover:text-white transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('نقل للمهملات', 'Move to Trash')}</span>
                    </button>
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-white/80 border border-brand-ink/10 text-xs text-brand-ink whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                  {selectedMsg.bodyText || selectedMsg.snippet}
                </div>
              </div>
            )}

            {/* Compose Email Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!composeTo.trim() || !composeSubject.trim()) return;
                setConfirmAction({
                  kind: 'send_email',
                  to: composeTo.trim(),
                  subject: composeSubject.trim(),
                  body: composeBody,
                });
              }}
              className="glass-parchment rounded-2xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-brand-primary flex items-center gap-2">
                  <PenSquare className="w-4 h-4" />
                  <span>{t('إنشاء وإرسال بريد إلكتروني', 'Compose & Send Email')}</span>
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    const summary = await buildLivePosSummaryText();
                    setComposeSubject(`${t('ملخص مبيعات', 'Daily POS Summary')} ${bizName}`);
                    setComposeBody(summary);
                  }}
                  className="text-xs font-semibold text-brand-accent hover:underline"
                >
                  + {t('إدراج ملخص المبيعات اليومي', 'Insert Today POS Summary')}
                </button>
              </div>

              {contacts.length > 0 && (
                <div>
                  <label className="block text-[11px] font-medium mb-1 text-brand-ink/70">
                    {t('اختيار سريع من عملاء وموردي المكتبة:', 'Quick Pick from POS Customers / Suppliers:')}
                  </label>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value) setComposeTo(e.target.value);
                    }}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/15 text-xs"
                  >
                    <option value="">{t('— اختر جهة اتصال —', '— Select Contact —')}</option>
                    {contacts.map((c, idx) => (
                      <option key={`${c.email}-${idx}`} value={c.email}>
                        {c.label} — {c.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label htmlFor="gmail-to" className="block font-medium mb-1">
                    {t('إلى (البريد الإلكتروني) *', 'To Email *')}
                  </label>
                  <input
                    id="gmail-to"
                    type="email"
                    required
                    dir="ltr"
                    value={composeTo}
                    onChange={(e) => setComposeTo(e.target.value)}
                    placeholder="recipient@example.com"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                  />
                </div>
                <div>
                  <label htmlFor="gmail-subject" className="block font-medium mb-1">
                    {t('الموضوع *', 'Subject *')}
                  </label>
                  <input
                    id="gmail-subject"
                    type="text"
                    required
                    value={composeSubject}
                    onChange={(e) => setComposeSubject(e.target.value)}
                    placeholder={t('مثال: أمر توريد / فاتورة عميل', 'e.g. Purchase Inquiry / Customer Invoice')}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="gmail-body" className="block text-xs font-medium mb-1">
                  {t('نص الرسالة *', 'Message Body *')}
                </label>
                <textarea
                  id="gmail-body"
                  rows={5}
                  required
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                />
              </div>

              <button
                type="submit"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold hover:bg-brand-primary-deep"
              >
                <Send className="w-4 h-4" />
                <span>{t('مراجعة وإرسال البريد', 'Review & Send Email')}</span>
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* GOOGLE DOCS WORKSPACE VIEW */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Docs Browser + Create Doc (5 cols) */}
          <div className="lg:col-span-5 space-y-5">
            <div className="glass-parchment rounded-2xl p-4 space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void loadDocs();
                }}
                className="flex items-center gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-brand-ink/50 absolute top-1/2 -translate-y-1/2 start-3" />
                  <input
                    type="search"
                    value={docsQuery}
                    onChange={(e) => setDocsQuery(e.target.value)}
                    placeholder={t('بحث في مستندات Google Docs...', 'Search Google Docs by title...')}
                    className="w-full ps-9 pe-3 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadDocs()}
                  aria-label={t('تحديث المستندات', 'Refresh Docs')}
                  className="p-2 rounded-xl bg-brand-primary text-brand-on-primary"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingDocs ? 'animate-spin' : ''}`} />
                </button>
              </form>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleOpenDocById(openDocIdInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  dir="ltr"
                  value={openDocIdInput}
                  onChange={(e) => setOpenDocIdInput(e.target.value)}
                  placeholder={t('أو افتح بمعرّف المستند (Document ID)...', 'Or open by Google Doc ID...')}
                  className="flex-1 px-3 py-1.5 rounded-lg bg-white/80 border border-brand-ink/15 font-mono-tabular text-xs"
                />
                <button type="submit" className="px-3 py-1.5 rounded-lg bg-brand-secondary text-white text-xs font-semibold">
                  {t('فتح', 'Open')}
                </button>
              </form>

              {loadingDocs ? (
                <p className="py-6 text-center text-xs text-brand-ink/70">{t('جاري تحميل المستندات...', 'Loading Google Docs...')}</p>
              ) : docsList.length === 0 ? (
                <p className="py-6 text-center text-xs text-brand-ink/65">{t('لم يتم العثور على مستندات', 'No Google Docs found')}</p>
              ) : (
                <div className="divide-y divide-[#302724]/10 max-h-72 overflow-y-auto">
                  {docsList.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => void handleOpenDocById(d.id)}
                      className={`w-full text-start p-3 rounded-xl transition-colors flex items-center justify-between gap-2 ${
                        selectedDoc?.documentId === d.id ? 'bg-brand-primary text-brand-on-primary' : 'hover:bg-white/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{d.name}</p>
                        <p
                          className={`text-[11px] font-mono-tabular ${
                            selectedDoc?.documentId === d.id ? 'text-brand-on-primary/75' : 'text-brand-ink/60'
                          }`}
                        >
                          {new Date(d.modifiedTime).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-EG')}
                        </p>
                      </div>
                      <FileText className="w-4 h-4 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Create New Google Doc */}
            <form onSubmit={handleCreateDoc} className="glass-parchment rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-brand-primary flex items-center gap-2 text-sm">
                  <FilePlus2 className="w-4 h-4" />
                  <span>{t('إنشاء مستند Google Doc جديد', 'Create New Google Doc')}</span>
                </h2>
                <button
                  type="button"
                  onClick={async () => {
                    const summary = await buildLivePosSummaryText();
                    setNewDocTitle(
                      `${bizName} ${t('تقرير', 'POS Report')} — ${new Date().toISOString().slice(0, 10)}`,
                    );
                    setNewDocBody(summary);
                  }}
                  className="text-xs font-semibold text-brand-accent hover:underline"
                >
                  + {t('تعبئة بتقرير المبيعات', 'Prefill POS Report')}
                </button>
              </div>
              <input
                type="text"
                required
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder={t('عنوان المستند الجديد *', 'New Document Title *')}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
              />
              <textarea
                rows={4}
                value={newDocBody}
                onChange={(e) => setNewDocBody(e.target.value)}
                placeholder={t('محتوى المستند الأولي (اختياري)...', 'Initial document content (optional)...')}
                className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
              />
              <button
                type="submit"
                disabled={creatingDoc}
                className="w-full py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold disabled:opacity-50"
              >
                {creatingDoc ? t('جاري الإنشاء...', 'Creating...') : t('إنشاء المستند في Google Docs', 'Create Google Doc')}
              </button>
            </form>
          </div>

          {/* Document Viewer & Confirmed Append Editor (7 cols) */}
          <div className="lg:col-span-7 space-y-5">
            {!selectedDoc ? (
              <div className="glass-parchment rounded-2xl p-10 text-center space-y-2 text-sm text-brand-ink/70">
                <FileText className="w-8 h-8 text-brand-primary mx-auto opacity-75" />
                <p>{t('اختر مستندًا من القائمة لقراءته أو تحديث محتواه', 'Select a Google Doc from the list to read or append updates')}</p>
              </div>
            ) : (
              <>
                <div className="glass-parchment rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-ink/15 pb-3">
                    <div>
                      <h2 className="text-lg font-bold text-brand-ink">{selectedDoc.title}</h2>
                      <p dir="ltr" className="text-[11px] font-mono-tabular text-brand-ink/60 text-start">
                        ID: {selectedDoc.documentId}
                      </p>
                    </div>
                    {isValidGoogleId(selectedDoc.documentId) && (
                      <a
                        href={`https://docs.google.com/document/d/${encodeURIComponent(selectedDoc.documentId)}/edit`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-brand-ink/20 text-xs font-semibold text-brand-primary"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{t('فتح في Google Docs', 'Open in Docs')}</span>
                      </a>
                    )}
                  </div>

                  <div className="p-4 rounded-xl bg-white/85 border border-brand-ink/10 space-y-3 max-h-80 overflow-y-auto">
                    {selectedDoc.sections.length === 0 ? (
                      <p className="text-xs text-brand-ink/60">{t('المستند فارغ حاليًا', 'This document is currently empty')}</p>
                    ) : (
                      selectedDoc.sections.map((sec, idx) =>
                        sec.type === 'heading' ? (
                          <h3 key={idx} className="text-sm font-bold text-brand-primary pt-1">
                            {sec.text}
                          </h3>
                        ) : sec.type === 'table' ? (
                          <pre
                            key={idx}
                            className="p-2.5 rounded-lg bg-brand-surface-light border border-brand-ink/10 text-[11px] font-mono-tabular whitespace-pre-wrap"
                          >
                            {sec.text}
                          </pre>
                        ) : (
                          <p key={idx} className="text-xs text-brand-ink leading-relaxed whitespace-pre-wrap">
                            {sec.text}
                          </p>
                        ),
                      )
                    )}
                  </div>
                </div>

                {/* Append / Update Document Form (Triggers Confirmation Dialog) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!appendText.trim()) return;
                    setConfirmAction({
                      kind: 'append_doc',
                      documentId: selectedDoc.documentId,
                      title: selectedDoc.title,
                      endIndex: selectedDoc.endIndex,
                      text: appendText.trim(),
                    });
                  }}
                  className="glass-parchment rounded-2xl p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-bold text-sm text-brand-primary">
                      {t('إضافة نص أو تحديث إلى هذا المستند', 'Append / Update Document Content')}
                    </h3>
                    <button
                      type="button"
                      onClick={async () => {
                        const summary = await buildLivePosSummaryText();
                        setAppendText(summary);
                      }}
                      className="text-xs font-semibold text-brand-accent hover:underline"
                    >
                      + {t('إدراج ملخص المبيعات الحالي', 'Insert Current POS Summary')}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    required
                    value={appendText}
                    onChange={(e) => setAppendText(e.target.value)}
                    placeholder={t('اكتب النص المراد إضافته إلى نهاية المستند...', 'Type text or notes to append to this Google Doc...')}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-brand-ink/20 text-xs"
                  />
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-brand-primary text-brand-on-primary text-xs font-semibold hover:bg-brand-primary-deep"
                  >
                    {t('مراجعة وتحديث المستند', 'Review & Update Document')}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Mandatory Confirmation Dialog for Mutating/Destructive Workspace Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 bg-brand-ink/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('تأكيد تنفيذ العملية', 'Confirm Google Workspace Action')}
        >
          <div className="glass-parchment rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-brand-ink/15 pb-3">
              <h3 className="text-base font-bold text-brand-primary">
                {confirmAction.kind === 'send_email'
                  ? t('تأكيد إرسال البريد الإلكتروني', 'Confirm Send Email via Gmail')
                  : confirmAction.kind === 'trash_email'
                    ? t('تأكيد نقل الرسالة للمهملات', 'Confirm Move Email to Trash')
                    : t('تأكيد تحديث مستند Google Docs', 'Confirm Update Google Doc')}
              </h3>
              <button type="button" onClick={() => setConfirmAction(null)} aria-label={t('إغلاق', 'Close')}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmAction.kind === 'send_email' && (
              <div className="space-y-2 text-xs text-brand-ink/85">
                <p>
                  {t(
                    'هل تريد إرسال هذه الرسالة الآن عبر حساب Gmail المرتبط؟',
                    'Are you sure you want to send this email from your connected Gmail account?',
                  )}
                </p>
                <div className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 space-y-1">
                  <p>
                    <strong>{t('إلى:', 'To:')}</strong> <span dir="ltr">{confirmAction.to}</span>
                  </p>
                  <p>
                    <strong>{t('الموضوع:', 'Subject:')}</strong> {confirmAction.subject}
                  </p>
                  <p className="text-brand-ink/70 line-clamp-3 pt-1 whitespace-pre-wrap">{confirmAction.body}</p>
                </div>
              </div>
            )}

            {confirmAction.kind === 'trash_email' && (
              <div className="space-y-2 text-xs text-brand-ink/85">
                <p>
                  {t(
                    'سيتم نقل هذه الرسالة إلى سلة المهملات في Gmail:',
                    'This email will be moved to Trash in your Gmail account:',
                  )}
                </p>
                <div className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 space-y-1">
                  <p className="font-semibold">{confirmAction.message.subject}</p>
                  <p className="text-brand-ink/70">{confirmAction.message.from}</p>
                </div>
              </div>
            )}

            {confirmAction.kind === 'append_doc' && (
              <div className="space-y-2 text-xs text-brand-ink/85">
                <p>
                  {t(
                    `هل تريد تحديث محتوى المستند "${confirmAction.title}" بإضافة النص التالي؟`,
                    `Update the contents of "${confirmAction.title}" by appending the following text?`,
                  )}
                </p>
                <div className="p-3 rounded-xl bg-white/80 border border-brand-ink/10 space-y-1">
                  <p className="font-mono-tabular text-[11px] text-brand-ink/60" dir="ltr">
                    Doc ID: {confirmAction.documentId}
                  </p>
                  <p className="line-clamp-4 whitespace-pre-wrap">{confirmAction.text}</p>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setConfirmAction(null)}
                className="px-4 py-2 rounded-xl bg-white/85 border border-brand-ink/15 text-xs font-medium text-brand-ink"
              >
                {t('إلغاء', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => void executeConfirmedWorkspaceAction()}
                className={`px-5 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-50 ${
                  confirmAction.kind === 'trash_email' ? 'bg-[#9B2C2C]' : 'bg-brand-primary'
                }`}
              >
                {executingConfirm
                  ? t('جاري التنفيذ...', 'Processing...')
                  : confirmAction.kind === 'trash_email'
                    ? t('تأكيد النقل للمهملات', 'Confirm Move to Trash')
                    : t('تأكيد وتنفيذ', 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
