'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Campaign, CampaignAnalytics, CallStatus, DtmfKey } from '@call-agent/shared';

const STATUS_COLORS: Record<string, string> = {
  completed: '#22c55e',
  in_progress: '#3b82f6',
  busy: '#f59e0b',
  no_answer: '#f97316',
  failed: '#ef4444',
  queued: '#94a3b8',
  dialing: '#64748b',
  ringing: '#60a5fa',
  cancelled: '#cbd5e1',
};

const DTMF_COLORS: Record<string, string> = {
  none: '#94a3b8',
  one: '#22c55e',
  two: '#3b82f6',
  invalid: '#f59e0b',
};

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 truncate text-right text-xs text-slate-600">{label}</span>
      <div className="h-6 flex-1 overflow-hidden rounded bg-slate-100">
        <div
          className="h-full rounded transition-all duration-500"
          style={{ width: `${pct}%`, backgroundColor: color }}
        />
      </div>
      <span className="w-10 text-right text-sm font-medium tabular-nums">{value}</span>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value}</p>
    </div>
  );
}

export default function AnalyticsPage() {
  const [campaignId, setCampaignId] = useState('');
  const [isDownloading, setIsDownloading] = useState(false);

  const { data: campaignsData } = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => api.get('/campaigns').then((r) => r.data),
  });

  const { data: analytics, isLoading } = useQuery<CampaignAnalytics>({
    queryKey: ['analytics', 'campaign', campaignId],
    queryFn: () => api.get(`/analytics/campaign/${campaignId}`).then((r) => r.data),
    enabled: !!campaignId,
  });

  const campaigns: Campaign[] = campaignsData?.campaigns ?? [];

  const maxStatus = analytics ? Math.max(...analytics.byStatus.map((x) => x._count), 1) : 1;
  const maxDtmf = analytics ? Math.max(...analytics.byDtmf.map((x) => x._count), 1) : 1;

  const answeredCount = analytics?.byStatus.find((x) => x.status === 'completed')?._count ?? 0;
  const answerRate = analytics?.total ? ((answeredCount / analytics.total) * 100).toFixed(1) : '—';
  const selectedCampaign = campaigns.find((c) => c.id === campaignId);

  async function downloadCampaignReport(): Promise<void> {
    if (!campaignId) return;
    setIsDownloading(true);
    try {
      const response = await api.get(`/analytics/campaign/${campaignId}/export`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${(selectedCampaign?.name ?? 'campaign').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-call-report.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } finally {
      setIsDownloading(false);
    }
  }

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Analytics</h1>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            className="rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option value="">Select a campaign…</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button
            type="button"
            disabled={!campaignId || isDownloading}
            onClick={() => void downloadCampaignReport()}
            className="rounded border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isDownloading ? 'Downloading…' : 'Download Call List'}
          </button>
        </div>
      </div>

      {!campaignId && (
        <div className="rounded-lg border border-dashed border-slate-300 p-12 text-center text-slate-400">
          Select a campaign above to view analytics.
        </div>
      )}

      {campaignId && isLoading && <p className="text-slate-500">Loading…</p>}

      {analytics && (
        <div className="space-y-6">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
            Export includes full mobile numbers, call status, DTMF response, duration, hangup cause, recording URL, saved responses, automation responses, transcript, and event timeline for every call in this campaign.
          </div>
          {/* KPI cards */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <StatCard label="Total calls" value={analytics.total} />
            <StatCard label="Completed" value={answeredCount} />
            <StatCard label="Answer rate" value={`${answerRate}%`} />
            <StatCard
              label="Avg duration"
              value={
                analytics.avgDurationSec
                  ? `${Math.floor(analytics.avgDurationSec / 60)}m ${Math.round(analytics.avgDurationSec % 60)}s`
                  : '—'
              }
            />
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Calls by status */}
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-sm font-semibold text-slate-700">Calls by status</h2>
              <div className="space-y-2">
                {(analytics.byStatus as Array<{ status: CallStatus; _count: number }>)
                  .sort((a, b) => b._count - a._count)
                  .map((row) => (
                    <Bar
                      key={row.status}
                      label={row.status.replace('_', ' ')}
                      value={row._count}
                      max={maxStatus}
                      color={STATUS_COLORS[row.status] ?? '#94a3b8'}
                    />
                  ))}
                {analytics.byStatus.length === 0 && (
                  <p className="text-sm text-slate-400">No data yet.</p>
                )}
              </div>
            </div>

            {/* DTMF distribution */}
            <div className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-sm font-semibold text-slate-700">DTMF response</h2>
              <div className="space-y-2">
                {(analytics.byDtmf as Array<{ dtmfKey: DtmfKey; _count: number }>)
                  .sort((a, b) => b._count - a._count)
                  .map((row) => (
                    <Bar
                      key={row.dtmfKey}
                      label={
                        row.dtmfKey === 'none'
                          ? 'No response'
                          : row.dtmfKey === 'one'
                            ? 'Pressed 1'
                            : row.dtmfKey === 'two'
                              ? 'Pressed 2'
                              : 'Invalid'
                      }
                      value={row._count}
                      max={maxDtmf}
                      color={DTMF_COLORS[row.dtmfKey] ?? '#94a3b8'}
                    />
                  ))}
                {analytics.byDtmf.length === 0 && (
                  <p className="text-sm text-slate-400">No DTMF data yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
