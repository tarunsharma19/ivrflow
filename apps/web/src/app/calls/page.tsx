'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { CallAttempt, Campaign, DtmfKey, CallStatus } from '@call-agent/shared';

type CallsResponse = {
  items: (CallAttempt & {
    contact: { phoneE164: string; name: string | null } | null;
    recording: { providerUrl: string; durationSec: number | null } | null;
  })[];
  total: number;
  page: number;
  limit: number;
};

const STATUS_COLORS: Record<string, string> = {
  completed: 'bg-green-100 text-green-700',
  in_progress: 'bg-blue-100 text-blue-700',
  ringing: 'bg-blue-100 text-blue-600',
  dialing: 'bg-slate-100 text-slate-600',
  busy: 'bg-amber-100 text-amber-700',
  no_answer: 'bg-amber-100 text-amber-600',
  failed: 'bg-red-100 text-red-700',
  cancelled: 'bg-slate-100 text-slate-400',
  queued: 'bg-slate-100 text-slate-500',
};

const DTMF_LABELS: Record<DtmfKey, string> = {
  none: '—',
  one: '1 ✓',
  two: '2 ✓',
  invalid: '?',
};

function maskPhone(p: string) {
  if (p.length < 7) return p;
  return p.slice(0, 3) + '••••••' + p.slice(-2);
}

function fmtDur(sec: number | null | undefined) {
  if (!sec) return '—';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function CallsPage() {
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({ campaignId: '', status: '', dtmfKey: '' });
  const [playUrl, setPlayUrl] = useState('');

  const { data, isLoading } = useQuery<CallsResponse>({
    queryKey: ['calls', page, filters],
    queryFn: () =>
      api
        .get('/calls', {
          params: {
            page,
            limit: 50,
            ...(filters.campaignId && { campaignId: filters.campaignId }),
            ...(filters.status && { status: filters.status }),
            ...(filters.dtmfKey && { dtmfKey: filters.dtmfKey }),
          },
        })
        .then((r) => r.data),
  });

  const { data: campaignsData } = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => api.get('/campaigns').then((r) => r.data),
  });

  const campaigns: Campaign[] = campaignsData?.campaigns ?? [];

  function setFilter(k: string, v: string) {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  }

  const totalPages = data ? Math.ceil(data.total / data.limit) : 1;

  return (
    <main className="space-y-6">
      <h1 className="text-2xl font-semibold">Call logs</h1>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <select
          value={filters.campaignId}
          onChange={(e) => setFilter('campaignId', e.target.value)}
          className="rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={filters.status}
          onChange={(e) => setFilter('status', e.target.value)}
          className="rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option value="">All statuses</option>
          {(['completed', 'in_progress', 'busy', 'no_answer', 'failed', 'cancelled', 'queued'] as CallStatus[]).map((s) => (
            <option key={s} value={s}>{s.replace('_', ' ')}</option>
          ))}
        </select>
        <select
          value={filters.dtmfKey}
          onChange={(e) => setFilter('dtmfKey', e.target.value)}
          className="rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
        >
          <option value="">All DTMF</option>
          <option value="none">No key</option>
          <option value="one">Pressed 1</option>
          <option value="two">Pressed 2</option>
          <option value="invalid">Invalid</option>
        </select>
        <span className="ml-auto self-center text-sm text-slate-500">
          {data?.total ?? 0} calls
        </span>
      </div>

      {/* Audio player */}
      {playUrl && (
        <div className="flex items-center gap-3 rounded-lg border border-brand-500 bg-brand-50 px-4 py-3">
          <span className="text-sm font-medium text-brand-700">Playing recording</span>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio src={playUrl} controls autoPlay className="flex-1" />
          <button onClick={() => setPlayUrl('')} className="text-sm text-brand-600 hover:underline">Close</button>
        </div>
      )}

      {/* Table */}
      {isLoading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">DTMF</th>
                <th className="px-4 py-3">Duration</th>
                <th className="px-4 py-3">Test</th>
                <th className="px-4 py-3">Recording</th>
                <th className="px-4 py-3">Hangup cause</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.items.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">No calls yet.</td>
                </tr>
              )}
              {data?.items.map((call) => (
                <tr key={call.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs">
                    {call.contact ? maskPhone(call.contact.phoneE164) : '—'}
                    {call.contact?.name && (
                      <span className="ml-1 text-slate-400">({call.contact.name})</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                      {call.provider}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[call.status] ?? 'bg-slate-100'}`}>
                      {call.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium">{DTMF_LABELS[call.dtmfKey]}</td>
                  <td className="px-4 py-3 text-slate-600">{fmtDur(call.durationSec)}</td>
                  <td className="px-4 py-3">
                    {call.isTestCall && (
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">test</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {call.recording?.providerUrl ? (
                      <button
                        onClick={() => setPlayUrl(call.recording!.providerUrl)}
                        className="text-xs text-brand-600 hover:underline"
                      >
                        ▶ Play ({fmtDur(call.recording.durationSec)})
                      </button>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">{call.hangupCause ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="rounded border border-slate-200 px-3 py-1.5 text-sm disabled:opacity-40"
          >
            ← Prev
          </button>
          <span className="text-sm text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="rounded border border-slate-200 px-3 py-1.5 text-sm disabled:opacity-40"
          >
            Next →
          </button>
        </div>
      )}
    </main>
  );
}
