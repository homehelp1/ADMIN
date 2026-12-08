import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import { AdminUser } from '../types';

interface AuthViewProps {
  initialized: boolean;
  requiresPasscode: boolean;
  storageEngine: 'mongodb' | 'local_vault';
  mongoError: string | null;
  egressIp: string | null;
  onRetryMongo: () => Promise<void>;
  onAuthenticated: (admin: AdminUser, token: string) => void;
}

export function AuthView({
  initialized,
  requiresPasscode,
  storageEngine,
  mongoError,
  egressIp,
  onRetryMongo,
  onAuthenticated,
}: AuthViewProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [retryingMongo, setRetryingMongo] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = initialized ? '/api/auth/login' : '/api/auth/bootstrap';
      const body = initialized
        ? { email, password }
        : { name, email, password, passcode: passcode || undefined };
      const res = await apiRequest<{ token: string; admin: AdminUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAuthToken(res.token);
      onAuthenticated(res.admin, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-lg p-8">
        <div className="flex items-center gap-3 mb-6 pb-6 border-b border-slate-200">
          <div className="w-10 h-10 rounded-md bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900">HOMEHELP Admin Portal</h1>
            <p className="text-xs text-slate-500">
              {initialized ? 'Authorized Administrator Sign-In' : 'Initial Super Admin Setup'}
              {' · '}
              {storageEngine === 'mongodb' ? 'MongoDB Connected' : 'Local Encrypted Vault'}
            </p>
          </div>
        </div>

        {mongoError && (
          <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-900 space-y-2">
            <div>
              <strong>MongoDB Atlas Connection Fallback:</strong> Atlas rejected this server&apos;s IP
              {egressIp ? (
                <>
                  {' '}(<code className="font-mono">{egressIp}</code>)
                </>
              ) : null}
              . Add <code className="font-mono">0.0.0.0/0</code> to Atlas Network Access IP Whitelist, then retry. Running on encrypted local vault meanwhile.
            </div>
            <button
              type="button"
              disabled={retryingMongo}
              onClick={async () => {
                setRetryingMongo(true);
                await onRetryMongo().finally(() => setRetryingMongo(false));
              }}
              className="px-2.5 py-1 bg-amber-900 text-white rounded text-[11px] font-medium hover:bg-amber-800"
            >
              {retryingMongo ? 'Connecting...' : 'Retry MongoDB Connection'}
            </button>
          </div>
        )}

        {!initialized && (
          <div className="mb-5 p-3.5 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900 leading-relaxed">
            No administrator accounts exist yet. Create the primary Super Admin account below to initialize role-based access control and audit logging.
          </div>
        )}

        {error && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {!initialized && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Operations Lead"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">Work Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@homehelp.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Password {initialized ? '' : '(minimum 8 characters)'}
            </label>
            <input
              type="password"
              required
              minLength={initialized ? 1 : 8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>

          {!initialized && requiresPasscode && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">Bootstrap Passcode</label>
              <input
                type="password"
                required
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Configured server passcode"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium rounded-md transition-colors cursor-pointer"
          >
            <Lock className="w-4 h-4" />
            <span>{loading ? 'Verifying...' : initialized ? 'Sign In to Control Center' : 'Claim Super Admin Account'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
