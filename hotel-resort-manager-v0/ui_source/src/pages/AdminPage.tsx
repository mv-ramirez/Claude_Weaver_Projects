import { useState, useEffect, useRef } from 'react'
import { Shield, Plus, Trash2, Edit2, Check, X, RefreshCw, ToggleLeft, ToggleRight,
         Settings2, Bot, KeyRound, Zap, CheckCircle2, XCircle, Save, MessageSquare,
         SendHorizonal, Users, Mail } from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { Spinner } from '../components/ui/Spinner'
import type { AdminUser } from '../components/AdminLoginModal'

const ALL_PAGES = [
  { id: 'overview',          label: 'Overview' },
  { id: 'reservations',      label: 'Reservations' },
  { id: 'front-desk',        label: 'Front Desk' },
  { id: 'staffing',          label: 'Staffing' },
  { id: 'housekeeping',      label: 'Housekeeping' },
  { id: 'guest-activities',  label: 'Guest Activities' },
  { id: 'revenue',           label: 'Revenue' },
  { id: 'ai-assistant',      label: 'AI Assistant' },
]

const ROLE_COLORS: Record<string, string> = {
  admin:   'bg-purple-500/10 text-purple-400 border-purple-500/20',
  manager: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
  viewer:  'bg-ui-hover text-ui-text-2 border-ui-border',
}

interface AppUser {
  id: string; username: string; email: string | null
  role: string; is_active: boolean
  entitlements: string[] | null
  created_at: string; last_login: string | null
}

interface Props { adminUser: AdminUser; token: string }

function EntitlementBadges({ ents }: { ents: string[] | null }) {
  if (!ents) return <span className="text-xs text-ui-text-2 italic">All pages</span>
  if (ents.length === 0) return <span className="text-xs text-red-400">No access</span>
  return (
    <div className="flex flex-wrap gap-1">
      {ents.map(p => {
        const page = ALL_PAGES.find(x => x.id === p)
        return (
          <span key={p} className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-ui-hover border border-ui-border text-ui-text-2">
            {page?.label ?? p}
          </span>
        )
      })}
    </div>
  )
}

function AddUserForm({ token, onDone }: { token: string; onDone: () => void }) {
  const [form, setForm] = useState({ username: '', email: '', password: '', role: 'viewer' })
  const [ents, setEnts] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  function toggleEnt(id: string) {
    if (ents === null) { setEnts(ALL_PAGES.map(p => p.id).filter(p => p !== id)); return }
    setEnts(prev => prev!.includes(id) ? prev!.filter(p => p !== id) : [...prev!, id])
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(''); setSaving(true)
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...form, entitlements: ents }),
      })
      if (!res.ok) { const d = await res.json().catch(() => ({})); setError(d.detail ?? 'Error'); return }
      onDone()
    } catch { setError('Network error') }
    finally { setSaving(false) }
  }

  return (
    <form onSubmit={submit} className="bg-ui-surface border border-ui-accent/30 rounded-xl p-4 space-y-3">
      <h3 className="text-sm font-semibold text-ui-text flex items-center gap-2">
        <Plus className="w-4 h-4 text-ui-accent" /> New User
      </h3>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs text-ui-text-2 mb-1">Username *</label>
          <input required value={form.username} onChange={e => setForm(f => ({...f, username: e.target.value}))}
            className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40" />
        </div>
        <div>
          <label className="block text-xs text-ui-text-2 mb-1">Email</label>
          <input type="email" value={form.email} onChange={e => setForm(f => ({...f, email: e.target.value}))}
            className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40" />
        </div>
        <div>
          <label className="block text-xs text-ui-text-2 mb-1">Password *</label>
          <input required type="password" value={form.password} onChange={e => setForm(f => ({...f, password: e.target.value}))}
            className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40" />
        </div>
        <div>
          <label className="block text-xs text-ui-text-2 mb-1">Role</label>
          <select value={form.role} onChange={e => setForm(f => ({...f, role: e.target.value}))}
            className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40">
            <option value="viewer">Viewer</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
        </div>
      </div>
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs text-ui-text-2">Page Access</label>
          <button type="button" onClick={() => setEnts(null)}
            className="text-[10px] text-ui-accent hover:underline">{ents === null ? '✓ All pages' : 'Grant all'}</button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ALL_PAGES.map(p => {
            const has = ents === null || ents.includes(p.id)
            return (
              <button key={p.id} type="button" onClick={() => toggleEnt(p.id)}
                className={`px-2 py-1 rounded text-xs font-medium border transition-colors ${has ? 'bg-ui-accent/10 text-ui-accent border-ui-accent/30' : 'bg-ui-hover text-ui-text-2 border-ui-border'}`}>
                {p.label}
              </button>
            )
          })}
        </div>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving}
          className="px-3 py-1.5 rounded-lg bg-ui-accent text-ui-on-accent text-xs font-medium hover:opacity-90 disabled:opacity-50">
          {saving ? 'Creating…' : 'Create User'}
        </button>
        <button type="button" onClick={onDone}
          className="px-3 py-1.5 rounded-lg border border-ui-border text-ui-text-2 text-xs hover:bg-ui-hover">
          Cancel
        </button>
      </div>
    </form>
  )
}

