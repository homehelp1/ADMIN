import React, { useState } from 'react';
import { X } from 'lucide-react';
import { Socket } from 'socket.io-client';
import { apiRequest } from '../lib/api';

interface IntegrationConsoleModalProps {
  socket: Socket | null;
  onClose: () => void;
  onActionComplete: () => void;
}

export function IntegrationConsoleModal({ socket, onClose, onActionComplete }: IntegrationConsoleModalProps) {
  const [tab, setTab] = useState<'partner' | 'kyc' | 'location' | 'customer' | 'booking' | 'payment' | 'complaint'>(
    'partner'
  );
  const [output, setOutput] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  // Partner registration state
  const [pName, setPName] = useState('');
  const [pMobile, setPMobile] = useState('');
  const [pEmail, setPEmail] = useState('');
  const [pCity, setPCity] = useState('Bengaluru');
  const [pArea, setPArea] = useState('Indiranagar');
  const [pAddress, setPAddress] = useState('');
  const [pCategories, setPCategories] = useState('Plumbing, Electrical');
  const [pAadhaar, setPAadhaar] = useState('');
  const [pPan, setPPan] = useState('');

  // KYC upload state
  const [kycPartnerId, setKycPartnerId] = useState('');
  const [kycDocType, setKycDocType] = useState('AADHAAR');
  const [kycDocNumber, setKycDocNumber] = useState('');
  const [kycFile, setKycFile] = useState<File | null>(null);

  // Location sharing state
  const [locPartnerId, setLocPartnerId] = useState('');
  const [locLat, setLocLat] = useState('12.9716');
  const [locLng, setLocLng] = useState('77.5946');
  const [locConsent, setLocConsent] = useState(true);
  const [locOnline, setLocOnline] = useState<'ONLINE' | 'WORKING' | 'OFFLINE'>('ONLINE');

  // Customer registration
  const [cName, setCName] = useState('');
  const [cMobile, setCMobile] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');

  // Booking creation & completion
  const [bCustomerId, setBCustomerId] = useState('');
  const [bPartnerId, setBPartnerId] = useState('');
  const [bCategory, setBCategory] = useState('Plumbing');
  const [bReq, setBReq] = useState('');
  const [bAmount, setBAmount] = useState('1200');
  const [bFile, setBFile] = useState<File | null>(null);
  const [completeBookingId, setCompleteBookingId] = useState('');
  const [completeRating, setCompleteRating] = useState('5');
  const [completeFeedback, setCompleteFeedback] = useState('');

  // Payment settlement
  const [payBookingId, setPayBookingId] = useState('');
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payMethod, setPayMethod] = useState<'UPI' | 'CARD' | 'NETBANKING'>('UPI');
  const [payGatewayRef, setPayGatewayRef] = useState('');

  // Complaint submission
  const [cmpCustomerId, setCmpCustomerId] = useState('');
  const [cmpBookingId, setCmpBookingId] = useState('');
  const [cmpCategory, setCmpCategory] = useState('Service Quality');
  const [cmpDesc, setCmpDesc] = useState('');
  const [cmpFile, setCmpFile] = useState<File | null>(null);

  const showResult = (data: unknown) => {
    setError(null);
    setOutput(JSON.stringify(data, null, 2));
    onActionComplete();
  };

  const handleRegisterPartner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ partner: { partnerId: string } }>('/api/partner-app/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: pName,
          mobile: pMobile,
          email: pEmail,
          address: pAddress,
          city: pCity,
          serviceArea: pArea,
          categories: pCategories.split(',').map((s) => s.trim()).filter(Boolean),
          skills: ['Diagnostics', 'Installation'],
          experienceYears: 4,
          aadhaarNumber: pAadhaar || undefined,
          panNumber: pPan || undefined,
        }),
      });
      setKycPartnerId(res.partner.partnerId);
      setLocPartnerId(res.partner.partnerId);
      setBPartnerId(res.partner.partnerId);
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  };

  const handleUploadKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kycFile) {
      setError('Select a real image or PDF file to upload to GridFS/Vault.');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('docType', kycDocType);
      if (kycDocNumber) fd.append('documentNumber', kycDocNumber);
      fd.append('file', kycFile);
      const res = await apiRequest(`/api/partner-app/${encodeURIComponent(kycPartnerId)}/kyc`, {
        method: 'POST',
        body: fd,
      });
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handlePartnerAvailabilityAndGps = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const avail = await apiRequest(`/api/partner-app/${encodeURIComponent(locPartnerId)}/availability`, {
        method: 'POST',
        body: JSON.stringify({ onlineStatus: locOnline, locationSharingConsent: locConsent }),
      });
      if (locOnline !== 'OFFLINE' && locConsent) {
        const lat = Number(locLat);
        const lng = Number(locLng);
        if (socket && socket.connected) {
          socket.emit('partner:location:update', { partnerId: locPartnerId, lat, lng, accuracyMeters: 12 });
        }
        const locRes = await apiRequest(`/api/partner-app/${encodeURIComponent(locPartnerId)}/location`, {
          method: 'POST',
          body: JSON.stringify({ lat, lng, accuracyMeters: 12 }),
        });
        showResult({ availability: avail, locationUpdate: locRes });
      } else {
        showResult({ availability: avail });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location update failed');
    }
  };

  const useBrowserGeolocation = () => {
    if (!navigator.geolocation) {
      setError('Browser Geolocation API unavailable');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocLat(pos.coords.latitude.toFixed(6));
        setLocLng(pos.coords.longitude.toFixed(6));
      },
      (err) => setError(err.message)
    );
  };

  const handleRegisterCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ customer: { customerId: string } }>('/api/customer-app/register', {
        method: 'POST',
        body: JSON.stringify({
          name: cName,
          mobile: cMobile,
          email: cEmail,
          address: cAddress,
          city: pCity,
          lat: Number(locLat),
          lng: Number(locLng),
        }),
      });
      setBCustomerId(res.customer.customerId);
      setPayCustomerId(res.customer.customerId);
      setCmpCustomerId(res.customer.customerId);
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Customer registration failed');
    }
  };

  const handleCreateBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('customerId', bCustomerId);
      if (bPartnerId) fd.append('partnerId', bPartnerId);
      fd.append('serviceCategory', bCategory);
      fd.append('requirements', bReq);
      fd.append('address', cAddress || 'MG Road, Bengaluru');
      fd.append('city', pCity || 'Bengaluru');
      fd.append('lat', locLat);
      fd.append('lng', locLng);
      fd.append('totalAmount', bAmount);
      if (bFile) fd.append('files', bFile);
      const res = await apiRequest<{ booking: { bookingId: string } }>('/api/customer-app/bookings', {
        method: 'POST',
        body: fd,
      });
      setCompleteBookingId(res.booking.bookingId);
      setPayBookingId(res.booking.bookingId);
      setCmpBookingId(res.booking.bookingId);
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking creation failed');
    }
  };

  const handleCompleteBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('rating', completeRating);
      fd.append('feedback', completeFeedback);
      const res = await apiRequest(`/api/customer-app/bookings/${encodeURIComponent(completeBookingId)}/complete`, {
        method: 'POST',
        body: fd,
      });
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Completion failed');
    }
  };

  const handleSettlePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest('/api/customer-app/payments/settle', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: payBookingId,
          customerId: payCustomerId,
          method: payMethod,
          gateway: 'RAZORPAY',
          gatewayReference: payGatewayRef || `rzp_live_${Date.now()}`,
          status: 'CAPTURED',
        }),
      });
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment settlement failed');
    }
  };

  const handleCreateComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      fd.append('customerId', cmpCustomerId);
      fd.append('bookingId', cmpBookingId);
      fd.append('category', cmpCategory);
      fd.append('description', cmpDesc);
      if (cmpFile) fd.append('evidence', cmpFile);
      const res = await apiRequest('/api/customer-app/complaints', {
        method: 'POST',
        body: fd,
      });
      showResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Complaint submission failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">HOMEHELP App Integration Gateway</h3>
            <p className="text-xs text-slate-500">
              Live Customer App & Partner App endpoints sharing the same backend, encrypted vault, and WebSocket server
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ['partner', '1. Partner Register'],
              ['kyc', '2. Upload KYC Doc'],
              ['location', '3. Consent & GPS'],
              ['customer', '4. Customer Register'],
              ['booking', '5. Booking & Complete'],
              ['payment', '6. Gateway Payment'],
              ['complaint', '7. Complaint'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`px-2.5 py-1.5 rounded font-medium ${
                tab === id ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && <div className="p-2.5 bg-red-50 border border-red-200 text-red-800 rounded">{error}</div>}

          {tab === 'partner' && (
            <form onSubmit={handleRegisterPartner} className="grid grid-cols-2 gap-3">
              <input required placeholder="Full Name" value={pName} onChange={(e) => setPName(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="Mobile" value={pMobile} onChange={(e) => setPMobile(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required type="email" placeholder="Email" value={pEmail} onChange={(e) => setPEmail(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="City" value={pCity} onChange={(e) => setPCity(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="Service Area" value={pArea} onChange={(e) => setPArea(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="Address" value={pAddress} onChange={(e) => setPAddress(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input placeholder="Categories (comma separated)" value={pCategories} onChange={(e) => setPCategories(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input placeholder="Aadhaar Number (encrypted & masked)" value={pAadhaar} onChange={(e) => setPAadhaar(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input placeholder="PAN Number (encrypted & masked)" value={pPan} onChange={(e) => setPPan(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <button type="submit" className="col-span-2 py-2 bg-blue-700 text-white rounded font-medium hover:bg-blue-800">
                POST /api/partner-app/register
              </button>
            </form>
          )}

          {tab === 'kyc' && (
            <form onSubmit={handleUploadKyc} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Partner ID (HH-P-...)" value={kycPartnerId} onChange={(e) => setKycPartnerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <select value={kycDocType} onChange={(e) => setKycDocType(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                  <option value="AADHAAR">AADHAAR</option>
                  <option value="PAN">PAN</option>
                  <option value="PROFILE_PHOTO">PROFILE_PHOTO</option>
                  <option value="LIVE_SELFIE">LIVE_SELFIE</option>
                  <option value="ADDRESS_PROOF">ADDRESS_PROOF</option>
                  <option value="BANK_VERIFICATION">BANK_VERIFICATION</option>
                </select>
              </div>
              <input placeholder="Document Number (optional, encrypted at rest)" value={kycDocNumber} onChange={(e) => setKycDocNumber(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
              <input type="file" required onChange={(e) => setKycFile(e.target.files?.[0] || null)} className="w-full text-xs" />
              <button type="submit" className="w-full py-2 bg-blue-700 text-white rounded font-medium hover:bg-blue-800">
                POST /api/partner-app/:partnerId/kyc (Multipart Upload)
              </button>
            </form>
          )}

          {tab === 'location' && (
            <form onSubmit={handlePartnerAvailabilityAndGps} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Partner ID (HH-P-...)" value={locPartnerId} onChange={(e) => setLocPartnerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <select value={locOnline} onChange={(e) => setLocOnline(e.target.value as 'ONLINE' | 'WORKING' | 'OFFLINE')} className="px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                  <option value="ONLINE">ONLINE</option>
                  <option value="WORKING">WORKING</option>
                  <option value="OFFLINE">OFFLINE</option>
                </select>
                <input required placeholder="Latitude" value={locLat} onChange={(e) => setLocLat(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <input required placeholder="Longitude" value={locLng} onChange={(e) => setLocLng(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
              </div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2">
                  <input type="checkbox" checked={locConsent} onChange={(e) => setLocConsent(e.target.checked)} />
                  <span>Partner explicit location sharing consent granted</span>
                </label>
                <button type="button" onClick={useBrowserGeolocation} className="text-blue-700 hover:underline font-medium">
                  Use Device GPS
                </button>
              </div>
              <button type="submit" className="w-full py-2 bg-blue-700 text-white rounded font-medium hover:bg-blue-800">
                Publish Live Location via WebSocket & REST
              </button>
            </form>
          )}

          {tab === 'customer' && (
            <form onSubmit={handleRegisterCustomer} className="grid grid-cols-2 gap-3">
              <input required placeholder="Customer Name" value={cName} onChange={(e) => setCName(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="Mobile" value={cMobile} onChange={(e) => setCMobile(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required type="email" placeholder="Email" value={cEmail} onChange={(e) => setCEmail(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input required placeholder="Saved Address" value={cAddress} onChange={(e) => setCAddress(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <button type="submit" className="col-span-2 py-2 bg-blue-700 text-white rounded font-medium hover:bg-blue-800">
                POST /api/customer-app/register
              </button>
            </form>
          )}

          {tab === 'booking' && (
            <div className="space-y-5">
              <form onSubmit={handleCreateBooking} className="space-y-3 pb-4 border-b border-slate-200">
                <div className="font-semibold text-slate-900">Create Customer Booking</div>
                <div className="grid grid-cols-2 gap-3">
                  <input required placeholder="Customer ID (HH-C-...)" value={bCustomerId} onChange={(e) => setBCustomerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                  <input placeholder="Partner ID (optional)" value={bPartnerId} onChange={(e) => setBPartnerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                  <input required placeholder="Service Category" value={bCategory} onChange={(e) => setBCategory(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded" />
                  <input required type="number" placeholder="Amount (INR)" value={bAmount} onChange={(e) => setBAmount(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                </div>
                <input required placeholder="Customer requirements..." value={bReq} onChange={(e) => setBReq(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
                <input type="file" onChange={(e) => setBFile(e.target.files?.[0] || null)} className="w-full text-xs" />
                <button type="submit" className="w-full py-2 bg-blue-700 text-white rounded font-medium">
                  POST /api/customer-app/bookings
                </button>
              </form>

              <form onSubmit={handleCompleteBooking} className="space-y-3">
                <div className="font-semibold text-slate-900">Complete Service & Submit Rating</div>
                <div className="grid grid-cols-2 gap-3">
                  <input required placeholder="Booking ID (BK-...)" value={completeBookingId} onChange={(e) => setCompleteBookingId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                  <input required type="number" min="1" max="5" placeholder="Rating (1-5)" value={completeRating} onChange={(e) => setCompleteRating(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                </div>
                <input placeholder="Customer feedback..." value={completeFeedback} onChange={(e) => setCompleteFeedback(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
                <button type="submit" className="w-full py-2 bg-emerald-700 text-white rounded font-medium">
                  POST /api/customer-app/bookings/:bookingId/complete
                </button>
              </form>
            </div>
          )}

          {tab === 'payment' && (
            <form onSubmit={handleSettlePayment} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Booking ID (BK-...)" value={payBookingId} onChange={(e) => setPayBookingId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <input required placeholder="Customer ID (HH-C-...)" value={payCustomerId} onChange={(e) => setPayCustomerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as 'UPI' | 'CARD' | 'NETBANKING')} className="px-2.5 py-1.5 border border-slate-300 rounded bg-white">
                  <option value="UPI">UPI</option>
                  <option value="CARD">CARD</option>
                  <option value="NETBANKING">NETBANKING</option>
                </select>
                <input placeholder="Gateway Reference (optional)" value={payGatewayRef} onChange={(e) => setPayGatewayRef(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
              </div>
              <button type="submit" className="w-full py-2 bg-blue-700 text-white rounded font-medium">
                POST /api/customer-app/payments/settle
              </button>
            </form>
          )}

          {tab === 'complaint' && (
            <form onSubmit={handleCreateComplaint} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <input required placeholder="Customer ID (HH-C-...)" value={cmpCustomerId} onChange={(e) => setCmpCustomerId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
                <input required placeholder="Booking ID (BK-...)" value={cmpBookingId} onChange={(e) => setCmpBookingId(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
              </div>
              <input required placeholder="Complaint Category" value={cmpCategory} onChange={(e) => setCmpCategory(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
              <textarea required rows={3} placeholder="Complaint description..." value={cmpDesc} onChange={(e) => setCmpDesc(e.target.value)} className="w-full px-2.5 py-1.5 border border-slate-300 rounded" />
              <input type="file" onChange={(e) => setCmpFile(e.target.files?.[0] || null)} className="w-full text-xs" />
              <button type="submit" className="w-full py-2 bg-red-700 text-white rounded font-medium">
                POST /api/customer-app/complaints
              </button>
            </form>
          )}

          {output && (
            <div className="pt-2">
              <div className="text-[11px] font-semibold text-slate-500 mb-1">Server Response</div>
              <pre className="p-3 bg-slate-900 text-slate-100 rounded-md overflow-x-auto text-[11px] font-mono">
                {output}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
