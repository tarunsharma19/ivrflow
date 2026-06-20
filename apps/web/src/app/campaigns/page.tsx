'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Client, Campaign, TtsSettings } from '@call-agent/shared';
import {
  DEFAULT_TTS_SETTINGS,
  OPENAI_TTS_VOICES,
  TTS_TONE_PRESETS,
} from '@call-agent/shared';

type CampaignsResponse = { campaigns: (Campaign & { _count: { contacts: number } })[] };
type ClientsResponse = { clients: Client[] };
type AutomationRule = {
  id: string;
  campaignId: string;
  trigger: 'press_1' | 'press_2' | 'no_response' | 'failed' | 'answered';
  actionType: 'whatsapp' | 'sms' | 'email' | 'webhook' | 'save_response' | 'callback_task' | 'crm_update';
  config: Record<string, unknown>;
  enabled: boolean;
};
type AutomationRulesResponse = { rules: AutomationRule[] };
type CallHistoryItem = {
  id: string;
  status: string;
  dtmfKey: string;
  createdAt?: string;
  contact?: { phoneE164?: string | null; name?: string | null } | null;
  events?: Array<{ id: string; kind: string; receivedAt: string }>;
  triggers?: Array<{
    id: string;
    status: string;
    provider?: string | null;
    response?: Record<string, unknown> | null;
    automationRule?: { actionType?: string; trigger?: string } | null;
  }>;
};
type CallHistoryResponse = { items: CallHistoryItem[]; total: number; page: number; limit: number };
type CampaignProgressResponse = {
  campaign: { id: string; name: string; status: string; _count: { contacts: number; callAttempts: number } };
  contacts: Array<{ status: string; count: number }>;
  attempts: Array<{ status: string; count: number }>;
  recentAttempts: Array<{
    id: string;
    status: string;
    dtmfKey: string;
    hangupCause?: string | null;
    createdAt: string;
    contact?: { phoneE164?: string | null; name?: string | null } | null;
  }>;
};
type DtmfAutomationDraft = {
  enabled: boolean;
  actionType: 'whatsapp' | 'sms' | 'webhook' | 'save_response';
  textOrUrl: string;
};
type CampaignFormSubmit = {
  body: Record<string, unknown>;
  automations: {
    press_1: DtmfAutomationDraft;
    press_2: DtmfAutomationDraft;
  };
};

const STATUS_COLORS: Record<string, string> = {
  draft: 'bg-slate-100 text-slate-600',
  ready: 'bg-blue-100 text-blue-700',
  running: 'bg-green-100 text-green-700',
  paused: 'bg-amber-100 text-amber-700',
  completed: 'bg-purple-100 text-purple-700',
  archived: 'bg-slate-100 text-slate-400',
};

