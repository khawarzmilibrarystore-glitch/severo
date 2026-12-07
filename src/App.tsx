import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  Globe,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Package,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { AuthScreen } from './components/AuthScreen';
import { DashboardView } from './components/DashboardView';
import { PosTerminalView } from './components/PosTerminalView';
import { ProductsView } from './components/ProductsView';
import { InventoryView } from './components/InventoryView';
import { SuppliersView } from './components/SuppliersView';
import { CustomerPortalView, CustomersView } from './components/CustomersView';
import { ShiftsReturnsExpensesView } from './components/ShiftsReturnsExpensesView';
import { ReportsView } from './components/ReportsView';
import { SettingsAdminView } from './components/SettingsAdminView';
import { WorkspaceHubView } from './components/WorkspaceHubView';

interface NotificationRow {
  id: string;
  title_ar: string;
  title_en: string;
  message_ar: string;
  message_en: string;
  severity: 'info' | 'warning' | 'critical';
  is_read: number;
  link_tab: string;
}

function PosShell() {
  const { lang, setLang, t, user, account, meta, logout, can, apiFetch, toasts, dismissToast } = useApp();
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [quickCreateBarcode, setQuickCreateBarcode] = useState<string | undefined>(undefined);
  const brandDisplayName =
    lang === 'ar'
      ? account?.nameAr || meta?.settings.business.nameAr || 'Severo'
      : account?.nameEn || meta?.settings.business.nameEn || 'Severo';

  const loadNotifications = useCallback(async () => {
    if (!user || user.role === 'customer') return;
    try {
      const res = await apiFetch<{ notifications: NotificationRow[] }>('/api/notifications');
      setNotifications(res.notifications);
    } catch {
      // ignore offline
    }
  }, [apiFetch, user]);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    setActiveTab('dashboard');
    setShowNotifs(false);
    setMobileMenuOpen(false);
  }, [user?.id]);

  if (!user) {
    return (
      <>
        <AuthScreen />
        <ToastStack toasts={toasts} dismiss={dismissToast} />
      </>
    );
  }

  if (user.role === 'customer') {
    return (
      <div className="min-h-screen ak-ambient-canvas">
        <header className="glass-burgundy text-brand-on-sidebar px-4 md:px-8 py-3.5 flex items-center justify-between gap-6">
          <span className="font-wordmark text-xl md:text-2xl text-brand-on-sidebar whitespace-nowrap shrink-0">
            {brandDisplayName}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-medium hover:bg-white/20 whitespace-nowrap"
            >
              {lang === 'ar' ? 'English' : 'العربية'}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-accent text-brand-on-accent text-xs font-semibold whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t('خروج', 'Sign Out')}</span>
            </button>
          </div>
        </header>
        <main className="max-w-6xl mx-auto p-4 md:p-8">
          <CustomerPortalView />
        </main>
        <ToastStack toasts={toasts} dismiss={dismissToast} />
      </div>
    );
  }

  const navItems = [
    { id: 'dashboard', show: true, ar: 'لوحة التحكم', en: 'Dashboard', icon: LayoutDashboard },
    { id: 'pos', show: can('sales.create'), ar: 'نقطة البيع (الكاشير)', en: 'POS Terminal', icon: ShoppingBag },
    { id: 'products', show: can('products.view'), ar: 'المنتجات والباركود', en: 'Products', icon: Package },
    { id: 'inventory', show: can('inventory.view'), ar: 'المخزون', en: 'Inventory', icon: Boxes },
    { id: 'suppliers', show: can('inventory.view'), ar: 'الموردون والمشتريات', en: 'Suppliers & POs', icon: Truck },
    { id: 'customers', show: can('customers.view'), ar: 'العملاء والولاء', en: 'Customers', icon: Users },
    { id: 'operations', show: can('cash.open') || can('sales.view') || can('expenses.manage'), ar: 'الخزينة والمرتجعات', en: 'Shifts & Returns', icon: Receipt },
    { id: 'reports', show: can('reports.view') || can('reports.financial'), ar: 'التقارير المالية', en: 'Reports', icon: BarChart3 },
    { id: 'workspace', show: true, ar: 'البريد والمستندات', en: 'Gmail & Docs', icon: Mail },
    { id: 'admin', show: true, ar: 'الإدارة والأجهزة', en: 'Admin & Hardware', icon: Settings },
  ].filter((n) => n.show);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  return (
    <div className="min-h-screen ak-ambient-canvas flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:shrink-0 glass-burgundy text-brand-on-sidebar p-4 justify-between">
        <div className="space-y-6">
          <div className="px-2 pt-1 pb-3 border-b border-white/15 space-y-1">
            <span className="font-wordmark text-xl font-bold text-brand-on-sidebar block leading-snug">
              {brandDisplayName}
            </span>
            {account?.code && (
              <span dir="ltr" className="inline-block text-[10px] font-mono-tabular px-2 py-0.5 rounded bg-brand-accent text-brand-on-accent font-semibold">
                {account.code}
              </span>
            )}
          </div>

          <nav className="space-y-1" aria-label={t('القائمة الرئيسية', 'Primary Navigation')}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-brand-surface text-brand-primary font-semibold shadow-sm border-s-4 border-brand-accent'
                      : 'text-brand-on-sidebar/85 hover:bg-white/10 hover:text-brand-on-sidebar'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t(item.ar, item.en)}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-white/15 space-y-3 text-xs">
          <div className="px-2">
            <p className="font-semibold text-brand-on-sidebar truncate">{user.name}</p>
            <p className="text-brand-on-sidebar/70 capitalize">{user.jobCode || user.role}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-brand-accent hover:text-brand-on-accent text-brand-on-sidebar font-medium transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{t('تسجيل الخروج', 'Sign Out')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="glass-parchment border-b border-brand-ink/10 px-4 md:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('فتح القائمة', 'Open Menu')}
              className="lg:hidden p-2 rounded-lg hover:bg-brand-ink/10 text-brand-primary"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="lg:hidden font-wordmark text-lg font-bold text-brand-primary whitespace-nowrap truncate max-w-[180px]">
              {brandDisplayName}
            </span>
            <span className="hidden sm:inline text-sm font-semibold text-brand-ink">
              {t(navItems.find((n) => n.id === activeTab)?.ar || '', navItems.find((n) => n.id === activeTab)?.en || '')}
            </span>
          </div>

          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/80 border border-brand-ink/15 text-xs font-medium text-brand-ink hover:border-brand-primary/40 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-brand-primary" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNotifs(!showNotifs)}
              aria-label={t('التنبيهات', 'Notifications')}
              className="relative p-2 rounded-lg bg-white/80 border border-brand-ink/15 text-brand-primary"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-brand-accent text-brand-on-accent text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                  {unreadCount}
                </span>
              )}
            </button>

            {showNotifs && (
              <div className="absolute top-11 end-0 w-80 glass-parchment rounded-2xl p-4 shadow-xl z-40 space-y-2">
                <div className="flex items-center justify-between border-b border-brand-ink/10 pb-2">
                  <span className="font-bold text-xs text-brand-primary">{t('التنبيهات', 'Alerts & Notifications')}</span>
                  <button type="button" onClick={() => setShowNotifs(false)} aria-label={t('إغلاق', 'Close')}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="text-xs text-brand-ink/65 py-4 text-center">{t('لا توجد تنبيهات', 'No notifications')}</p>
                ) : (
                  <div className="max-h-64 overflow-y-auto divide-y divide-brand-ink/10">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
                          setShowNotifs(false);
                          if (n.link_tab) setActiveTab(n.link_tab);
                          void loadNotifications();
                        }}
                        className="w-full text-start py-2 space-y-0.5 hover:bg-white/40 rounded px-1"
                      >
                        <p className="text-xs font-semibold text-brand-ink">{lang === 'ar' ? n.title_ar : n.title_en}</p>
                        <p className="text-[11px] text-brand-ink/70">{lang === 'ar' ? n.message_ar : n.message_en}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 md:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardView onNavigate={setActiveTab} />}
          {activeTab === 'pos' && can('sales.create') && (
            <PosTerminalView
              onQuickCreateProduct={(barcode) => {
                setQuickCreateBarcode(barcode);
                setActiveTab('products');
              }}
            />
          )}
          {activeTab === 'products' && can('products.view') && (
            <ProductsView
              initialNewBarcode={quickCreateBarcode}
              onClearInitialBarcode={() => setQuickCreateBarcode(undefined)}
            />
          )}
          {activeTab === 'inventory' && can('inventory.view') && <InventoryView />}
          {activeTab === 'suppliers' && can('inventory.view') && <SuppliersView />}
          {activeTab === 'customers' && can('customers.view') && <CustomersView />}
          {activeTab === 'operations' && (can('cash.open') || can('sales.view') || can('expenses.manage')) && (
            <ShiftsReturnsExpensesView />
          )}
          {activeTab === 'reports' && (can('reports.view') || can('reports.financial')) && <ReportsView />}
          {activeTab === 'workspace' && <WorkspaceHubView />}
          {activeTab === 'admin' && <SettingsAdminView />}
        </main>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 glass-burgundy text-brand-on-sidebar p-4 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-white/15 pb-3">
                <span className="font-wordmark text-xl font-bold">{brandDisplayName}</span>
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label={t('إغلاق', 'Close')}>
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm ${
                        activeTab === item.id ? 'bg-brand-surface text-brand-primary font-semibold border-s-4 border-brand-accent' : 'text-brand-on-sidebar/85'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{t(item.ar, item.en)}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full py-2.5 rounded-xl bg-white/10 text-sm font-medium flex items-center justify-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              <span>{t('تسجيل الخروج', 'Sign Out')}</span>
            </button>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      <ToastStack toasts={toasts} dismiss={dismissToast} />
    </div>
  );
}

function ToastStack({
  toasts,
  dismiss,
}: {
  toasts: Array<{ id: string; type: 'success' | 'error' | 'warning' | 'info'; text: string }>;
  dismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 end-4 z-50 space-y-2 max-w-sm w-full px-4 pointer-events-none">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className={`pointer-events-auto p-3.5 rounded-xl shadow-lg border text-xs font-medium flex items-center justify-between gap-3 ${
            toast.type === 'error'
              ? 'bg-[#9B2C2C] text-white border-[#9B2C2C]'
              : toast.type === 'warning'
                ? 'bg-brand-accent text-brand-on-accent border-brand-accent'
                : 'bg-brand-primary text-brand-on-primary border-brand-secondary/40'
          }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <PosShell />
    </AppProvider>
  );
}