function EditEntitlementsRow({ user, token, onDone }: { user: AppUser; token: string; onDone: () => void }) {
  const [ents, setEnts] = useState<string[] | null>(user.entitlements)
  const [role, setRole] = useState(user.role)
  const [saving, setSaving] = useState(false)

  function toggleEnt(id: string) {
    if (ents === null) { setEnts(ALL_PAGES.map(p => p.id).filter(p => p !== id)); return }
    setEnts(prev => prev!.includes(id) ? prev!.filter(p => p !== id) : [...prev!, id])
  }

  async function save() {
    setSaving(true)
    await fetch(`/api/admin/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ role, entitlements: ents }),
    })
    setSaving(false)
    onDone()
  }

  return (
    <td colSpan={5} className="px-4 py-3 bg-ui-hover/50">
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <label className="text-xs text-ui-text-2">Role:</label>
          <select value={role} onChange={e => setRole(e.target.value)}
            className="px-2 py-1 text-xs rounded border border-ui-border bg-ui-bg text-ui-text focus:outline-none">
            <option value="viewer">Viewer</option>
            <option value="manager">Manager</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs text-ui-text-2">Page access:</span>
            <button type="button" onClick={() => setEnts(null)}
              className="text-[10px] text-ui-accent hover:underline">{ents === null ? '✓ All pages' : 'Grant all'}</button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_PAGES.map(p => {
              const has = ents === null || ents.includes(p.id)
              return (
                <button key={p.id} type="button" onClick={() => toggleEnt(p.id)}
                  className={`px-2 py-1 rounded text-xs font-medium border transition-colors ${has ? 'bg-ui-accent/10 text-ui-accent border-ui-accent/30' : 'bg-ui-hover text-ui-text-2 border-ui-border'}`}>
                  {p.label}
                </button>
              )
            })}
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={save} disabled={saving}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ui-accent text-ui-on-accent text-xs font-medium hover:opacity-90 disabled:opacity-50">
            <Check className="w-3 h-3" />{saving ? 'Saving…' : 'Save'}
          </button>
          <button onClick={onDone}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-border text-ui-text-2 text-xs hover:bg-ui-hover">
            <X className="w-3 h-3" />Cancel
          </button>
        </div>
      </div>
    </td>
  )
}

function ClaudeSettingsPanel({ token }: { token: string }) {
  const [settings, setSettings] = useState({
    claude_api_key: '',
    claude_api_key_set: false,
    claude_api_key_masked: '',
    claude_model: 'claude-sonnet-5',
    claude_system_prompt: '',
    claude_max_tokens: '1024',
    llm_provider: 'anthropic',
    ollama_base_url: 'http://localhost:11434',
    ollama_model: 'qwen2.5:7b',
    groq_api_key: '',
    groq_api_key_set: false,
    groq_api_key_masked: '',
    groq_model: 'llama-3.3-70b-versatile',
  })
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [testing, setTesting]   = useState(false)
  const [testResult, setTestResult] = useState<{ok?: boolean; error?: string} | null>(null)
  const [saved, setSaved]       = useState(false)
  const [activeConfig, setActiveConfig] = useState<{
    provider: string; model: string; key_set: boolean; ollama_url: string
  } | null>(null)

  function extractActiveConfig(d: Record<string, string>) {
    const provider = d.llm_provider || 'anthropic'
    let model = d.claude_model || 'claude-sonnet-5'
    if (provider === 'ollama') model = d.ollama_model || 'qwen2.5:7b'
    if (provider === 'groq')   model = d.groq_model   || 'llama-3.3-70b-versatile'
    setActiveConfig({
      provider,
      model,
      key_set:    provider === 'groq' ? !!d.groq_api_key_set : !!d.claude_api_key_set,
      ollama_url: d.ollama_base_url || 'http://localhost:11434',
    })
  }

  useEffect(() => {
    fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        setSettings(prev => ({ ...prev, ...d }))
        extractActiveConfig(d)
        setLoading(false)
      })
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setSaved(false)
    const payload: Record<string, string> = {
      claude_model: settings.claude_model,
      claude_system_prompt: settings.claude_system_prompt,
      claude_max_tokens: settings.claude_max_tokens,
      llm_provider: settings.llm_provider,
      ollama_base_url: settings.ollama_base_url,
      ollama_model: settings.ollama_model,
      groq_model: settings.groq_model,
    }
    if (settings.claude_api_key) payload.claude_api_key = settings.claude_api_key
    if (settings.groq_api_key)   payload.groq_api_key   = settings.groq_api_key
    await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    })
    setSaving(false); setSaved(true)
    setTimeout(() => setSaved(false), 2500)
    const d = await (await fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${token}` } })).json()
    setSettings(prev => ({ ...prev, ...d, claude_api_key: '', groq_api_key: '' }))
    extractActiveConfig(d)
  }

  async function testConnection() {
    setTesting(true); setTestResult(null)
    try {
      const r = await fetch('/api/admin/settings/test', { method: 'POST', headers: { Authorization: `Bearer ${token}` } })
      const d = await r.json()
      setTestResult(r.ok ? { ok: true } : { error: d.detail ?? 'Failed' })
    } catch { setTestResult({ error: 'Network error' }) }
    setTesting(false)
  }

  const MODELS = [
    { id: 'claude-sonnet-5',           label: 'Claude Sonnet 5',  desc: 'Best balance of speed & capability' },
    { id: 'claude-opus-5',             label: 'Claude Opus 5',    desc: 'Most capable, slower' },
    { id: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5', desc: 'Fastest, lightweight tasks' },
  ]

  const OLLAMA_MODELS = [
    'llama3.1:8b', 'llama3.1:70b', 'llama3.2:3b', 'qwen2.5:7b', 'qwen2.5:14b',
    'mistral:7b', 'phi3:mini', 'gemma2:9b',
  ]

  const GROQ_MODELS = [
    { id: 'llama-3.1-8b-instant',     label: 'Llama 3.1 8B Instant', desc: 'Recommended — high rate limits, great for simulations' },
    { id: 'llama-3.3-70b-versatile',  label: 'Llama 3.3 70B',       desc: 'Most capable — slower, lower rate limits on free tier' },
    { id: 'llama-3.1-70b-versatile',  label: 'Llama 3.1 70B',       desc: 'Reliable alternative to 3.3' },
    { id: 'mixtral-8x7b-32768',       label: 'Mixtral 8x7B',        desc: 'Long context (32k), strong reasoning' },
  ]

  if (loading) return <div className="flex justify-center py-12"><Spinner size="md" label="Loading settings…" /></div>

  const isOllama = settings.llm_provider === 'ollama'
  const isGroq   = settings.llm_provider === 'groq'

  return (
    <form onSubmit={save} className="max-w-2xl space-y-6">

      {/* Provider Selector */}
      <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Bot className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">AI Provider</h3>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {[
            { id: 'anthropic', label: 'Anthropic Claude', desc: 'Cloud — requires API key' },
            { id: 'groq',      label: 'Groq',             desc: 'Cloud — fast free tier' },
            { id: 'ollama',    label: 'Ollama (Local)',   desc: 'Runs on your machine' },
          ].map(p => (
            <label key={p.id} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${settings.llm_provider === p.id ? 'border-ui-accent bg-ui-accent/5' : 'border-ui-border hover:bg-ui-hover'}`}>
              <input type="radio" name="llm_provider" value={p.id} checked={settings.llm_provider === p.id}
                onChange={() => setSettings(s => ({ ...s, llm_provider: p.id }))} className="accent-ui-accent mt-0.5" />
              <div>
                <div className="text-sm font-medium text-ui-text">{p.label}</div>
                <div className="text-xs text-ui-text-2">{p.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Anthropic Settings */}
      {!isOllama && !isGroq && (
        <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <KeyRound className="w-4 h-4 text-ui-accent" />
            <h3 className="text-sm font-semibold text-ui-text">Anthropic API Key</h3>
            {settings.claude_api_key_set && (
              <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Configured</span>
            )}
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">
              {settings.claude_api_key_set ? `Current key: ${settings.claude_api_key_masked}` : 'Anthropic API Key'}
            </label>
            <input type="password" value={settings.claude_api_key}
              onChange={e => setSettings(s => ({ ...s, claude_api_key: e.target.value }))}
              placeholder={settings.claude_api_key_set ? 'Enter new key to replace…' : 'sk-ant-…'}
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
            <p className="mt-1 text-[11px] text-ui-text-2">Get your key at console.anthropic.com</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={testConnection} disabled={testing || !settings.claude_api_key_set}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-border text-xs text-ui-text-2 hover:bg-ui-hover disabled:opacity-40">
              <Zap className="w-3.5 h-3.5" />{testing ? 'Testing…' : 'Test Connection'}
            </button>
            {testResult && (
              testResult.ok
                ? <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Connected</span>
                : <span className="flex items-center gap-1 text-xs text-red-400"><XCircle className="w-3.5 h-3.5" />{testResult.error}</span>
            )}
          </div>
        </div>
      )}

      {/* Groq Settings */}
      {isGroq && (
        <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <KeyRound className="w-4 h-4 text-ui-accent" />
            <h3 className="text-sm font-semibold text-ui-text">Groq API Key</h3>
            {settings.groq_api_key_set && (
              <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Configured</span>
            )}
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">
              {settings.groq_api_key_set ? `Current key: ${settings.groq_api_key_masked}` : 'Groq API Key'}
            </label>
            <input type="password" value={settings.groq_api_key}
              onChange={e => setSettings(s => ({ ...s, groq_api_key: e.target.value }))}
              placeholder={settings.groq_api_key_set ? 'Enter new key to replace…' : 'gsk_…'}
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
            <p className="mt-1 text-[11px] text-ui-text-2">
              Free tier available at <span className="font-mono">console.groq.com</span> — no credit card required
            </p>
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-2">Model</label>
            <div className="grid gap-2">
              {GROQ_MODELS.map(m => (
                <label key={m.id} className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${settings.groq_model === m.id ? 'border-ui-accent bg-ui-accent/5' : 'border-ui-border hover:bg-ui-hover'}`}>
                  <input type="radio" name="groq_model" value={m.id} checked={settings.groq_model === m.id}
                    onChange={() => setSettings(s => ({ ...s, groq_model: m.id }))} className="accent-ui-accent" />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-ui-text">{m.label}</div>
                    <div className="text-xs text-ui-text-2">{m.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Ollama Settings */}
      {isOllama && (
        <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
          <div className="flex items-center gap-2 mb-1">
            <KeyRound className="w-4 h-4 text-ui-accent" />
            <h3 className="text-sm font-semibold text-ui-text">Ollama Configuration</h3>
          </div>
          <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 text-xs text-amber-400 space-y-1">
            <p className="font-medium">Setup required:</p>
            <p>1. Install Ollama from <span className="font-mono">ollama.com/download</span></p>
            <p>2. Run: <span className="font-mono bg-ui-bg px-1 py-0.5 rounded">ollama pull llama3.1:8b</span></p>
            <p>3. Ollama should be running at the URL below</p>
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">Ollama URL</label>
            <input type="text" value={settings.ollama_base_url}
              onChange={e => setSettings(s => ({ ...s, ollama_base_url: e.target.value }))}
              placeholder="http://localhost:11434"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">Model</label>
            <div className="flex gap-2">
              <select value={settings.ollama_model}
                onChange={e => setSettings(s => ({ ...s, ollama_model: e.target.value }))}
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40">
                {OLLAMA_MODELS.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              <input type="text" value={settings.ollama_model}
                onChange={e => setSettings(s => ({ ...s, ollama_model: e.target.value }))}
                placeholder="or type custom model"
                className="flex-1 px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
              />
            </div>
            <p className="mt-1 text-[11px] text-ui-text-2">Models with tool calling: llama3.1, qwen2.5, mistral</p>
          </div>
        </div>
      )}

      {/* Anthropic Model Selection — only shown for Anthropic provider */}
      {!isOllama && !isGroq && <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Bot className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">Model</h3>
        </div>
        <div className="grid gap-2">
          {MODELS.map(m => (
            <label key={m.id} className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${settings.claude_model === m.id ? 'border-ui-accent bg-ui-accent/5' : 'border-ui-border hover:bg-ui-hover'}`}>
              <input type="radio" name="model" value={m.id} checked={settings.claude_model === m.id}
                onChange={() => setSettings(s => ({ ...s, claude_model: m.id }))} className="accent-ui-accent" />
              <div>
                <div className="text-sm font-medium text-ui-text">{m.label}</div>
                <div className="text-xs text-ui-text-2">{m.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>}

      {/* System Prompt */}
      <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <MessageSquare className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">System Prompt (optional)</h3>
        </div>
        <textarea
          value={settings.claude_system_prompt}
          onChange={e => setSettings(s => ({ ...s, claude_system_prompt: e.target.value }))}
          rows={4}
          placeholder="Add custom instructions for the admin AI assistant…"
          className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40 resize-none"
        />
        <div className="flex items-center gap-3">
          <label className="text-xs text-ui-text-2">Max tokens</label>
          <input type="number" min="256" max="8192" step="256"
            value={settings.claude_max_tokens}
            onChange={e => setSettings(s => ({ ...s, claude_max_tokens: e.target.value }))}
            className="w-24 px-2 py-1 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-1 focus:ring-ui-accent/40" />
        </div>
      </div>

      {/* Active Configuration Banner */}
      {activeConfig && (
        <div className="bg-ui-surface rounded-xl border border-ui-border p-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
            </span>
            <span className="text-xs font-semibold text-ui-text">Active Configuration</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
              activeConfig.provider === 'ollama' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
              activeConfig.provider === 'groq'   ? 'bg-orange-500/10 text-orange-400 border-orange-500/20' :
                                                   'bg-blue-500/10 text-blue-400 border-blue-500/20'
            }`}>
              <Bot className="w-3.5 h-3.5" />
              {activeConfig.provider === 'ollama' ? 'Ollama (Local)' :
               activeConfig.provider === 'groq'   ? 'Groq' : 'Anthropic Claude'}
            </span>
            <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border bg-violet-500/10 text-violet-400 border-violet-500/20">
              <Zap className="w-3.5 h-3.5" />
              {activeConfig.model}
            </span>
            {activeConfig.provider === 'ollama' ? (
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border bg-ui-hover text-ui-text-2 border-ui-border font-mono">
                {activeConfig.ollama_url}
              </span>
            ) : (
              <span className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                activeConfig.key_set
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-red-500/10 text-red-400 border-red-500/20'
              }`}>
                <KeyRound className="w-3.5 h-3.5" />
                {activeConfig.key_set ? 'API Key Set' : 'No API Key — add one above'}
              </span>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ui-accent text-ui-on-accent text-sm font-medium hover:opacity-90 disabled:opacity-50">
          <Save className="w-4 h-4" />{saving ? 'Saving…' : 'Save Settings'}
        </button>
        {saved && <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Saved</span>}
      </div>
    </form>
  )
}

interface ChatMsg { role: 'user' | 'assistant'; content: string; error?: boolean }

function ClaudeAssistantPanel({ token }: { token: string }) {
  const [msgs, setMsgs]         = useState<ChatMsg[]>([])
  const [input, setInput]       = useState('')
  const [sending, setSending]   = useState(false)
  const [injectCtx, setInjectCtx] = useState(true)
  const bottomRef               = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [msgs])

  async function send(e?: React.FormEvent) {
    e?.preventDefault()
    if (!input.trim() || sending) return
    const userMsg: ChatMsg = { role: 'user', content: input.trim() }
    setMsgs(prev => [...prev, userMsg])
    setInput('')
    setSending(true)
    try {
      const history = [...msgs, userMsg].map(m => ({ role: m.role, content: m.content }))
      const r = await fetch('/api/admin/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: history, inject_context: injectCtx }),
      })
      const d = await r.json()
      if (!r.ok) {
        setMsgs(prev => [...prev, { role: 'assistant', content: d.detail ?? 'Error', error: true }])
      } else {
        setMsgs(prev => [...prev, { role: 'assistant', content: d.content }])
      }
    } catch {
      setMsgs(prev => [...prev, { role: 'assistant', content: 'Network error — check server logs.', error: true }])
    } finally { setSending(false) }
  }

  const SUGGESTIONS = [
    "How many rooms are currently occupied?",
    "Summarize the current operational status",
    "What should I prioritize right now?",
    "How many open service requests are there?",
  ]

  return (
    <div className="flex flex-col h-full" style={{ minHeight: '500px', maxHeight: '680px' }}>
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-1 py-2 space-y-3 min-h-0">
        {msgs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full gap-4 py-8">
            <div className="w-12 h-12 rounded-2xl bg-ui-accent/10 flex items-center justify-center">
              <Bot className="w-6 h-6 text-ui-accent" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-ui-text">Admin AI Assistant</p>
              <p className="text-xs text-ui-text-2 mt-1">Ask about hotel operations, user management, or system configuration</p>
            </div>
            <div className="grid grid-cols-2 gap-2 max-w-md">
              {SUGGESTIONS.map(s => (
                <button key={s} onClick={() => { setInput(s); }}
                  className="px-3 py-2 rounded-lg border border-ui-border bg-ui-hover hover:bg-ui-surface text-xs text-ui-text-2 text-left transition-colors">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          msgs.map((m, i) => (
            <div key={i} className={`flex gap-2.5 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              {m.role === 'assistant' && (
                <div className="w-6 h-6 rounded-lg bg-ui-accent/10 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Bot className="w-3.5 h-3.5 text-ui-accent" />
                </div>
              )}
              <div className={`max-w-[80%] px-3 py-2 rounded-xl text-sm whitespace-pre-wrap break-words ${
                m.role === 'user'
                  ? 'bg-ui-accent text-ui-on-accent rounded-br-sm'
                  : m.error
                    ? 'bg-red-500/10 text-red-400 border border-red-500/20 rounded-bl-sm'
                    : 'bg-ui-hover text-ui-text border border-ui-border rounded-bl-sm'
              }`}>
                {m.content}
              </div>
            </div>
          ))
        )}
        {sending && (
          <div className="flex gap-2.5 justify-start">
            <div className="w-6 h-6 rounded-lg bg-ui-accent/10 flex items-center justify-center flex-shrink-0">
              <Bot className="w-3.5 h-3.5 text-ui-accent" />
            </div>
            <div className="px-3 py-2 rounded-xl bg-ui-hover border border-ui-border">
              <span className="flex gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-ui-text-2 animate-bounce" style={{animationDelay:'0ms'}} />
                <span className="w-1.5 h-1.5 rounded-full bg-ui-text-2 animate-bounce" style={{animationDelay:'150ms'}} />
                <span className="w-1.5 h-1.5 rounded-full bg-ui-text-2 animate-bounce" style={{animationDelay:'300ms'}} />
              </span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="border-t border-ui-border pt-3 mt-2 space-y-2">
        <form onSubmit={send} className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Ask anything about the hotel…"
            disabled={sending}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }}
            className="flex-1 px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40 disabled:opacity-50"
          />
          <button type="submit" disabled={sending || !input.trim()}
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-ui-accent text-ui-on-accent hover:opacity-90 disabled:opacity-40 flex-shrink-0">
            <SendHorizonal className="w-4 h-4" />
          </button>
        </form>
        <label className="flex items-center gap-2 text-xs text-ui-text-2 cursor-pointer select-none">
          <input type="checkbox" checked={injectCtx} onChange={e => setInjectCtx(e.target.checked)} className="accent-ui-accent" />
          Inject live system context (room counts, open SRs, etc.)
        </label>
      </div>
    </div>
  )
}

function MailtrapSettingsPanel({ token }: { token: string }) {
  const [settings, setSettings] = useState({
    mailtrap_api_token: '',
    mailtrap_inbox_id: '',
    mailtrap_smtp_user: '',
    mailtrap_smtp_pass: '',
    email_agent_enabled: 'false',
    email_auto_approve_limit: '5000',
  })
  const [loading, setLoading]   = useState(true)
  const [saving, setSaving]     = useState(false)
  const [saved, setSaved]       = useState(false)
  const [testing, setTesting]   = useState(false)
  const [testResult, setTestResult] = useState<{ ok?: boolean; error?: string } | null>(null)

  useEffect(() => {
    fetch('/api/admin/settings', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        setSettings(prev => ({
          ...prev,
          mailtrap_api_token:       d.mailtrap_api_token ?? '',
          mailtrap_inbox_id:        d.mailtrap_inbox_id ?? '',
          mailtrap_smtp_user:       d.mailtrap_smtp_user ?? '',
          mailtrap_smtp_pass:       d.mailtrap_smtp_pass ?? '',
          email_agent_enabled:      d.email_agent_enabled ?? 'false',
          email_auto_approve_limit: d.email_auto_approve_limit ?? '5000',
        }))
        setLoading(false)
      })
  }, [token])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true); setSaved(false)
    await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(settings),
    })
    setSaving(false); setSaved(true)
    setTimeout(() => setSaved(false), 2500)
  }

  async function testConnection() {
    setTesting(true); setTestResult(null)
    try {
      const r = await fetch(`https://mailtrap.io/api/v1/inboxes/${settings.mailtrap_inbox_id}`, {
        headers: { 'Api-Token': settings.mailtrap_api_token },
      })
      if (r.ok) {
        const d = await r.json()
        setTestResult({ ok: true, ...(d.name ? { name: d.name } as never : {}) })
      } else {
        setTestResult({ error: `HTTP ${r.status}` })
      }
    } catch (e) {
      setTestResult({ error: String(e) })
    }
    setTesting(false)
  }

  if (loading) return <div className="flex justify-center py-12"><span className="text-ui-text-2 text-sm">Loading…</span></div>

  return (
    <form onSubmit={save} className="max-w-2xl space-y-6">
      {/* Connection */}
      <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Mail className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">Mailtrap Connection</h3>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">API Token</label>
            <input
              type="password"
              value={settings.mailtrap_api_token}
              onChange={e => setSettings(s => ({ ...s, mailtrap_api_token: e.target.value }))}
              placeholder="••••••••••••"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">Inbox ID</label>
            <input
              value={settings.mailtrap_inbox_id}
              onChange={e => setSettings(s => ({ ...s, mailtrap_inbox_id: e.target.value }))}
              placeholder="123456"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={testConnection} disabled={testing || !settings.mailtrap_api_token || !settings.mailtrap_inbox_id}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-border text-xs text-ui-text-2 hover:bg-ui-hover disabled:opacity-40">
            <Zap className="w-3.5 h-3.5" />{testing ? 'Testing…' : 'Test Connection'}
          </button>
          {testResult && (
            testResult.ok
              ? <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Connected</span>
              : <span className="flex items-center gap-1 text-xs text-red-400"><XCircle className="w-3.5 h-3.5" />{testResult.error}</span>
          )}
        </div>
      </div>

      {/* SMTP */}
      <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Settings2 className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">SMTP Credentials (for sending replies)</h3>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">SMTP Username</label>
            <input
              value={settings.mailtrap_smtp_user}
              onChange={e => setSettings(s => ({ ...s, mailtrap_smtp_user: e.target.value }))}
              placeholder="Mailtrap SMTP username"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">SMTP Password</label>
            <input
              type="password"
              value={settings.mailtrap_smtp_pass}
              onChange={e => setSettings(s => ({ ...s, mailtrap_smtp_pass: e.target.value }))}
              placeholder="••••••••"
              className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
        </div>
        <p className="text-[11px] text-ui-text-2">Find these in Mailtrap → Inbox → SMTP Settings → Integration.</p>
      </div>

      {/* Agent settings */}
      <div className="bg-ui-surface rounded-xl border border-ui-border p-5 space-y-4">
        <div className="flex items-center gap-2 mb-1">
          <Bot className="w-4 h-4 text-ui-accent" />
          <h3 className="text-sm font-semibold text-ui-text">Agent Behaviour</h3>
        </div>
        <label className="flex items-center gap-3 cursor-pointer select-none">
          <div
            onClick={() => setSettings(s => ({ ...s, email_agent_enabled: s.email_agent_enabled === 'true' ? 'false' : 'true' }))}
            className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${settings.email_agent_enabled === 'true' ? 'bg-ui-accent' : 'bg-ui-border'}`}
          >
            <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${settings.email_agent_enabled === 'true' ? 'translate-x-4' : 'translate-x-0.5'}`} />
          </div>
          <span className="text-sm text-ui-text">Email Agent Enabled</span>
          <span className="text-xs text-ui-text-2">(polls inbox every 30s when Mailtrap is configured)</span>
        </label>
        <div>
          <label className="block text-xs text-ui-text-2 mb-1">Auto-Approve Limit ($)</label>
          <input
            type="number" min="0" step="100"
            value={settings.email_auto_approve_limit}
            onChange={e => setSettings(s => ({ ...s, email_auto_approve_limit: e.target.value }))}
            className="w-32 px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
          />
          <p className="mt-1 text-[11px] text-ui-text-2">Reservations above this total value are held for staff review.</p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-ui-accent text-ui-on-accent text-sm font-medium hover:opacity-90 disabled:opacity-50">
          <Save className="w-4 h-4" />{saving ? 'Saving…' : 'Save Settings'}
        </button>
        {saved && <span className="flex items-center gap-1 text-xs text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Saved</span>}
      </div>
    </form>
  )
}

