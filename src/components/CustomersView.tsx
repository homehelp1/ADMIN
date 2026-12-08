import { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatCurrency, formatDateTime } from '../lib/api';
import { Booking, Complaint, Customer, PaymentTransaction } from '../types';
import { StatusLabel } from './StatusLabel';

interface Customer360 {
  customer: Customer;
  bookings: Booking[];
  payments: PaymentTransaction[];
  refunds: PaymentTransaction[];
  complaints: Complaint[];
  ratings: Array<{ bookingId: string; partnerId?: string; rating: number; feedback: string; date: string }>;
}

export function CustomersView({ liveTick }: { liveTick: number }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selected, setSelected] = useState<Customer360 | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    try {
      const res = await apiRequest<{ customers: Customer[] }>(`/api/admin/customers?${params.toString()}`);
      setCustomers(res.customers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customers');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const inspectCustomer = async (customerId: string) => {
    setError(null);
    try {
      const res = await apiRequest<Customer360>(`/api/admin/customers/${encodeURIComponent(customerId)}`);
      setSelected(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load customer details');
    }
  };

  const setAccountStatus = async (customerId: string, accountStatus: 'ACTIVE' | 'RESTRICTED' | 'SUSPENDED') => {
    setError(null);
    try {
      await apiRequest(`/api/admin/customers/${encodeURIComponent(customerId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus }),
      });
      void load();
      void inspectCustomer(customerId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update denied or failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Customer Management</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect customer profiles, saved addresses, bookings, payments, refunds, complaints, and ratings
          </p>
        </div>
        <span className="text-xs font-mono tabular-nums text-slate-600">{customers.length} Customers</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-md p-3">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search Customer ID, name, mobile, email..."
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-80"
        />
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="px-3.5 py-2.5">Customer ID</th>
                <th className="px-3.5 py-2.5">Name & Contact</th>
                <th className="px-3.5 py-2.5">Status</th>
                <th className="px-3.5 py-2.5 text-right">Bookings</th>
                <th className="px-3.5 py-2.5 text-right">Total Spent</th>
                <th className="px-3.5 py-2.5">Registered</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    Loading customers...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No customers registered yet.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr
                    key={c.customerId}
                    onClick={() => void inspectCustomer(c.customerId)}
                    className={`cursor-pointer transition-colors ${
                      selected?.customer.customerId === c.customerId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 font-mono text-blue-700 font-medium">{c.customerId}</td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-slate-900">{c.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {c.mobile} · {c.email}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <StatusLabel value={c.accountStatus} />
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{c.totalBookings}</td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">{formatCurrency(c.totalSpent)}</td>
                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-500">
                      {formatDateTime(c.registrationDate)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-md p-4 space-y-4 text-xs">
          {!selected ? (
            <div className="py-12 text-center text-slate-400">
              Select a customer to view saved addresses, bookings, payments, refunds, ratings, and complaints.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between pb-3 border-b border-slate-200">
                <div>
                  <div className="text-sm font-semibold text-slate-900">{selected.customer.name}</div>
                  <div className="font-mono text-slate-500">
                    {selected.customer.customerId} · {selected.customer.mobile}
                  </div>
                </div>
                <StatusLabel value={selected.customer.accountStatus} />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void setAccountStatus(selected.customer.customerId, 'ACTIVE')}
                  className="px-2.5 py-1 bg-emerald-700 text-white rounded font-medium"
                >
                  Activate
                </button>
                <button
                  type="button"
                  onClick={() => void setAccountStatus(selected.customer.customerId, 'RESTRICTED')}
                  className="px-2.5 py-1 bg-amber-700 text-white rounded font-medium"
                >
                  Restrict
                </button>
                <button
                  type="button"
                  onClick={() => void setAccountStatus(selected.customer.customerId, 'SUSPENDED')}
                  className="px-2.5 py-1 bg-red-700 text-white rounded font-medium"
                >
                  Suspend
                </button>
              </div>

              <div>
                <div className="font-semibold text-slate-800 mb-1">Saved Addresses</div>
                {selected.customer.savedAddresses.length === 0 ? (
                  <div className="text-slate-400">None saved</div>
                ) : (
                  selected.customer.savedAddresses.map((a, idx) => (
                    <div key={idx} className="text-slate-600">
                      <strong>{a.label}:</strong> {a.address}, {a.city}
                    </div>
                  ))
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums pt-2 border-t border-slate-200">
                <div>Bookings: {selected.bookings.length}</div>
                <div>Payments: {selected.payments.length}</div>
                <div>Refunds: {selected.refunds.length}</div>
                <div>Complaints: {selected.complaints.length}</div>
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-1.5 max-h-64 overflow-y-auto">
                <div className="font-semibold text-slate-800">Recent Bookings & Ratings</div>
                {selected.bookings.map((b) => (
                  <div key={b.bookingId} className="p-2 bg-slate-50 border border-slate-200 rounded">
                    <div className="flex justify-between font-mono">
                      <span>
                        {b.bookingId} · {b.serviceCategory}
                      </span>
                      <span>{formatCurrency(b.totalAmount)}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      Status: {b.status} {b.customerRating ? `· Rated ${b.customerRating}/5` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
