import { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider, AdvancedMarker, InfoWindow, Map as GoogleMap, Pin, useAdvancedMarkerRef, useMap } from '@vis.gl/react-google-maps';
import { AlertTriangle, Crosshair, ShieldAlert } from 'lucide-react';
import { apiRequest, formatDateTime } from '../lib/api';
import { Booking, Customer, Partner, PartnerLocationPoint } from '../types';
import { StatusLabel } from './StatusLabel';

interface LiveTrackEntry {
  partner: Partner;
  locationSharingActive: boolean;
  currentLocation: PartnerLocationPoint | null;
  secondsSinceUpdate: number | null;
  isStale: boolean;
  activeBooking: Booking | null;
  customer: Customer | null;
  distanceToCustomerKm: number | null;
}

interface LiveTrackingViewProps {
  onOpenPartner360: (partnerId: string) => void;
  liveTick: number;
}

function ActiveRouteOverlay({
  partnerPos,
  customerPos,
}: {
  partnerPos: google.maps.LatLngLiteral | null;
  customerPos: google.maps.LatLngLiteral | null;
}) {
  const map = useMap();
  const polyRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map || !partnerPos || !customerPos || !window.google?.maps?.Polyline) {
      if (polyRef.current) {
        polyRef.current.setMap(null);
        polyRef.current = null;
      }
      return;
    }
    if (!polyRef.current) {
      polyRef.current = new google.maps.Polyline({
        strokeColor: '#1d4ed8',
        strokeOpacity: 0.85,
        strokeWeight: 3,
        map,
      });
    }
    polyRef.current.setPath([partnerPos, customerPos]);
    return () => {
      if (polyRef.current) {
        polyRef.current.setMap(null);
        polyRef.current = null;
      }
    };
  }, [map, partnerPos, customerPos]);

  return null;
}

