import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { AccountProfile, AppLanguage, CashShift, SystemMeta, UserProfile } from '../types/pos';
import { computeBrandCssVars, DEFAULT_BRAND_THEME, type BrandThemeConfig } from '../lib/brandTheme';
import {
  getPendingOfflineSales,
  reconcileSyncBatch,
  removeOfflineSale,
  type OfflineSaleRecord,
} from '../lib/offlineQueue';
import {
  clearGoogleAccessToken,
  googleSignIn,
  googleSignOut,
  initGoogleWorkspaceAuth,
  WorkspaceAuthExpiredError,
} from '../lib/googleWorkspace';
import { hasPermission, type Permission } from '../lib/rbac';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

interface AppContextValue {
  lang: AppLanguage;
  setLang: (lang: AppLanguage) => void;
  t: (ar: string, en: string) => string;
  user: UserProfile | null;
  account: AccountProfile | null;
  setAccount: (acc: AccountProfile | null) => void;
  previewTheme: BrandThemeConfig | null;
  setPreviewTheme: (theme: BrandThemeConfig | null) => void;
  setSession: (token: string, user: UserProfile, account?: AccountProfile | null) => void;
  logout: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  meta: SystemMeta | null;
  refreshMeta: () => Promise<void>;
  activeShift: CashShift | null;
  refreshShifts: () => Promise<void>;
  can: (perm: Permission) => boolean;
  isOffline: boolean;
  setSimulatedOffline: (val: boolean) => void;
  simulatedOffline: boolean;
  offlineQueue: OfflineSaleRecord[];
  refreshOfflineQueue: () => Promise<void>;
  syncOfflineSales: () => Promise<{ synced: number; failed: number }>;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;
  // Google Workspace client-side auth state (token strictly in JS memory)
  googleUser: FirebaseUser | null;
  googleAccessToken: string | null;
  googleNeedsAuth: boolean;
  googleSigningIn: boolean;
  connectGoogleWorkspace: () => Promise<string | null>;
  disconnectGoogleWorkspace: () => Promise<void>;
  handleWorkspaceError: (err: unknown) => string;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>('ar');
  // Session token held strictly in JS memory (never localStorage/sessionStorage)
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [account, setAccount] = useState<AccountProfile | null>(null);
  const [previewTheme, setPreviewTheme] = useState<BrandThemeConfig | null>(null);
  const [meta, setMeta] = useState<SystemMeta | null>(null);
  const [activeShift, setActiveShift] = useState<CashShift | null>(null);
  const [browserOnline, setBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<OfflineSaleRecord[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Google Workspace in-memory OAuth state
  const [googleUser, setGoogleUser] = useState<FirebaseUser | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [googleNeedsAuth, setGoogleNeedsAuth] = useState(true);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);

  const isOffline = !browserOnline || simulatedOffline;

  const setLang = useCallback((nextLang: AppLanguage) => {
    setLangState(nextLang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = nextLang;
      document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
      document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    }
  }, [lang]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const activeTheme = previewTheme || account?.theme || meta?.account?.theme || DEFAULT_BRAND_THEME;
    const vars = computeBrandCssVars(activeTheme);
    const rootStyle = document.documentElement.style;
    for (const [k, v] of Object.entries(vars)) {
      rootStyle.setProperty(k, v);
    }
  }, [previewTheme, account, meta]);

  useEffect(() => {
    const onOnline = () => setBrowserOnline(true);
    const onOffline = () => setBrowserOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth(
      (fbUser, accessToken) => {
        setGoogleUser(fbUser);
        setGoogleAccessToken(accessToken);
        setGoogleNeedsAuth(false);
      },
      () => {
        setGoogleUser(null);
        setGoogleAccessToken(null);
        setGoogleNeedsAuth(true);
      },
    );
    return () => unsubscribe();
  }, []);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const t = useCallback((ar: string, en: string) => (lang === 'ar' ? ar : en), [lang]);

  const connectGoogleWorkspace = useCallback(async () => {
    setGoogleSigningIn(true);
    try {
      const res = await googleSignIn();
      setGoogleUser(res.user);
      setGoogleAccessToken(res.accessToken);
      setGoogleNeedsAuth(false);
      notify(
        'success',
        lang === 'ar'
          ? `تم ربط حساب Google: ${res.user.email || res.user.displayName || ''}`
          : `Connected Google Workspace: ${res.user.email || res.user.displayName || ''}`,
      );
      return res.accessToken;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google sign-in failed';
      notify('error', msg);
      return null;
    } finally {
      setGoogleSigningIn(false);
    }
  }, [lang, notify]);

  const disconnectGoogleWorkspace = useCallback(async () => {
    try {
      await googleSignOut();
    } catch {
      clearGoogleAccessToken();
    } finally {
      setGoogleUser(null);
      setGoogleAccessToken(null);
      setGoogleNeedsAuth(true);
      notify('info', lang === 'ar' ? 'تم فصل حساب Google Workspace' : 'Disconnected Google Workspace');
    }
  }, [lang, notify]);