export default function CampaignsPage() {
  const qc = useQueryClient();
  const [clientId, setClientId] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editCampaign, setEditCampaign] = useState<Campaign | null>(null);
  const [testCallCampaign, setTestCallCampaign] = useState<Campaign | null>(null);
  const [progressCampaign, setProgressCampaign] = useState<(Campaign & { _count: { contacts: number } }) | null>(null);
  const [previewAudioUrl, setPreviewAudioUrl] = useState('');
  const [contactImportCampaign, setContactImportCampaign] = useState<Campaign | null>(null);

  const { data: clientsData } = useQuery<ClientsResponse>({
    queryKey: ['clients'],
    queryFn: () => api.get('/clients').then((r) => r.data),
  });

  const { data, isLoading } = useQuery<CampaignsResponse>({
    queryKey: ['campaigns', clientId],
    queryFn: () => api.get('/campaigns', { params: clientId ? { clientId } : {} }).then((r) => r.data),
  });

  const create = useMutation({
    mutationFn: async (payload: CampaignFormSubmit) => {
      const response = await api.post('/campaigns', payload.body);
      const campaignId = String(response.data?.campaign?.id ?? '');
      if (campaignId) {
        await syncDtmfAutomations(campaignId, payload.automations);
      }
      return response;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['campaigns'] }); setShowCreate(false); },
  });

  const update = useMutation({
    mutationFn: async ({ id, payload }: { id: string; payload: CampaignFormSubmit }) => {
      const response = await api.patch(`/campaigns/${id}`, payload.body);
      await syncDtmfAutomations(id, payload.automations);
      return response;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['campaigns'] }); setEditCampaign(null); },
  });

  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: 'start' | 'pause' | 'stop' }) =>
      api.post(`/campaigns/${id}/${act}`),
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      if (vars.act === 'start') {
        const campaign = data?.campaigns.find((c) => c.id === vars.id) ?? null;
        setProgressCampaign(campaign);
      }
    },
  });

  const testCall = useMutation({
    mutationFn: ({ id, phone }: { id: string; phone: string }) =>
      api.post(`/campaigns/${id}/test-call`, { phone }),
    onSuccess: (data) => {
      alert(
        `Test call placed!\n` +
        `Call attempt: ${data.data.callAttemptId}\n` +
        `Provider: ${data.data.provider}\n` +
        `Caller ID used: ${data.data.callerIdUsed}\n` +
        `Provider call ID: ${data.data.providerCallId ?? 'n/a'}`,
      );
      setTestCallCampaign(null);
    },
    onError: (e: unknown) => {
      const err = e as { response?: { data?: { error?: string; details?: { hint?: string } } } };
      const hint = err.response?.data?.details?.hint;
      alert(`Error: ${err.response?.data?.error ?? 'failed'}${hint ? `\n${hint}` : ''}`);
    },
  });

  const upload = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const form = new FormData();
      form.append('file', file);
      return api.post(`/contacts/upload/${id}`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    },
    onSuccess: (data) => {
      const { inserted, suppressed, invalid, total } = data.data;
      alert(`Upload complete!\nTotal rows: ${total}\nInserted: ${inserted}\nSuppressed: ${suppressed}\nInvalid: ${invalid}`);
      qc.invalidateQueries({ queryKey: ['campaigns'] });
      setContactImportCampaign(null);
    },
    onError: (e: unknown) => {
      const err = e as { response?: { data?: { error?: string } } };
      alert(`Upload error: ${err.response?.data?.error ?? 'failed'}`);
    },
  });

  function uploadCsvText(campaignId: string, csvText: string): void {
    const text = csvText.trim();
    if (!text) {
      alert('Paste CSV content first.');
      return;
    }
    const file = new File([text], `manual-contacts-${Date.now()}.csv`, { type: 'text/csv' });
    upload.mutate({ id: campaignId, file });
  }

  async function playCampaignAudio(campaignId: string) {
    const res = await api.get(`/campaigns/${campaignId}/script-audio`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    setPreviewAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return url;
    });
  }

  async function syncDtmfAutomations(
    campaignId: string,
    automations: CampaignFormSubmit['automations'],
  ): Promise<void> {
    const existing = await api.get('/automations', { params: { campaignId } });
    const rules = (existing.data?.rules ?? []) as AutomationRule[];
    const managed = rules.filter((rule) => rule.trigger === 'press_1' || rule.trigger === 'press_2');
    await Promise.all(managed.map((rule) => api.delete(`/automations/${rule.id}`)));

    const entries: Array<{ trigger: 'press_1' | 'press_2'; draft: DtmfAutomationDraft }> = [
      { trigger: 'press_1', draft: automations.press_1 },
      { trigger: 'press_2', draft: automations.press_2 },
    ];
    for (const { trigger, draft } of entries) {
      if (!draft.enabled) continue;
      const value = draft.textOrUrl.trim();
      if (draft.actionType !== 'save_response' && !value) continue;
      await api.post('/automations', {
        campaignId,
        trigger,
        actionType: draft.actionType,
        config:
          draft.actionType === 'webhook'
            ? { url: value }
            : draft.actionType === 'save_response'
              ? { label: value || `Saved ${trigger}` }
              : { text: value, templateName: value },
        enabled: true,
      });
    }
  }

  const clients = clientsData?.clients ?? [];

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Campaigns</h1>
        <div className="flex items-center gap-3">
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          >
            <option value="">All clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button
            onClick={() => setShowCreate(true)}
            className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600"
          >
            + New campaign
          </button>
        </div>
      </div>

      {previewAudioUrl && (
        <div className="flex items-center gap-3 rounded-lg border border-brand-500 bg-brand-50 px-4 py-3">
          <span className="text-sm font-medium text-brand-700">Script audio</span>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio src={previewAudioUrl} controls autoPlay className="flex-1" />
          <button
            onClick={() => {
              URL.revokeObjectURL(previewAudioUrl);
              setPreviewAudioUrl('');
            }}
            className="text-sm text-brand-600 hover:underline"
          >
            Close
          </button>
        </div>
      )}

      {isLoading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <div className="space-y-3">
          {data?.campaigns.length === 0 && (
            <p className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-slate-400">
              No campaigns yet.
            </p>
          )}
          {data?.campaigns.map((c) => {
            const client = clients.find((cl) => cl.id === c.clientId);
            return (
              <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-slate-900">{c.name}</h2>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_COLORS[c.status]}`}>
                        {c.status}
                      </span>
                      {c.audioUrl ? (
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                          AI voice ready
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                          Voice not generated
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-4 text-sm text-slate-500">
                      {client && <span>{client.name}</span>}
                      <span>{c._count.contacts} contacts</span>
                      <span>concurrency {c.concurrency}</span>
                      <span>provider {c.telephonyProvider}</span>
                      {c.language && <span>{c.language}</span>}
                      {c.ttsSettings && typeof c.ttsSettings === 'object' && 'tone' in c.ttsSettings && (
                        <span>{String((c.ttsSettings as TtsSettings).tone)} voice</span>
                      )}
                    </div>
                    {c.scriptText && (
                      <p className="mt-2 line-clamp-1 text-sm text-slate-600">{c.scriptText}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {c.audioUrl && (
                      <button
                        onClick={() => playCampaignAudio(c.id)}
                        className="rounded border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-50"
                      >
                        Listen to script
                      </button>
                    )}
                    <button
                      onClick={() => setEditCampaign(c)}
                      className="rounded border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => setContactImportCampaign(c)}
                      disabled={upload.isPending}
                      className="rounded border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-50"
                    >
                      Upload contacts
                    </button>
                    <button
                      onClick={() => setTestCallCampaign(c)}
                      className="rounded border border-slate-200 px-3 py-1.5 text-xs hover:bg-slate-50"
                    >
                      Test call
                    </button>
                    {c.status === 'draft' || c.status === 'ready' || c.status === 'paused' ? (
                      <button
                        onClick={() => action.mutate({ id: c.id, act: 'start' })}
                        disabled={action.isPending}
                        className="rounded bg-green-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-600 disabled:opacity-50"
                      >
                        Start
                      </button>
                    ) : null}
                    {c.status === 'running' ? (
                      <>
                        <button
                          onClick={() => action.mutate({ id: c.id, act: 'pause' })}
                          disabled={action.isPending}
                          className="rounded bg-amber-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-50"
                        >
                          Pause
                        </button>
                        <button
                          onClick={() => { if (confirm('Stop this campaign?')) action.mutate({ id: c.id, act: 'stop' }); }}
                          disabled={action.isPending}
                          className="rounded bg-red-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-600 disabled:opacity-50"
                        >
                          Stop
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <CampaignFormModal
          title="New campaign"
          clients={clients}
          submitLabel="Create campaign"
          onClose={() => setShowCreate(false)}
          onSubmit={async (payload) => create.mutateAsync(payload)}
          loading={create.isPending}
          error={create.error ? String((create.error as { response?: { data?: { error?: string } } }).response?.data?.error ?? create.error) : ''}
          requireDraftAudio
        />
      )}

      {editCampaign && (
        <CampaignFormModal
          title="Edit campaign"
          clients={clients}
          initial={editCampaign}
          submitLabel="Save changes"
          onClose={() => setEditCampaign(null)}
          onSubmit={async (payload) => update.mutateAsync({ id: editCampaign.id, payload })}
          loading={update.isPending}
          error={update.error ? String((update.error as { response?: { data?: { error?: string } } }).response?.data?.error ?? update.error) : ''}
        />
      )}

      {testCallCampaign && (
        <TestCallModal
          campaign={testCallCampaign}
          onClose={() => setTestCallCampaign(null)}
          onSubmit={(phone) => testCall.mutate({ id: testCallCampaign.id, phone })}
          loading={testCall.isPending}
        />
      )}

      {contactImportCampaign && (
        <ContactImportModal
          campaign={contactImportCampaign}
          loading={upload.isPending}
          onClose={() => setContactImportCampaign(null)}
          onSubmitFile={(file) => upload.mutate({ id: contactImportCampaign.id, file })}
          onSubmitCsv={(text) => uploadCsvText(contactImportCampaign.id, text)}
        />
      )}

      {progressCampaign && (
        <CampaignProgressModal
          campaign={progressCampaign}
          onClose={() => setProgressCampaign(null)}
        />
      )}
    </main>
  );
}

function CampaignFormModal({
  title,
  clients,
  initial,
  onClose,
  onSubmit,
  loading,
  error,
  submitLabel,
  requireDraftAudio,
}: {
  title: string;
  clients: Client[];
  initial?: Campaign;
  onClose: () => void;
  onSubmit: (payload: CampaignFormSubmit) => Promise<unknown>;
  loading: boolean;
  error: string;
  submitLabel: string;
  requireDraftAudio?: boolean;
}) {
  const isEdit = Boolean(initial);
  const [f, setF] = useState({
    clientId: initial?.clientId ?? clients[0]?.id ?? '',
    name: initial?.name ?? '',
    purpose: initial?.purpose ?? '',
    callMode: (initial?.callMode ?? 'recorded_ivr') as 'recorded_ivr' | 'live_ai',
    scriptText: initial?.scriptText ?? '',
    aiSystemPrompt: initial?.aiSystemPrompt ?? '',
    aiMaxDurationSec: String(initial?.aiMaxDurationSec ?? 300),
    aiEndPhrase: initial?.aiEndPhrase ?? 'धन्यवाद',
    language: initial?.language ?? 'hi-IN',
    telephonyProvider: (initial?.telephonyProvider ?? clients[0]?.telephonyProvider ?? 'plivo') as 'plivo' | 'twilio',
    concurrency: String(initial?.concurrency ?? 10),
    record: initial?.record ?? true,
    amd: initial?.amd ?? false,
  });
  const [draftAudioId, setDraftAudioId] = useState('');
  const [followUpDrafts, setFollowUpDrafts] = useState({
    press1: '',
    press2: '',
  });
  const [tts, setTts] = useState<TtsSettings>(() => parseCampaignTts(initial));
  const [voiceReady, setVoiceReady] = useState(Boolean(initial?.audioUrl));
  const [followUpScripts, setFollowUpScripts] = useState(() => parseFollowUpScripts(initial));
  const [followUpReady, setFollowUpReady] = useState(() => ({
    press1: Boolean(parseFollowUpAudioUrl(initial, 'press_1')),
    press2: Boolean(parseFollowUpAudioUrl(initial, 'press_2')),
  }));
  const [dtmfEnabled, setDtmfEnabled] = useState(() => parseEnabledDigits(initial));
  const [automationByDigit, setAutomationByDigit] = useState<{
    press_1: DtmfAutomationDraft;
    press_2: DtmfAutomationDraft;
  }>({
    press_1: { enabled: false, actionType: 'webhook', textOrUrl: '' },
    press_2: { enabled: false, actionType: 'webhook', textOrUrl: '' },
  });

  const { data: existingRules } = useQuery<AutomationRulesResponse>({
    queryKey: ['automation-rules-form', initial?.id],
    queryFn: () => api.get('/automations', { params: { campaignId: initial?.id } }).then((r) => r.data),
    enabled: Boolean(initial?.id),
  });

  useEffect(() => {
    if (!existingRules?.rules) return;
    const press1 = existingRules.rules.find((r) => r.trigger === 'press_1' && r.enabled);
    const press2 = existingRules.rules.find((r) => r.trigger === 'press_2' && r.enabled);
    setAutomationByDigit({
      press_1: {
        enabled: Boolean(press1),
        actionType: normalizeActionType(press1?.actionType),
        textOrUrl: extractAutomationValue(press1?.config),
      },
      press_2: {
        enabled: Boolean(press2),
        actionType: normalizeActionType(press2?.actionType),
        textOrUrl: extractAutomationValue(press2?.config),
      },
    });
  }, [existingRules]);

  const selectedClient = clients.find((c) => c.id === f.clientId);
  const allowedProvider = (selectedClient?.telephonyProvider ?? 'plivo') as 'plivo' | 'twilio';

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (f.callMode === 'recorded_ivr' && requireDraftAudio && !isEdit && !draftAudioId) {
      alert('Generate and listen to the script voice before creating the campaign.');
      return;
    }
    if (f.callMode === 'recorded_ivr' && !f.scriptText.trim()) {
      alert('Enter a call script.');
      return;
    }
    if (f.callMode === 'live_ai' && !f.aiSystemPrompt.trim()) {
      alert('Enter an AI system prompt for live conversation mode.');
      return;
    }
    const dtmfFollowUpMessages: Record<string, unknown> = {};
    if (f.callMode === 'recorded_ivr' && dtmfEnabled.press1) {
      dtmfFollowUpMessages.press_1 = {
        scriptText: followUpScripts.press1 || undefined,
        audioUrl: parseFollowUpAudioUrl(initial, 'press_1') || undefined,
      };
    }
    if (f.callMode === 'recorded_ivr' && dtmfEnabled.press2) {
      dtmfFollowUpMessages.press_2 = {
        scriptText: followUpScripts.press2 || undefined,
        audioUrl: parseFollowUpAudioUrl(initial, 'press_2') || undefined,
      };
    }

    const body: Record<string, unknown> = {
      name: f.name,
      purpose: f.purpose || undefined,
      callMode: f.callMode,
      scriptText: f.scriptText,
      aiSystemPrompt: f.aiSystemPrompt || undefined,
      aiMaxDurationSec: parseInt(f.aiMaxDurationSec, 10),
      aiEndPhrase: f.aiEndPhrase || undefined,
      language: f.language,
      telephonyProvider: f.telephonyProvider,
      concurrency: parseInt(f.concurrency, 10),
      record: f.record,
      amd: f.amd,
      ttsSettings: tts,
      dtmfFollowUpMessages: f.callMode === 'recorded_ivr' ? dtmfFollowUpMessages : {},
    };
    if (!isEdit) {
      body.clientId = f.clientId;
      if (draftAudioId) body.draftAudioId = draftAudioId;
      if (dtmfEnabled.press1 && followUpDrafts.press1) body.press1DraftAudioId = followUpDrafts.press1;
      if (dtmfEnabled.press2 && followUpDrafts.press2) body.press2DraftAudioId = followUpDrafts.press2;
    }
    await onSubmit({
      body,
      automations:
        f.callMode === 'recorded_ivr'
          ? automationByDigit
          : {
              press_1: { enabled: false, actionType: 'webhook', textOrUrl: '' },
              press_2: { enabled: false, actionType: 'webhook', textOrUrl: '' },
            },
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/30 p-4">
      <div className="mx-auto flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-slate-500">Configure call mode, DTMF behavior, voice prompts, and automations in one place.</p>
        </div>
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5">
          <div className="grid gap-5 lg:grid-cols-2">
          {!isEdit && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Client *</label>
              <select
                value={f.clientId}
                onChange={(e) => {
                  const nextClientId = e.target.value;
                  const nextClient = clients.find((c) => c.id === nextClientId);
                  setF({
                    ...f,
                    clientId: nextClientId,
                    telephonyProvider: (nextClient?.telephonyProvider ?? 'plivo') as 'plivo' | 'twilio',
                  });
                }}
                required
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          )}
          {!isEdit && (
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Telephony provider *</label>
              <select
                value={f.telephonyProvider}
                onChange={(e) => setF({ ...f, telephonyProvider: e.target.value as 'plivo' | 'twilio' })}
                className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value={allowedProvider}>{allowedProvider}</option>
              </select>
            </div>
          )}
          <CField label="Name *" value={f.name} onChange={(v) => setF({ ...f, name: v })} required />
          <CField label="Purpose" value={f.purpose} onChange={(v) => setF({ ...f, purpose: v })} />
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Call mode</label>
            <select
              value={f.callMode}
              onChange={(e) => setF({ ...f, callMode: e.target.value as 'recorded_ivr' | 'live_ai' })}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="recorded_ivr">Recorded IVR (DTMF 1/2)</option>
              <option value="live_ai">Live AI conversation</option>
            </select>
          </div>
          <div className="space-y-3">
            <label className="mb-1 block text-sm font-medium text-slate-700">Call script (English or Hindi) *</label>
            <textarea
              value={f.scriptText}
              onChange={(e) => {
                setF({ ...f, scriptText: e.target.value });
                setVoiceReady(false);
                setDraftAudioId('');
              }}
              rows={4}
              required={f.callMode === 'recorded_ivr'}
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
              placeholder="नमस्ते, मैं ABC Realty से बोल रहा हूँ…"
            />
            {f.callMode === 'recorded_ivr' && (
            <VoiceSettingsPanel
              tts={tts}
              onChange={(next) => {
                setTts(next);
                setVoiceReady(false);
                setDraftAudioId('');
              }}
            />
            )}
            {f.callMode === 'recorded_ivr' && (
            <ScriptVoicePanel
              title="Main prompt voice"
              scriptText={f.scriptText}
              language={f.language}
              tts={tts}
              kind="main"
              campaignId={isEdit ? initial?.id : undefined}
              draftId={draftAudioId}
              onDraftId={setDraftAudioId}
              onVoiceReady={() => setVoiceReady(true)}
              hasVoice={voiceReady}
            />
            )}
            {f.callMode === 'recorded_ivr' && (
            <div className="space-y-3 rounded border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-medium text-slate-700">DTMF options (dynamic)</p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dtmfEnabled.press1}
                  onChange={(e) => setDtmfEnabled((prev) => ({ ...prev, press1: e.target.checked }))}
                />
                Enable key press 1
              </label>
              {dtmfEnabled.press1 && (
              <div className="space-y-2 rounded border border-slate-200 bg-white p-3">
                <label className="mb-1 block text-xs text-slate-600">Message after pressing 1</label>
                <textarea
                  value={followUpScripts.press1}
                  onChange={(e) => {
                    setFollowUpScripts((prev) => ({ ...prev, press1: e.target.value }));
                    setFollowUpReady((prev) => ({ ...prev, press1: false }));
                    setFollowUpDrafts((prev) => ({ ...prev, press1: '' }));
                  }}
                  rows={3}
                  className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                  placeholder="धन्यवाद, आपने विकल्प 1 चुना..."
                />
                <ScriptVoicePanel
                  title="Follow-up 1 voice"
                  scriptText={followUpScripts.press1}
                  language={f.language}
                  tts={tts}
                  kind="press_1"
                  campaignId={isEdit ? initial?.id : undefined}
                  draftId={followUpDrafts.press1}
                  onDraftId={(id) => setFollowUpDrafts((prev) => ({ ...prev, press1: id }))}
                  onVoiceReady={() => setFollowUpReady((prev) => ({ ...prev, press1: true }))}
                  hasVoice={followUpReady.press1}
                />
                <DtmfAutomationEditor
                  title="Automation after pressing 1"
                  value={automationByDigit.press_1}
                  onChange={(next) => setAutomationByDigit((prev) => ({ ...prev, press_1: next }))}
                />
              </div>
              )}
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dtmfEnabled.press2}
                  onChange={(e) => setDtmfEnabled((prev) => ({ ...prev, press2: e.target.checked }))}
                />
                Enable key press 2
              </label>
              {dtmfEnabled.press2 && (
              <div className="space-y-2 rounded border border-slate-200 bg-white p-3">
                <label className="mb-1 block text-xs text-slate-600">Message after pressing 2</label>
                <textarea
                  value={followUpScripts.press2}
                  onChange={(e) => {
                    setFollowUpScripts((prev) => ({ ...prev, press2: e.target.value }));
                    setFollowUpReady((prev) => ({ ...prev, press2: false }));
                    setFollowUpDrafts((prev) => ({ ...prev, press2: '' }));
                  }}
                  rows={3}
                  className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                  placeholder="धन्यवाद, आपने विकल्प 2 चुना..."
                />
                <ScriptVoicePanel
                  title="Follow-up 2 voice"
                  scriptText={followUpScripts.press2}
                  language={f.language}
                  tts={tts}
                  kind="press_2"
                  campaignId={isEdit ? initial?.id : undefined}
                  draftId={followUpDrafts.press2}
                  onDraftId={(id) => setFollowUpDrafts((prev) => ({ ...prev, press2: id }))}
                  onVoiceReady={() => setFollowUpReady((prev) => ({ ...prev, press2: true }))}
                  hasVoice={followUpReady.press2}
                />
                <DtmfAutomationEditor
                  title="Automation after pressing 2"
                  value={automationByDigit.press_2}
                  onChange={(next) => setAutomationByDigit((prev) => ({ ...prev, press_2: next }))}
                />
              </div>
              )}
            </div>
            )}
            {f.callMode === 'live_ai' && (
              <div className="space-y-3 rounded border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs font-medium text-slate-700">Live AI settings</p>
                <div>
                  <label className="mb-1 block text-xs text-slate-600">System prompt</label>
                  <textarea
                    value={f.aiSystemPrompt}
                    onChange={(e) => setF({ ...f, aiSystemPrompt: e.target.value })}
                    rows={4}
                    className="w-full rounded border border-slate-300 px-3 py-2 text-sm"
                    placeholder="You are a polite Hindi/English outbound assistant..."
                  />
                </div>
                <CField
                  label="Max duration (seconds)"
                  type="number"
                  value={f.aiMaxDurationSec}
                  onChange={(v) => setF({ ...f, aiMaxDurationSec: v })}
                />
                <CField
                  label="End phrase"
                  value={f.aiEndPhrase}
                  onChange={(v) => setF({ ...f, aiEndPhrase: v })}
                />
              </div>
            )}
          </div>
          <div className="space-y-3">
          <CField label="Language" value={f.language} onChange={(v) => setF({ ...f, language: v })} placeholder="hi-IN" />
          <CField label="Concurrency" type="number" value={f.concurrency} onChange={(v) => setF({ ...f, concurrency: v })} />
          <div className="flex gap-6">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.record} onChange={(e) => setF({ ...f, record: e.target.checked })} />
              Record calls
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.amd} onChange={(e) => setF({ ...f, amd: e.target.checked })} />
              AMD
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Outbound calls play OpenAI-generated audio (not carrier TTS). Set <code className="text-xs">OPENAI_API_KEY</code> in the API env and use HTTPS <code className="text-xs">PUBLIC_BASE_URL</code> (ngrok) for live calls.
          </p>
          {isEdit && initial?.id && (
            <CampaignHistoryPanel campaignId={initial.id} />
          )}
          </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="sticky bottom-0 mt-4 flex justify-end gap-2 border-t border-slate-200 bg-white pt-4">
            <button type="button" onClick={onClose} className="rounded border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={loading} className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50">
              {loading ? 'Saving…' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function parseCampaignTts(campaign?: Campaign): TtsSettings {
  const raw = campaign?.ttsSettings;
  if (raw && typeof raw === 'object' && 'voice' in raw) {
    return { ...DEFAULT_TTS_SETTINGS, ...(raw as TtsSettings) };
  }
  return { ...DEFAULT_TTS_SETTINGS };
}

function parseFollowUpScripts(campaign?: Campaign): { press1: string; press2: string } {
  const raw = campaign?.dtmfFollowUpMessages;
  if (!raw || typeof raw !== 'object') return { press1: '', press2: '' };
  const messages = raw as Record<string, { scriptText?: string }>;
  return {
    press1: messages.press_1?.scriptText ?? '',
    press2: messages.press_2?.scriptText ?? '',
  };
}

function parseFollowUpAudioUrl(
  campaign: Campaign | undefined,
  key: 'press_1' | 'press_2',
): string | undefined {
  const raw = campaign?.dtmfFollowUpMessages;
  if (!raw || typeof raw !== 'object') return undefined;
  const messages = raw as Record<string, { audioUrl?: string }>;
  return messages[key]?.audioUrl;
}

function parseEnabledDigits(campaign?: Campaign): { press1: boolean; press2: boolean } {
  const raw = campaign?.dtmfFollowUpMessages;
  if (!raw || typeof raw !== 'object') return { press1: false, press2: false };
  const value = raw as Record<string, unknown>;
  return {
    press1: Object.prototype.hasOwnProperty.call(value, 'press_1'),
    press2: Object.prototype.hasOwnProperty.call(value, 'press_2'),
  };
}

function normalizeActionType(actionType: string | undefined): DtmfAutomationDraft['actionType'] {
  if (actionType === 'sms' || actionType === 'whatsapp' || actionType === 'save_response') return actionType;
  return 'webhook';
}

function extractAutomationValue(config: unknown): string {
  if (!config || typeof config !== 'object') return '';
  const value = config as Record<string, unknown>;
  return String(value.url ?? value.text ?? value.templateName ?? '');
}

function VoiceSettingsPanel({
  tts,
  onChange,
}: {
  tts: TtsSettings;
  onChange: (next: TtsSettings) => void;
}) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const speedPct = Math.round(tts.speed * 100);

  return (
    <div className="space-y-3 rounded border border-slate-200 bg-white p-3">
      <p className="text-xs font-medium text-slate-700">Voice style (OpenAI)</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-slate-600">Voice</label>
          <select
            value={tts.voice}
            onChange={(e) => onChange({ ...tts, voice: e.target.value as TtsSettings['voice'] })}
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          >
            {OPENAI_TTS_VOICES.map((v) => (
              <option key={v.id} value={v.id}>{v.label}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-400">
            {OPENAI_TTS_VOICES.find((v) => v.id === tts.voice)?.hint}
          </p>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-600">Tone</label>
          <select
            value={tts.tone}
            onChange={(e) => onChange({ ...tts, tone: e.target.value as TtsSettings['tone'] })}
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
          >
            {TTS_TONE_PRESETS.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-slate-400">
            {TTS_TONE_PRESETS.find((t) => t.id === tts.tone)?.hint}
          </p>
        </div>
      </div>
      <div>
        <label className="mb-1 flex justify-between text-xs text-slate-600">
          <span>Speed</span>
          <span>{speedPct}%</span>
        </label>
        <input
          type="range"
          min={85}
          max={140}
          step={5}
          value={speedPct}
          onChange={(e) => onChange({ ...tts, speed: Number(e.target.value) / 100 })}
          className="w-full"
        />
        <div className="mt-1 flex justify-between text-xs text-slate-400">
          <span>Slower</span>
          <span>Faster</span>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="text-xs text-brand-600 hover:underline"
      >
        {showAdvanced ? 'Hide' : 'Show'} advanced instructions
      </button>
      {showAdvanced && (
        <textarea
          value={tts.instructions ?? ''}
          onChange={(e) => onChange({ ...tts, instructions: e.target.value })}
          rows={2}
          placeholder="e.g. Sound like a cheerful property consultant in Mumbai"
          className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
        />
      )}
    </div>
  );
}

function ScriptVoicePanel({
  title,
  scriptText,
  language,
  tts,
  kind,
  campaignId,
  draftId,
  onDraftId,
  onVoiceReady,
  hasVoice,
}: {
  title: string;
  scriptText: string;
  language: string;
  tts: TtsSettings;
  kind: 'main' | 'press_1' | 'press_2' | 'no_response' | 'invalid';
  campaignId?: string;
  draftId: string;
  onDraftId: (id: string) => void;
  onVoiceReady: () => void;
  hasVoice: boolean;
}) {
  const [audioUrl, setAudioUrl] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const audioRef = useRef<HTMLAudioElement>(null);

  const synthesize = useMutation({
    mutationFn: async () => {
      const res = await api.post('/campaigns/synthesize-script', {
        scriptText,
        language,
        kind,
        campaignId,
        draftId: draftId || undefined,
        ttsSettings: tts,
      });
      return res.data as { draftId: string; playbackUrl: string };
    },
    onSuccess: async (data) => {
      setVoiceError('');
      if (data.draftId) onDraftId(data.draftId);
      onVoiceReady();
      const kindPath =
        kind === 'main' ? 'script-audio' :
        kind === 'press_1' ? 'press-1-audio' :
        kind === 'press_2' ? 'press-2-audio' :
        kind === 'no_response' ? 'no-response-audio' :
        'invalid-audio';
      const path = campaignId
        ? `/campaigns/${campaignId}/${kindPath}`
        : `/campaigns/draft/${data.draftId || draftId}/${kindPath}`;
      const blobRes = await api.get(path, { responseType: 'blob' });
      const url = URL.createObjectURL(blobRes.data);
      setAudioUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setTimeout(() => audioRef.current?.play().catch(() => undefined), 100);
    },
    onError: (e: unknown) => {
      const err = e as {
        response?: { data?: { error?: string; message?: string; details?: { hint?: string } } };
      };
      const code = err.response?.data?.error;
      const hint = err.response?.data?.details?.hint;
      setVoiceError(
        hint ?? code ?? err.response?.data?.message ?? 'Voice generation failed',
      );
    },
  });

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  const trimmed = scriptText.trim();

  return (
    <div className="mt-2 space-y-2 rounded border border-slate-100 bg-slate-50 p-3">
      <p className="text-xs font-medium text-slate-700">{title}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!trimmed || synthesize.isPending}
          onClick={() => synthesize.mutate()}
          className="rounded bg-brand-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-600 disabled:opacity-50"
        >
          {synthesize.isPending ? 'Generating…' : hasVoice ? 'Regenerate & play' : 'Generate & play'}
        </button>
        {hasVoice && (
          <span className="text-xs text-emerald-700">Voice ready for calls</span>
        )}
      </div>
      {voiceError && <p className="text-xs text-red-600">{voiceError}</p>}
      {audioUrl && (
        /* eslint-disable-next-line jsx-a11y/media-has-caption */
        <audio ref={audioRef} src={audioUrl} controls className="w-full" />
      )}
    </div>
  );
}

function DtmfAutomationEditor({
  title,
  value,
  onChange,
}: {
  title: string;
  value: DtmfAutomationDraft;
  onChange: (next: DtmfAutomationDraft) => void;
}) {
  return (
    <div className="space-y-2 rounded border border-slate-200 p-3">
      <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
        />
        {title}
      </label>
      {value.enabled && (
        <div className="grid gap-2 sm:grid-cols-3">
          <select
            value={value.actionType}
            onChange={(e) =>
              onChange({ ...value, actionType: e.target.value as DtmfAutomationDraft['actionType'] })
            }
            className="rounded border border-slate-300 px-2 py-1.5 text-xs"
          >
            <option value="webhook">Webhook</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="sms">SMS</option>
            <option value="save_response">Save response only</option>
          </select>
          <input
            value={value.textOrUrl}
            onChange={(e) => onChange({ ...value, textOrUrl: e.target.value })}
            disabled={value.actionType === 'save_response'}
            className="rounded border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
            placeholder={
              value.actionType === 'save_response'
                ? 'No external send. Response is saved in campaign history.'
                : value.actionType === 'webhook'
                  ? 'https://example.com/hook'
                  : 'Template/Text'
            }
          />
        </div>
      )}
    </div>
  );
}

function CampaignHistoryPanel({ campaignId }: { campaignId: string }) {
  const { data, isLoading, refetch } = useQuery<CallHistoryResponse>({
    queryKey: ['campaign-history', campaignId],
    queryFn: () =>
      api
        .get('/calls', { params: { campaignId, limit: 100 } })
        .then((r) => r.data as CallHistoryResponse),
  });

  return (
    <div className="space-y-3 rounded border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-slate-700">Campaign history (calls + responses)</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>
      {isLoading ? (
        <p className="text-xs text-slate-500">Loading history…</p>
      ) : (
        <div className="max-h-80 overflow-auto rounded border border-slate-200 bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="px-2 py-2">Number</th>
                <th className="px-2 py-2">Status</th>
                <th className="px-2 py-2">DTMF</th>
                <th className="px-2 py-2">Events</th>
                <th className="px-2 py-2">Saved response / automation</th>
              </tr>
            </thead>
            <tbody>
              {(data?.items ?? []).map((item) => {
                const saveResponse = (item.triggers ?? []).find(
                  (t) => t.automationRule?.actionType === 'save_response',
                );
                return (
                  <tr key={item.id} className="border-t border-slate-200 align-top">
                    <td className="px-2 py-2">
                      <div>{item.contact?.phoneE164 ?? '-'}</div>
                      <div className="text-slate-400">{item.contact?.name ?? ''}</div>
                    </td>
                    <td className="px-2 py-2">
                      <div>{item.status}</div>
                      <div className="text-slate-400">{formatWhen(item.createdAt)}</div>
                    </td>
                    <td className="px-2 py-2">{item.dtmfKey}</td>
                    <td className="px-2 py-2">
                      {(item.events ?? []).map((e) => e.kind).join(', ') || '-'}
                    </td>
                    <td className="px-2 py-2">
                      {saveResponse?.response ? (
                        <code className="break-all text-[11px]">{JSON.stringify(saveResponse.response)}</code>
                      ) : (
                        (item.triggers ?? [])
                          .map((t) => `${t.automationRule?.trigger}:${t.automationRule?.actionType}:${t.status}`)
                          .join(' | ') || '-'
                      )}
                    </td>
                  </tr>
                );
              })}
              {(!data?.items || data.items.length === 0) && (
                <tr>
                  <td colSpan={5} className="px-2 py-3 text-center text-slate-400">
                    No calls logged yet for this campaign.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function formatWhen(value: string | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString();
}

function AutomationRulesEditor({ campaignId }: { campaignId: string }) {
  const qc = useQueryClient();
  const [draft, setDraft] = useState({
    trigger: 'press_1' as AutomationRule['trigger'],
    actionType: 'webhook' as AutomationRule['actionType'],
    textOrUrl: '',
  });

  const { data } = useQuery<AutomationRulesResponse>({
    queryKey: ['automation-rules', campaignId],
    queryFn: () => api.get('/automations', { params: { campaignId } }).then((r) => r.data),
  });

  const create = useMutation({
    mutationFn: () =>
      api.post('/automations', {
        campaignId,
        trigger: draft.trigger,
        actionType: draft.actionType,
        config:
          draft.actionType === 'webhook'
            ? { url: draft.textOrUrl }
            : { text: draft.textOrUrl, templateName: draft.textOrUrl },
        enabled: true,
      }),
    onSuccess: () => {
      setDraft((prev) => ({ ...prev, textOrUrl: '' }));
      qc.invalidateQueries({ queryKey: ['automation-rules', campaignId] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/automations/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automation-rules', campaignId] }),
  });

  return (
    <div className="space-y-2 rounded border border-slate-200 p-3">
      <p className="text-xs font-medium text-slate-700">After-call automation rules</p>
      <div className="grid gap-2 sm:grid-cols-3">
        <select
          value={draft.trigger}
          onChange={(e) => setDraft((prev) => ({ ...prev, trigger: e.target.value as AutomationRule['trigger'] }))}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
        >
          <option value="press_1">press_1</option>
          <option value="press_2">press_2</option>
          <option value="no_response">no_response</option>
          <option value="failed">failed</option>
          <option value="answered">answered</option>
        </select>
        <select
          value={draft.actionType}
          onChange={(e) => setDraft((prev) => ({ ...prev, actionType: e.target.value as AutomationRule['actionType'] }))}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
        >
          <option value="webhook">webhook</option>
          <option value="sms">sms</option>
          <option value="whatsapp">whatsapp</option>
        </select>
        <input
          value={draft.textOrUrl}
          onChange={(e) => setDraft((prev) => ({ ...prev, textOrUrl: e.target.value }))}
          placeholder={draft.actionType === 'webhook' ? 'Webhook URL' : 'Template/Text'}
          className="rounded border border-slate-300 px-2 py-1.5 text-xs"
        />
      </div>
      <button
        type="button"
        disabled={create.isPending || !draft.textOrUrl}
        onClick={() => create.mutate()}
        className="rounded bg-slate-800 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
      >
        {create.isPending ? 'Adding…' : 'Add rule'}
      </button>
      <div className="space-y-1">
        {(data?.rules ?? []).map((rule) => (
          <div key={rule.id} className="flex items-center justify-between rounded border border-slate-200 px-2 py-1 text-xs">
            <span>
              {rule.trigger} → {rule.actionType}
            </span>
            <button
              type="button"
              onClick={() => remove.mutate(rule.id)}
              className="text-red-600 hover:underline"
            >
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function CField({ label, value, onChange, required, type = 'text', placeholder }: {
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

function TestCallModal({ campaign, onClose, onSubmit, loading }: {
  campaign: Campaign; onClose: () => void;
  onSubmit: (phone: string) => void; loading: boolean;
}) {
  const [phone, setPhone] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-1 text-lg font-semibold">Test call</h2>
        <p className="mb-1 text-sm text-slate-500">{campaign.name}</p>
        <p className="mb-1 text-xs text-slate-500">Provider: {campaign.telephonyProvider}</p>
        {!campaign.audioUrl && (
          <p className="mb-3 text-xs text-amber-700">Generate script voice before testing (Edit campaign).</p>
        )}
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(phone); }} className="space-y-3">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">Phone number</label>
            <input
              type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
              placeholder="+91XXXXXXXXXX or 9XXXXXXXXX"
              required
              className="w-full rounded border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50">Cancel</button>
            <button type="submit" disabled={loading || !campaign.audioUrl} className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50">
              {loading ? 'Placing call…' : 'Call now'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ContactImportModal({
  campaign,
  loading,
  onClose,
  onSubmitFile,
  onSubmitCsv,
}: {
  campaign: Campaign;
  loading: boolean;
  onClose: () => void;
  onSubmitFile: (file: File) => void;
  onSubmitCsv: (text: string) => void;
}) {
  const [mode, setMode] = useState<'file' | 'manual'>('file');
  const [csvText, setCsvText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-2xl rounded-lg bg-white p-6 shadow-xl">
        <h2 className="mb-1 text-lg font-semibold">Import contacts</h2>
        <p className="mb-4 text-sm text-slate-500">{campaign.name}</p>

        <div className="mb-3 flex gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="import-mode"
              checked={mode === 'file'}
              onChange={() => setMode('file')}
            />
            Upload file (CSV/XLSX)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="import-mode"
              checked={mode === 'manual'}
              onChange={() => setMode('manual')}
            />
            Paste CSV manually
          </label>
        </div>

        {mode === 'file' ? (
          <div className="rounded border border-slate-200 bg-slate-50 p-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                onSubmitFile(file);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => fileInputRef.current?.click()}
              className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {loading ? 'Uploading…' : 'Choose file'}
            </button>
          </div>
        ) : (
          <div className="space-y-3 rounded border border-slate-200 bg-slate-50 p-4">
            <p className="text-xs text-slate-600">
              Paste CSV with headers (example: <code>name,phone</code>).
            </p>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              rows={12}
              className="w-full rounded border border-slate-300 px-3 py-2 font-mono text-xs"
              placeholder={'name,phone\nRahul,+919876543210\nAsha,+919812345678'}
            />
            <button
              type="button"
              disabled={loading}
              onClick={() => onSubmitCsv(csvText)}
              className="rounded bg-brand-500 px-4 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-50"
            >
              {loading ? 'Uploading…' : 'Upload pasted CSV'}
            </button>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-slate-200 px-4 py-2 text-sm hover:bg-slate-50"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function CampaignProgressModal({
  campaign,
  onClose,
}: {
  campaign: Campaign & { _count: { contacts: number } };
  onClose: () => void;
}) {
  const { data, isLoading } = useQuery<CampaignProgressResponse>({
    queryKey: ['campaign-progress', campaign.id],
    queryFn: () => api.get(`/campaigns/${campaign.id}/progress`).then((r) => r.data),
    refetchInterval: 3000,
  });

  const contactTotal = data?.campaign?._count?.contacts ?? campaign._count.contacts;
  const queued = countStatus(data?.contacts, 'queued');
  const inProgress = countStatus(data?.contacts, 'in_progress');
  const done = countStatus(data?.contacts, 'done');
  const failed = countStatus(data?.contacts, 'failed');
  const pending = countStatus(data?.contacts, 'pending');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-4xl rounded-lg bg-white p-6 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Campaign call progress</h2>
            <p className="text-sm text-slate-500">{campaign.name}</p>
          </div>
          <button onClick={onClose} className="rounded border border-slate-200 px-3 py-1 text-sm hover:bg-slate-50">
            Close
          </button>
        </div>

        <div className="mb-4 grid gap-2 sm:grid-cols-6">
          <ProgressStat label="Total contacts" value={contactTotal} />
          <ProgressStat label="Pending" value={pending} />
          <ProgressStat label="Queued" value={queued} />
          <ProgressStat label="In progress" value={inProgress} />
          <ProgressStat label="Done" value={done} />
          <ProgressStat label="Failed" value={failed} />
        </div>

        {isLoading ? (
          <p className="text-sm text-slate-500">Loading progress…</p>
        ) : (
          <div className="max-h-96 overflow-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-2 py-2">Number</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">DTMF</th>
                  <th className="px-2 py-2">Hangup cause</th>
                  <th className="px-2 py-2">Time</th>
                </tr>
              </thead>
              <tbody>
                {(data?.recentAttempts ?? []).map((attempt) => (
                  <tr key={attempt.id} className="border-t border-slate-200">
                    <td className="px-2 py-2">{attempt.contact?.phoneE164 ?? '-'}</td>
                    <td className="px-2 py-2">{attempt.status}</td>
                    <td className="px-2 py-2">{attempt.dtmfKey}</td>
                    <td className="px-2 py-2">{attempt.hangupCause ?? '-'}</td>
                    <td className="px-2 py-2">{formatWhen(attempt.createdAt)}</td>
                  </tr>
                ))}
                {(data?.recentAttempts?.length ?? 0) === 0 && (
                  <tr>
                    <td colSpan={5} className="px-2 py-3 text-center text-slate-400">
                      No calls attempted yet. If this stays empty, worker may not be running.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ProgressStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className="text-base font-semibold text-slate-800">{value}</p>
    </div>
  );
}

function countStatus(items: Array<{ status: string; count: number }> | undefined, status: string): number {
  const found = (items ?? []).find((x) => x.status === status);
  return found?.count ?? 0;
}