export function AdminPage({ adminUser, token }: Props) {
  const [users, setUsers]       = useState<AppUser[]>([])
  const [loading, setLoading]   = useState(true)
  const [showAdd, setShowAdd]   = useState(false)
  const [editId, setEditId]     = useState<string | null>(null)
  const [tab, setTab]           = useState<'users' | 'settings' | 'email' | 'assistant'>('users')

  async function load() {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/users', { headers: { Authorization: `Bearer ${token}` } })
      const d   = await res.json()
      setUsers(d.users ?? [])
    } finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  async function toggleActive(user: AppUser) {
    await fetch(`/api/admin/users/${user.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ is_active: !user.is_active }),
    })
    load()
  }

  async function deleteUser(user: AppUser) {
    if (!confirm(`Delete user "${user.username}"? This cannot be undone.`)) return
    await fetch(`/api/admin/users/${user.id}`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
    })
    load()
  }

  const TABS = [
    { id: 'users',     label: 'Users',            icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'settings',  label: 'Claude Settings',  icon: <Settings2 className="w-3.5 h-3.5" /> },
    { id: 'email',     label: 'Email Agent',       icon: <Mail className="w-3.5 h-3.5" /> },
    { id: 'assistant', label: 'Assistant',         icon: <Bot className="w-3.5 h-3.5" /> },
  ]

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Administration"
        subtitle={`Signed in as ${adminUser.username}`}
        actions={
          tab === 'users' ? (
            <div className="flex items-center gap-2">
              <button onClick={load} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-ui-border text-ui-text-2 text-xs hover:bg-ui-hover">
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
              <button onClick={() => { setShowAdd(true); setEditId(null) }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-ui-accent text-ui-on-accent text-xs font-medium hover:opacity-90">
                <Plus className="w-3.5 h-3.5" /> Add User
              </button>
            </div>
          ) : null
        }
      />

      <div className="px-6 pt-4 pb-6 space-y-4">
        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-ui-hover rounded-xl border border-ui-border w-fit">
          {TABS.map(t => (
            <button key={t.id} onClick={() => setTab(t.id as typeof tab)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                tab === t.id ? 'bg-ui-surface text-ui-text shadow-sm border border-ui-border' : 'text-ui-text-2 hover:text-ui-text'
              }`}>
              {t.icon}{t.label}
            </button>
          ))}
        </div>

        {tab === 'users' && (
          <>
            {showAdd && (
              <AddUserForm token={token} onDone={() => { setShowAdd(false); load() }} />
            )}

            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card overflow-hidden">
              <div className="px-4 py-3 border-b border-ui-border flex items-center gap-2">
                <Shield className="w-4 h-4 text-ui-accent" />
                <span className="text-sm font-semibold text-ui-text">App Users</span>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <Spinner size="md" label="Loading users…" />
                </div>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-ui-border bg-ui-hover/40">
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-ui-text-2 uppercase tracking-wider">User</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-ui-text-2 uppercase tracking-wider">Role</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-ui-text-2 uppercase tracking-wider">Page Access</th>
                      <th className="px-4 py-2.5 text-left text-xs font-medium text-ui-text-2 uppercase tracking-wider">Status</th>
                      <th className="px-4 py-2.5 text-right text-xs font-medium text-ui-text-2 uppercase tracking-wider">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ui-border">
                    {users.map(u => [
                      <tr key={u.id} className="hover:bg-ui-hover/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-medium text-ui-text">{u.username}</div>
                          {u.email && <div className="text-xs text-ui-text-2">{u.email}</div>}
                          {u.last_login && <div className="text-[10px] text-ui-text-2 mt-0.5">Last login: {u.last_login.slice(0,16).replace('T',' ')}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium border ${ROLE_COLORS[u.role] ?? ROLE_COLORS.viewer}`}>
                            {u.role}
                          </span>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <EntitlementBadges ents={u.entitlements} />
                        </td>
                        <td className="px-4 py-3">
                          <button onClick={() => toggleActive(u)} title={u.is_active ? 'Deactivate' : 'Activate'}
                            className={`flex items-center gap-1 text-xs ${u.is_active ? 'text-emerald-400' : 'text-ui-text-2'}`}>
                            {u.is_active
                              ? <><ToggleRight className="w-4 h-4" /> Active</>
                              : <><ToggleLeft className="w-4 h-4" /> Inactive</>}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button onClick={() => setEditId(editId === u.id ? null : u.id)}
                              title="Edit access"
                              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2 hover:text-ui-accent">
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => deleteUser(u)} title="Delete user"
                              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-red-500/10 text-ui-text-2 hover:text-red-400">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>,
                      editId === u.id && (
                        <tr key={`${u.id}-edit`} className="bg-ui-hover/20">
                          <EditEntitlementsRow key={u.id} user={u} token={token} onDone={() => { setEditId(null); load() }} />
                        </tr>
                      )
                    ])}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}
        {tab === 'settings'  && <ClaudeSettingsPanel token={token} />}
        {tab === 'email'     && <MailtrapSettingsPanel token={token} />}
        {tab === 'assistant' && <ClaudeAssistantPanel token={token} />}
      </div>
    </div>
  )
}
