'use client';
import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Client } from '@call-agent/shared';

type ClientsResponse = { clients: Client[] };

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ClientsPage() {
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const { data, isLoading } = useQuery<ClientsResponse>({
    queryKey: ['clients'],
    queryFn: () => api.get('/clients').then((r) => r.data),
  });

  const create = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post('/clients', body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['clients'] }); setShowCreate(false); },
  });

  return (
    <main className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Clients</h1>
        <button
          onClick={() => setShowCreate(true)}
          className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
        >
          + New client
        </button>
      </div>

      {isLoading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Slug</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Default voice</th>
                <th className="px-4 py-3">Caller ID</th>
                <th className="px-4 py-3">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.clients.length === 0 && (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-slate-400">No clients yet.</td></tr>
              )}
              {data?.clients.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium">{c.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{c.slug}</td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                      {c.telephonyProvider}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{c.contactEmail ?? '—'}</td>
                  <td className="px-4 py-3 text-slate-600">{c.defaultVoice ?? 'Aditi'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{c.defaultCallerId ?? '—'}</td>
                  <td className="px-4 py-3 text-slate-400">{fmtDate(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <CreateClientModal
          onClose={() => setShowCreate(false)}
          onSubmit={(body) => create.mutate(body)}
          loading={create.isPending}
          error={create.error ? String(create.error) : ''}
        />
      )}
    </main>
  );
}

function CreateClientModal({
  onClose,
  onSubmit,
  loading,
  error,
}: {
  onClose: () => void;
  onSubmit: (b: Record<string, unknown>) => void;
  loading: boolean;
  error: string;
}) {
  const [form, setForm] = useState({
    name: '',
    slug: '',
    telephonyProvider: 'plivo',
    contactEmail: '',
    contactPhone: '',
    defaultVoice: 'Aditi',
    defaultCallerId: '',
  });

  function set(k: string, v: string) {
    setForm((f) => {
      const next = { ...f, [k]: v };
      if (k === 'name' && !f.slug) {
        next.slug = v.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      }
      return next;
    });
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = {
      name: form.name,
      slug: form.slug,
      telephonyProvider: form.telephonyProvider,
    };
    if (form.contactEmail) body.contactEmail = form.contactEmail;
    if (form.contactPhone) body.contactPhone = form.contactPhone;
    if (form.defaultVoice) body.defaultVoice = form.defaultVoice;
    if (form.defaultCallerId) body.defaultCallerId = form.defaultCallerId;
    onSubmit(body);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-4 text-lg font-semibold">New client</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <Field label="Name *" value={form.name} onChange={(v) => set('name', v)} required />
          <Field label="Slug *" value={form.slug} onChange={(v) => set('slug', v)} required placeholder="abc-realty" />
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Telephony provider *</label>
            <select
              value={form.telephonyProvider}
              onChange={(e) => set('telephonyProvider', e.target.value)}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              required
            >
              <option value="plivo">Plivo</option>
              <option value="twilio">Twilio</option>
            </select>
          </div>
          <Field label="Contact email" type="email" value={form.contactEmail} onChange={(v) => set('contactEmail', v)} />
          <Field label="Contact phone" value={form.contactPhone} onChange={(v) => set('contactPhone', v)} placeholder="+91XXXXXXXXXX" />
          <Field label="Default voice" value={form.defaultVoice} onChange={(v) => set('defaultVoice', v)} placeholder="Aditi" />
          <Field
            label="Default caller ID (E.164)"
            value={form.defaultCallerId}
            onChange={(v) => set('defaultCallerId', v)}
            placeholder={form.telephonyProvider === 'twilio' ? '+1XXXXXXXXXX' : '+91XXXXXXXXXX'}
          />
          <p className="text-xs text-slate-500">
            If left blank, API falls back to the configured {form.telephonyProvider === 'twilio' ? 'TWILIO_CALLER_ID' : 'PLIVO_CALLER_ID'}.
          </p>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="rounded border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={loading} className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50">
              {loading ? 'Creating…' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Field({
  label, value, onChange, required, type = 'text', placeholder,
}: {
  label: string; value: string; onChange: (v: string) => void;
  required?: boolean; type?: string; placeholder?: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-slate-700">{label}</label>
      <input
        type={type} value={value} onChange={(e) => onChange(e.target.value)}
        required={required} placeholder={placeholder}
        className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
      />
    </div>
  );
}