function PartnerMarkerNode({
  entry,
  selected,
  onSelect,
  onOpen360,
}: {
  entry: LiveTrackEntry;
  selected: boolean;
  onSelect: () => void;
  onOpen360: (partnerId: string) => void;
}) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  if (!entry.currentLocation) return null;

  const pinBg = entry.isStale ? '#d97706' : entry.activeBooking ? '#1d4ed8' : '#15803d';
  const pinBorder = entry.isStale ? '#92400e' : entry.activeBooking ? '#1e3a8a' : '#14532d';

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: entry.currentLocation.lat, lng: entry.currentLocation.lng }}
        title={`${entry.partner.fullName} (${entry.partner.partnerId})`}
        onClick={onSelect}
      >
        <Pin background={pinBg} borderColor={pinBorder} glyphColor="#ffffff" scale={selected ? 1.25 : 1.0} />
      </AdvancedMarker>

      {selected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onSelect} maxWidth={280}>
          <div className="text-xs text-slate-900 space-y-1.5 p-1">
            <div className="font-semibold text-sm">{entry.partner.fullName}</div>
            <div className="font-mono text-[11px] text-slate-500">
              {entry.partner.partnerId} · {entry.partner.mobile}
            </div>
            <div>
              Status: <strong>{entry.partner.onlineStatus}</strong>
              {entry.isStale ? ' (Signal Stale)' : ' (Sharing Live)'}
            </div>
            {entry.currentLocation.accuracyMeters !== undefined && (
              <div className="font-mono tabular-nums text-[11px] text-slate-600">
                Accuracy: ±{entry.currentLocation.accuracyMeters}m · Updated {formatDateTime(entry.currentLocation.updatedAt)}
              </div>
            )}
            {entry.activeBooking && (
              <div className="pt-1 border-t border-slate-200">
                <div>
                  Active Booking: <strong>{entry.activeBooking.bookingId}</strong> ({entry.activeBooking.status})
                </div>
                {entry.distanceToCustomerKm !== null && (
                  <div className="font-mono tabular-nums text-blue-700 font-medium">
                    Distance to Customer: {entry.distanceToCustomerKm} km
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => onOpen360(entry.partner.partnerId)}
              className="mt-1.5 w-full py-1 px-2 bg-slate-900 text-white rounded text-[11px] font-medium hover:bg-slate-800"
            >
              Open Partner 360 Profile
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function LiveTrackingView({ onOpenPartner360, liveTick }: LiveTrackingViewProps) {
  const [entries, setEntries] = useState<LiveTrackEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');
  const [onlineStatus, setOnlineStatus] = useState('');
  const [activeBookingOnly, setActiveBookingOnly] = useState(false);

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const load = useCallback(async () => {
    setError(null);
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (city) params.set('city', city);
    if (category) params.set('category', category);
    if (onlineStatus) params.set('onlineStatus', onlineStatus);
    if (activeBookingOnly) params.set('activeBooking', 'true');

    try {
      const res = await apiRequest<{ tracking: LiveTrackEntry[] }>(`/api/admin/locations/live?${params.toString()}`);
      setEntries(res.tracking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch live locations');
    } finally {
      setLoading(false);
    }
  }, [q, city, category, onlineStatus, activeBookingOnly]);

  useEffect(() => {
    void load();
  }, [load, liveTick]);

  const activeMarkers = entries.filter((e) => e.locationSharingActive && e.currentLocation);
  const stalePartners = activeMarkers.filter((e) => e.isStale);
  const selectedEntry = entries.find((e) => e.partner.partnerId === selectedId) || null;

  const defaultCenter = activeMarkers[0]?.currentLocation
    ? { lat: activeMarkers[0].currentLocation.lat, lng: activeMarkers[0].currentLocation.lng }
    : { lat: 12.9716, lng: 77.5946 };

  const cities = Array.from(new Set(entries.map((e) => e.partner.city).filter(Boolean)));
  const categories = Array.from(new Set(entries.flatMap((e) => e.partner.categories)));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Live Partner Location Tracking</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Consent-gated WebSocket GPS feed · Offline partners are never tracked · 30-day retention policy enforced
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
          <span className="text-emerald-700 font-medium">{activeMarkers.length} Sharing Live</span>
          <span className="text-slate-300">·</span>
          <span className={stalePartners.length > 0 ? 'text-amber-700 font-medium' : 'text-slate-500'}>
            {stalePartners.length} Stale (&gt;3m)
          </span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-md p-3 flex flex-wrap items-center gap-2.5">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, mobile, Partner ID..."
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md w-60 focus:outline-none focus:ring-2 focus:ring-blue-600"
        />
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Cities</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={onlineStatus}
          onChange={(e) => setOnlineStatus(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="">All Statuses</option>
          <option value="ONLINE">Online</option>
          <option value="WORKING">Working</option>
          <option value="OFFLINE">Offline</option>
        </select>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 px-2">
          <input
            type="checkbox"
            checked={activeBookingOnly}
            onChange={(e) => setActiveBookingOnly(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Active Booking Only</span>
        </label>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 p-3 rounded-md text-xs">{error}</div>
      )}

      {/* Map + Roster Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden h-[580px] relative">
          {!mapsApiKey ? (
            <div className="h-full flex flex-col items-center justify-center p-6 text-center bg-slate-50">
              <ShieldAlert className="w-8 h-8 text-amber-600 mb-2" />
              <h3 className="text-sm font-semibold text-slate-900">Google Maps API Key Required</h3>
              <p className="text-xs text-slate-600 mt-1 max-w-md">
                Configure VITE_GOOGLE_MAPS_API_KEY in Secrets to render the interactive live partner map. Partner GPS coordinates and telemetry continue syncing on the right.
              </p>
            </div>
          ) : (
            <APIProvider apiKey={mapsApiKey} libraries={['marker']}>
              <GoogleMap
                defaultCenter={defaultCenter}
                defaultZoom={12}
                mapId="DEMO_MAP_ID"
                gestureHandling="greedy"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                style={{ width: '100%', height: '100%' }}
              >
                {activeMarkers.map((entry) => (
                  <PartnerMarkerNode
                    key={entry.partner.partnerId}
                    entry={entry}
                    selected={selectedId === entry.partner.partnerId}
                    onSelect={() =>
                      setSelectedId((prev) => (prev === entry.partner.partnerId ? null : entry.partner.partnerId))
                    }
                    onOpen360={onOpenPartner360}
                  />
                ))}

                {selectedEntry?.activeBooking?.serviceLocation && (
                  <AdvancedMarker
                    position={{
                      lat: selectedEntry.activeBooking.serviceLocation.lat,
                      lng: selectedEntry.activeBooking.serviceLocation.lng,
                    }}
                    title={`Customer Destination · ${selectedEntry.activeBooking.bookingId}`}
                  >
                    <Pin background="#dc2626" borderColor="#7f1d1d" glyphColor="#ffffff" scale={1.1} />
                  </AdvancedMarker>
                )}

                {selectedEntry?.activeBooking?.pickupLocation && (
                  <AdvancedMarker
                    position={{
                      lat: selectedEntry.activeBooking.pickupLocation.lat,
                      lng: selectedEntry.activeBooking.pickupLocation.lng,
                    }}
                    title={`Pickup Point · ${selectedEntry.activeBooking.bookingId}`}
                  >
                    <Pin background="#0f172a" borderColor="#020617" glyphColor="#ffffff" scale={0.95} />
                  </AdvancedMarker>
                )}

                <ActiveRouteOverlay
                  partnerPos={
                    selectedEntry?.currentLocation
                      ? { lat: selectedEntry.currentLocation.lat, lng: selectedEntry.currentLocation.lng }
                      : null
                  }
                  customerPos={
                    selectedEntry?.activeBooking?.serviceLocation
                      ? {
                          lat: selectedEntry.activeBooking.serviceLocation.lat,
                          lng: selectedEntry.activeBooking.serviceLocation.lng,
                        }
                      : null
                  }
                />
              </GoogleMap>
            </APIProvider>
          )}
        </div>

        {/* Partner Telemetry Side List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md flex flex-col h-[580px]">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Monitored Partners</h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">{entries.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="p-6 text-xs text-slate-400 text-center">Loading location telemetry...</div>
            ) : entries.length === 0 ? (
              <div className="p-6 text-xs text-slate-400 text-center">No partners match the selected filters.</div>
            ) : (
              entries.map((e) => (
                <div
                  key={e.partner.partnerId}
                  onClick={() => setSelectedId(e.partner.partnerId)}
                  className={`p-3.5 cursor-pointer transition-colors ${
                    selectedId === e.partner.partnerId ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 truncate">{e.partner.fullName}</span>
                    <StatusLabel value={e.partner.onlineStatus} />
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
                    {e.partner.partnerId} · {e.partner.city}
                  </div>

                  {e.locationSharingActive && e.currentLocation ? (
                    <div className="mt-2 text-[11px] space-y-1">
                      <div className="flex items-center justify-between font-mono tabular-nums text-slate-700">
                        <span className="inline-flex items-center gap-1">
                          <Crosshair className="w-3 h-3 text-blue-700" />
                          {e.currentLocation.lat.toFixed(5)}, {e.currentLocation.lng.toFixed(5)}
                        </span>
                        {e.currentLocation.accuracyMeters !== undefined && (
                          <span>±{e.currentLocation.accuracyMeters}m</span>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-slate-500">
                        <span>Updated {formatDateTime(e.currentLocation.updatedAt)}</span>
                        {e.isStale && (
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <AlertTriangle className="w-3 h-3" /> Stale
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-[11px] text-slate-400">
                      {e.partner.onlineStatus === 'OFFLINE'
                        ? 'Offline — location tracking disabled by privacy policy'
                        : 'Location sharing permission not granted'}
                    </div>
                  )}

                  {e.activeBooking && (
                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <span className="font-mono text-blue-700">
                        {e.activeBooking.bookingId} · {e.activeBooking.status}
                      </span>
                      {e.distanceToCustomerKm !== null && (
                        <span className="font-mono tabular-nums text-slate-700 font-medium">
                          {e.distanceToCustomerKm} km away
                        </span>
                      )}
                    </div>
                  )}

                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onOpenPartner360(e.partner.partnerId);
                      }}
                      className="text-[11px] font-medium text-blue-700 hover:underline"
                    >
                      Open 360° Profile
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