  const handleWorkspaceError = useCallback((err: unknown): string => {
    if (err instanceof WorkspaceAuthExpiredError) {
      setGoogleAccessToken(null);
      setGoogleNeedsAuth(true);
    }
    return err instanceof Error ? err.message : 'Google Workspace error';
  }, []);

  const apiFetch = useCallback(async <T = unknown,>(url: string, options: RequestInit = {}): Promise<T> => {
    const headers = new Headers(options.headers || {});
    if (tokenRef.current) {
      headers.set('Authorization', `Bearer ${tokenRef.current}`);
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(url, { ...options, headers });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const msg = String(parsed.error || res.statusText || 'Request failed');
      throw new Error(msg);
    }
    return parsed as T;
  }, []);

  const refreshMeta = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const data = await apiFetch<SystemMeta>('/api/meta');
      setMeta(data);
      if (data.account) {
        setAccount(data.account);
      }
    } catch {
      // Meta refresh may fail while offline
    }
  }, [apiFetch]);

  const refreshShifts = useCallback(async () => {
    if (!tokenRef.current || !user || user.role === 'customer') {
      setActiveShift(null);
      return;
    }
    try {
      const data = await apiFetch<{ shifts: CashShift[] }>('/api/shifts');
      const openForUser = data.shifts.find((s) => s.status === 'open' && s.user_id === user.id) ?? null;
      setActiveShift(openForUser);
    } catch {
      // Keep current shift state when offline
    }
  }, [apiFetch, user]);

  const refreshOfflineQueue = useCallback(async () => {
    const q = await getPendingOfflineSales();
    setOfflineQueue(q);
  }, []);

  useEffect(() => {
    void refreshOfflineQueue();
  }, [refreshOfflineQueue]);

  const syncOfflineSales = useCallback(async () => {
    const queue = await getPendingOfflineSales();
    if (queue.length === 0 || isOffline || !tokenRef.current) {
      return { synced: 0, failed: 0 };
    }
    try {
      const response = await apiFetch<{
        results: Array<{ clientTxId: string; ok: boolean; error?: string }>;
      }>('/api/sales/sync-batch', {
        method: 'POST',
        body: JSON.stringify({
          records: queue.map((q) => ({ ...q.payload, clientTxId: q.clientTxId })),
        }),
      });
      const summary = reconcileSyncBatch(queue, response.results);
      for (const resItem of response.results) {
        if (resItem.ok) {
          await removeOfflineSale(resItem.clientTxId);
        }
      }
      await refreshOfflineQueue();
      if (summary.syncedCount > 0) {
        notify(
          'success',
          lang === 'ar'
            ? `تمت مزامنة ${summary.syncedCount} فاتورة دون تكرار`
            : `Synced ${summary.syncedCount} offline sales safely`,
        );
      }
      if (summary.failedCount > 0) {
        notify(
          'warning',
          lang === 'ar'
            ? `تعذرت مزامنة ${summary.failedCount} عمليات`
            : `${summary.failedCount} offline sales failed validation`,
        );
      }
      return { synced: summary.syncedCount, failed: summary.failedCount };
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Sync failed');
      return { synced: 0, failed: queue.length };
    }
  }, [apiFetch, isOffline, lang, notify, refreshOfflineQueue]);

  useEffect(() => {
    if (!isOffline && tokenRef.current && offlineQueue.length > 0) {
      void syncOfflineSales();
    }
  }, [isOffline, offlineQueue.length, syncOfflineSales]);

  const setSession = useCallback((token: string, nextUser: UserProfile, nextAccount?: AccountProfile | null) => {
    tokenRef.current = token;
    setUser(nextUser);
    setPreviewTheme(null);
    if (nextAccount) {
      setAccount(nextAccount);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void refreshMeta();
      void refreshShifts();
    }
  }, [user, refreshMeta, refreshShifts]);

  const logout = useCallback(async () => {
    try {
      if (tokenRef.current) {
        await apiFetch('/api/auth/logout', { method: 'POST' });
      }
    } catch {
      // ignore network error on logout
    } finally {
      tokenRef.current = null;
      setUser(null);
      setAccount(null);
      setPreviewTheme(null);
      setActiveShift(null);
      setMeta(null);
      clearGoogleAccessToken();
      setGoogleAccessToken(null);
      setGoogleNeedsAuth(true);
    }
  }, [apiFetch]);

  const can = useCallback((perm: Permission) => hasPermission(user, perm), [user]);

  return (
    <AppContext.Provider
      value={{
        lang,
        setLang,
        t,
        user,
        account,
        setAccount,
        previewTheme,
        setPreviewTheme,
        setSession,
        logout,
        apiFetch,
        meta,
        refreshMeta,
        activeShift,
        refreshShifts,
        can,
        isOffline,
        setSimulatedOffline,
        simulatedOffline,
        offlineQueue,
        refreshOfflineQueue,
        syncOfflineSales,
        toasts,
        notify,
        dismissToast,
        googleUser,
        googleAccessToken,
        googleNeedsAuth,
        googleSigningIn,
        connectGoogleWorkspace,
        disconnectGoogleWorkspace,
        handleWorkspaceError,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
