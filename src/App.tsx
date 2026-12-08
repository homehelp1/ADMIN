import { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CalendarCheck,
  CreditCard,
  FileCheck,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  MapPin,
  Shield,
  Users,
  UserCheck,
} from 'lucide-react';
import { io, Socket } from 'socket.io-client';
import { apiRequest, setAuthToken } from './lib/api';
import { AdminUser } from './types';
import { AuditTeamView } from './components/AuditTeamView';
import { AuthView } from './components/AuthView';
import { BookingsView } from './components/BookingsView';
import { ComplaintsView } from './components/ComplaintsView';
import { CustomersView } from './components/CustomersView';
import { DashboardView } from './components/DashboardView';
import { FinanceView } from './components/FinanceView';
import { IntegrationConsoleModal } from './components/IntegrationConsoleModal';
import { KycCentreView } from './components/KycCentreView';
import { LiveTrackingView } from './components/LiveTrackingView';
import { MediaCentreView } from './components/MediaCentreView';
import { MediaPreviewModal } from './components/MediaPreviewModal';
import { Partner360Modal } from './components/Partner360Modal';
import { PartnersView } from './components/PartnersView';
import { ServiceHistoryView } from './components/ServiceHistoryView';

type NavTab =
  | 'dashboard'
  | 'partners'
  | 'tracking'
  | 'kyc'
  | 'media'
  | 'bookings'
  | 'services'
  | 'finance'
  | 'customers'
  | 'complaints'
  | 'audit';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'partners', label: 'Partners', icon: UserCheck },
  { id: 'tracking', label: 'Live Tracking', icon: MapPin },
  { id: 'kyc', label: 'KYC Verification', icon: FileCheck },
  { id: 'media', label: 'Media Vault', icon: ImageIcon },
  { id: 'bookings', label: 'Bookings & Work', icon: CalendarCheck },
  { id: 'services', label: 'Service History', icon: Activity },
  { id: 'finance', label: 'Payments & Payouts', icon: CreditCard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'complaints', label: 'Complaints', icon: AlertCircle },
  { id: 'audit', label: 'Audit & RBAC', icon: Shield },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    initialized: boolean;
    requiresPasscode: boolean;
    storageEngine: 'mongodb' | 'local_vault';
    mongoError: string | null;
    egressIp: string | null;
  } | null>(null);
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null);
  const [authToken, setTokenState] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [partner360Id, setPartner360Id] = useState<string | null>(null);
  const [previewFileId, setPreviewFileId] = useState<string | null>(null);
  const [gatewayOpen, setGatewayOpen] = useState(false);

  const [socket, setSocket] = useState<Socket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveTick, setLiveTick] = useState(0);
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    apiRequest<{
      initialized: boolean;
      requiresPasscode: boolean;
      storage: { engine: 'mongodb' | 'local_vault'; mongoError: string | null; egressIp?: string | null };
    }>('/api/auth/status')
      .then((res) =>
        setAuthStatus({
          initialized: res.initialized,
          requiresPasscode: res.requiresPasscode,
          storageEngine: res.storage.engine,
          mongoError: res.storage.mongoError,
          egressIp: res.storage.egressIp ?? null,
        })
      )
      .catch(() =>
        setAuthStatus({
          initialized: true,
          requiresPasscode: false,
          storageEngine: 'local_vault',
          mongoError: null,
          egressIp: null,
        })
      );
  }, []);

  const retryMongoConnection = async () => {
    const res = await apiRequest<{
      initialized: boolean;
      requiresPasscode: boolean;
      storage: { engine: 'mongodb' | 'local_vault'; mongoError: string | null; egressIp?: string | null };
    }>('/api/auth/retry-mongo', { method: 'POST' });
    setAuthStatus({
      initialized: res.initialized,
      requiresPasscode: res.requiresPasscode,
      storageEngine: res.storage.engine,
      mongoError: res.storage.mongoError,
      egressIp: res.storage.egressIp ?? null,
    });
  };

  useEffect(() => {
    if (!authToken) {
      setWsConnected(false);
      return;
    }
    const s = io({
      auth: { token: authToken },
      transports: ['websocket', 'polling'],
    });
    s.on('connect', () => setWsConnected(true));
    s.on('disconnect', () => setWsConnected(false));

    const bump = () => setLiveTick((t) => t + 1);
    s.on('partner:registered', bump);
    s.on('partner:updated', bump);
    s.on('partner:location', bump);
    s.on('kyc:uploaded', bump);
    s.on('kyc:updated', bump);
    s.on('booking:created', bump);
    s.on('booking:updated', bump);
    s.on('payment:updated', bump);
    s.on('payout:updated', bump);
    s.on('complaint:created', bump);
    s.on('complaint:updated', bump);
    s.on('notification:new', bump);

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [authToken]);

  const handleSignOut = () => {
    setAuthToken(null);
    setTokenState(null);
    setCurrentUser(null);
    setPartner360Id(null);
    setPreviewFileId(null);
  };

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-xs text-slate-500">
        Connecting to HOMEHELP server...
      </div>
    );
  }

  if (!currentUser || !authToken) {
    return (
      <AuthView
        initialized={authStatus.initialized}
        requiresPasscode={authStatus.requiresPasscode}
        storageEngine={authStatus.storageEngine}
        mongoError={authStatus.mongoError}
        egressIp={authStatus.egressIp}
        onRetryMongo={retryMongoConnection}
        onAuthenticated={(admin, token) => {
          setCurrentUser(admin);
          setTokenState(token);
          setAuthStatus((prev) => (prev ? { ...prev, initialized: true } : prev));
        }}
      />
    );
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Sidebar */}
        <aside className="w-60 bg-slate-900 text-slate-100 flex flex-col shrink-0">
          <div className="h-14 px-5 flex items-center border-b border-slate-800">
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">HOMEHELP Admin</span>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-300 hover:text-white hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-800 text-xs space-y-2.5">
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              <span>{wsConnected ? 'WebSocket Sync Active' : 'Reconnecting Sync'}</span>
            </div>
            <div className="text-[11px] text-slate-400 space-y-1">
              <div>
                Storage: {authStatus.storageEngine === 'mongodb' ? 'MongoDB + GridFS' : 'Encrypted Local Vault'}
              </div>
              {authStatus.mongoError && (
                <button
                  type="button"
                  onClick={() => {
                    retryMongoConnection().catch(() => {});
                  }}
                  className="text-[10px] text-amber-300 hover:text-amber-200 underline text-left"
                >
                  Retry Atlas{authStatus.egressIp ? ` (${authStatus.egressIp})` : ''}
                </button>
              )}
            </div>
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium text-white truncate">{currentUser.name}</div>
                <div className="text-[11px] text-slate-400 font-mono truncate">{currentUser.role}</div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8 shrink-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
              <span className="font-medium text-slate-900">HOMEHELP</span>
              <span aria-hidden="true">/</span>
              <span>{activeNavLabel}</span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setGatewayOpen(true)}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                App Integration Gateway
              </button>
            </div>
          </header>

          <main className="flex-1 p-6 overflow-y-auto">
            {activeTab === 'dashboard' && (
              <DashboardView
                onOpenGateway={() => setGatewayOpen(true)}
                onNavigate={(t) => setActiveTab(t as NavTab)}
                liveTick={liveTick}
              />
            )}
            {activeTab === 'partners' && (
              <PartnersView onOpenPartner360={(id) => setPartner360Id(id)} liveTick={liveTick} />
            )}
            {activeTab === 'tracking' && (
              <LiveTrackingView onOpenPartner360={(id) => setPartner360Id(id)} liveTick={liveTick} />
            )}
            {activeTab === 'kyc' && (
              <KycCentreView
                onPreviewMedia={(fid) => setPreviewFileId(fid)}
                onOpenPartner360={(id) => setPartner360Id(id)}
                liveTick={liveTick}
              />
            )}
            {activeTab === 'media' && (
              <MediaCentreView onPreviewMedia={(fid) => setPreviewFileId(fid)} liveTick={liveTick} />
            )}
            {activeTab === 'bookings' && (
              <BookingsView
                onPreviewMedia={(fid) => setPreviewFileId(fid)}
                onOpenPartner360={(id) => setPartner360Id(id)}
                liveTick={liveTick}
              />
            )}
            {activeTab === 'services' && (
              <ServiceHistoryView onPreviewMedia={(fid) => setPreviewFileId(fid)} liveTick={liveTick} />
            )}
            {activeTab === 'finance' && <FinanceView liveTick={liveTick} />}
            {activeTab === 'customers' && <CustomersView liveTick={liveTick} />}
            {activeTab === 'complaints' && (
              <ComplaintsView onPreviewMedia={(fid) => setPreviewFileId(fid)} liveTick={liveTick} />
            )}
            {activeTab === 'audit' && <AuditTeamView currentUser={currentUser} liveTick={liveTick} />}
          </main>
        </div>
      </div>

      {partner360Id && (
        <Partner360Modal
          partnerId={partner360Id}
          onClose={() => setPartner360Id(null)}
          onPreviewMedia={(fid) => setPreviewFileId(fid)}
          onMutated={() => setLiveTick((t) => t + 1)}
        />
      )}

      {previewFileId && <MediaPreviewModal fileId={previewFileId} onClose={() => setPreviewFileId(null)} />}

      {gatewayOpen && (
        <IntegrationConsoleModal
          socket={socket}
          onClose={() => setGatewayOpen(false)}
          onActionComplete={() => setLiveTick((t) => t + 1)}
        />
      )}
    </div>
  );
}
