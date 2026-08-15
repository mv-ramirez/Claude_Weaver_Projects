import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Mail, Send, RefreshCw, X, AlertCircle, CheckCircle2,
  ChevronRight, ChevronLeft, User, Cpu, Clock, MessageSquare, Zap, Languages, Bot, Search,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'

interface EmailThread {
  thread_id: string
  reservation_id: string | null
  guest_email: string
  guest_name: string | null
  subject: string | null
  status: string
  created_at: string
  updated_at: string
  message_count: number
  last_message_at: string | null
  staff_owned?: boolean
}

interface EmailMessage {
  message_id: string
  thread_id: string
  direction: 'inbound' | 'outbound'
  from_address: string
  to_address: string
  subject: string | null
  body_text: string | null
  body_text_en: string | null
  lang: string | null
  sent_at: string
  is_read: boolean
}

interface ThreadDetail {
  thread: EmailThread
  messages: EmailMessage[]
  activity: unknown[]
}

interface TranslationState {
  loading: boolean
  language: string | null
  isEnglish: boolean | null
  translation: string | null
}

function hasNonAscii(text: string): boolean {
  return /[^\x00-\x7F]/.test(text)
}

const STATUS_COLORS: Record<string, string> = {
  open:           'bg-blue-500/10 text-blue-400 border-blue-500/20',
  confirmed:      'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  pending_review: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  escalated:      'bg-red-500/10 text-red-400 border-red-500/20',
  closed:         'bg-ui-hover text-ui-text-2 border-ui-border',
}

const STATUS_TABS = ['all', 'open', 'pending_review', 'confirmed', 'escalated', 'closed']

// ── Hotel world time (12× speed) ──────────────────────────────────────────────
const _HW_ANCHOR_MS = new Date('2026-07-21T00:00:00Z').getTime()

function hotelNowMs(): number {
  return _HW_ANCHOR_MS + (Date.now() - _HW_ANCHOR_MS) * 12
}

// SLA limits in hotel-world minutes
const SLA_LIMITS: Record<string, number> = {
  open:           4  * 60,   // 4 hotel-hours  — needs first response
  pending_review: 2  * 60,   // 2 hotel-hours  — needs staff review
  confirmed:      24 * 60,   // 24 hotel-hours — needs booking conversion
  escalated:      1  * 60,   // 1 hotel-hour   — urgent
}

function fmtHotelDuration(mins: number): string {
  if (mins < 60)  return `${Math.round(mins)}m`
  if (mins < 1440) return `${(mins / 60).toFixed(1)}h`
  return `${(mins / 1440).toFixed(1)}d`
}

const SLA_LABELS: Record<string, string> = {
  open:           'First response needed',
  pending_review: 'Awaiting staff review',
  confirmed:      'Booking conversion due',
  escalated:      'Urgent — escalated',
}

function SlaBar({ status, updatedAt }: { status: string; updatedAt: string }) {
  const limit = SLA_LIMITS[status]
  const [now, setNow] = useState(hotelNowMs)

  useEffect(() => {
    if (!limit) return
    const id = setInterval(() => setNow(hotelNowMs()), 5000)
    return () => clearInterval(id)
  }, [limit])

  if (!limit) return null

  const elapsed   = (now - new Date(updatedAt).getTime()) / 60000
  const pct       = Math.min(elapsed / limit, 1)
  const remaining = Math.max(0, limit - elapsed)
  const overdue   = elapsed > limit

  const theme = overdue
    ? { bar: 'bg-red-500', track: 'bg-red-500/15', text: 'text-red-400', border: 'border-red-500/20', bg: 'bg-red-500/5' }
    : pct >= 0.75
    ? { bar: 'bg-amber-400', track: 'bg-amber-400/15', text: 'text-amber-400', border: 'border-amber-500/20', bg: 'bg-amber-500/5' }
    : { bar: 'bg-emerald-500', track: 'bg-emerald-500/15', text: 'text-emerald-400', border: 'border-emerald-500/20', bg: 'bg-emerald-500/5' }

  return (
    <div className={`flex-shrink-0 px-5 py-2.5 border-b ${theme.border} ${theme.bg}`}>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-1.5">
          <Clock className={`w-3 h-3 ${theme.text}`} />
          <span className={`text-[11px] font-medium ${theme.text}`}>
            SLA — {SLA_LABELS[status] ?? status}
          </span>
        </div>
        <span className={`text-[11px] font-semibold tabular-nums ${theme.text}`}>
          {overdue
            ? `${fmtHotelDuration(elapsed)} overdue`
            : `${fmtHotelDuration(remaining)} left of ${fmtHotelDuration(limit)}`}
        </span>
      </div>
      <div className={`h-1 rounded-full ${theme.track} overflow-hidden`}>
        <div
          className={`h-full rounded-full transition-all duration-500 ${theme.bar}`}
          style={{ width: `${Math.round(pct * 100)}%` }}
        />
      </div>
    </div>
  )
}

function SlaChip({ status, updatedAt }: { status: string; updatedAt: string }) {
  const limit = SLA_LIMITS[status]
  const [now, setNow] = useState(hotelNowMs)

  useEffect(() => {
    if (!limit) return
    // 5 real-seconds = 60 hotel-seconds = 1 hotel-minute per tick
    const id = setInterval(() => setNow(hotelNowMs()), 5000)
    return () => clearInterval(id)
  }, [limit])

  if (!limit) return null

  const tsMs      = new Date(updatedAt).getTime()
  const elapsed   = (now - tsMs) / 60000
  const pct       = elapsed / limit
  const remaining = Math.max(0, limit - elapsed)

  const color = pct >= 1
    ? 'border-red-500/40 bg-red-500/10 text-red-400'
    : pct >= 0.75
    ? 'border-amber-500/40 bg-amber-500/10 text-amber-400'
    : 'border-emerald-500/30 bg-emerald-500/8 text-emerald-400'

  const label = pct >= 1
    ? `${fmtHotelDuration(elapsed)} (overdue)`
    : `${fmtHotelDuration(remaining)} left`

  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border ${color}`}>
      <Clock className="w-2.5 h-2.5 shrink-0" />
      {label}
    </span>
  )
}

function formatTime(isoStr: string | null): string {
  if (!isoStr) return ''
  const d = new Date(isoStr)
  const diffMs = hotelNowMs() - d.getTime()
  if (diffMs <= 0) return 'just now'
  const diffMins = diffMs / 60000
  if (diffMins < 60) return `${Math.floor(diffMins)}m ago`
  const diffHrs = diffMs / 3600000
  if (diffHrs < 24) return `${Math.floor(diffHrs)}h ago`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function SimulateModal({ onClose, onSent }: { onClose: () => void; onSent: (res: unknown) => void }) {
  const [form, setForm] = useState({ from_email: '', subject: '', body: '' })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setSending(true); setError('')
    try {
      const r = await fetch('/api/email/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      const d = await r.json()
      if (!r.ok) { setError(d.detail ?? 'Error'); return }
      onSent(d)
      onClose()
    } catch { setError('Network error') }
    finally { setSending(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-ui-surface border border-ui-border rounded-2xl p-6 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base font-semibold text-ui-text flex items-center gap-2">
            <Zap className="w-4 h-4 text-ui-accent" /> Simulate Inbound Email
          </h2>
          <button onClick={onClose} className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-ui-hover text-ui-text-2">
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">From Email *</label>
            <input
              required type="email"
              value={form.from_email}
              onChange={e => setForm(f => ({ ...f, from_email: e.target.value }))}
              placeholder="guest@example.com"
              className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">Subject *</label>
            <input
              required
              value={form.subject}
              onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
              placeholder="Room Reservation Request"
              className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
          </div>
          <div>
            <label className="block text-xs text-ui-text-2 mb-1">Message Body *</label>
            <textarea
              required rows={5}
              value={form.body}
              onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
              placeholder="Hello, I'd like to book a Deluxe room for 2 adults from August 5-10..."
              className="w-full px-2.5 py-1.5 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text focus:outline-none focus:ring-2 focus:ring-ui-accent/40 resize-none"
            />
          </div>
          {error && (
            <div className="flex items-center gap-2 text-xs text-red-400 bg-red-400/10 border border-red-400/20 rounded-lg px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />{error}
            </div>
          )}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={onClose}
              className="flex-1 py-2 text-sm rounded-lg border border-ui-border bg-ui-hover text-ui-text-2 hover:text-ui-text">
              Cancel
            </button>
            <button type="submit" disabled={sending}
              className="flex-1 py-2 text-sm rounded-lg bg-ui-accent text-ui-on-accent font-medium hover:opacity-90 disabled:opacity-50">
              {sending ? 'Sending...' : 'Send Test Email'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const PER_PAGE = 50

export function EmailThreadsPage() {
  const [threads, setThreads] = useState<EmailThread[]>([])
  const [loading, setLoading] = useState(true)
  const [statusTab, setStatusTab] = useState('all')
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [inputValue, setInputValue] = useState('')
  const [search, setSearch] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [selectedThread, setSelectedThread] = useState<string | null>(null)
  const [threadDetail, setThreadDetail] = useState<ThreadDetail | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [replySending, setReplySending] = useState(false)
  const [showSimulate, setShowSimulate] = useState(false)
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)
  const [translations, setTranslations] = useState<Record<string, TranslationState>>({})
  const autoTranslatedRef = useRef<Set<string>>(new Set())

  const loadThreads = useCallback(async (pg = page) => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(pg), per_page: String(PER_PAGE) })
      if (statusTab !== 'all') params.set('status', statusTab)
      if (search.trim()) params.set('search', search.trim())
      const r = await fetch(`/api/email/threads?${params}`)
      if (r.ok) {
        const d = await r.json()
        setThreads(d.threads ?? [])
        setTotal(d.total ?? 0)
      }
    } finally {
      setLoading(false)
    }
  }, [statusTab, page, search])

  const loadThreadDetail = useCallback(async (tid: string) => {
    try {
      const r = await fetch(`/api/email/threads/${tid}`)
      if (r.ok) {
        const d: ThreadDetail = await r.json()
        setThreadDetail(d)
      }
    } catch { /* ignore */ }
  }, [])

  function handleSearchInput(val: string) {
    setInputValue(val)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setSearch(val)
      setPage(1)
    }, 400)
  }

  function clearSearch() {
    setInputValue('')
    setSearch('')
    setPage(1)
  }

  useEffect(() => {
    setPage(1)
  }, [statusTab])

  useEffect(() => {
    loadThreads(page)
    const id = setInterval(() => loadThreads(page), 30000)
    return () => clearInterval(id)
  }, [loadThreads])

  useEffect(() => {
    if (selectedThread) {
      setTranslations({})
      autoTranslatedRef.current = new Set()
      loadThreadDetail(selectedThread)
    }
  }, [selectedThread, loadThreadDetail])

  async function handleTranslate(messageId: string, text: string) {
    setTranslations(prev => ({ ...prev, [messageId]: { loading: true, language: null, isEnglish: null, translation: null } }))
    try {
      const r = await fetch('/api/email/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      })
      const d = await r.json()
      if (r.ok) {
        setTranslations(prev => ({
          ...prev,
          [messageId]: { loading: false, language: d.language, isEnglish: d.is_english, translation: d.translation },
        }))
      } else {
        setTranslations(prev => ({ ...prev, [messageId]: { loading: false, language: null, isEnglish: null, translation: null } }))
        setNotification({ type: 'error', msg: d.detail ?? 'Translation failed' })
        setTimeout(() => setNotification(null), 3000)
      }
    } catch {
      setTranslations(prev => ({ ...prev, [messageId]: { loading: false, language: null, isEnglish: null, translation: null } }))
    }
  }

  // Auto-translate messages that have non-ASCII text but no pre-stored translation
  useEffect(() => {
    if (!threadDetail) return
    threadDetail.messages.forEach(msg => {
      // Pre-stored translation from DB — no API call needed
      if (msg.body_text_en) {
        setTranslations(prev => ({
          ...prev,
          [msg.message_id]: { loading: false, language: msg.lang, isEnglish: false, translation: msg.body_text_en },
        }))
        return
      }
      // Already confirmed English during backfill — skip real-time detection
      if (msg.lang === 'English') return
      // Fallback: older messages without stored translation — call API
      const body = msg.body_text || ''
      if (!body || !hasNonAscii(body)) return
      if (autoTranslatedRef.current.has(msg.message_id)) return
      autoTranslatedRef.current.add(msg.message_id)
      handleTranslate(msg.message_id, body)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadDetail?.thread.thread_id, threadDetail?.messages.length])

  async function handleTakeOver() {
    if (!selectedThread) return
    const r = await fetch(`/api/email/threads/${selectedThread}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'open', staff_owned: true }),
    })
    if (r.ok) {
      loadThreadDetail(selectedThread)
      loadThreads()
      setNotification({ type: 'success', msg: 'Thread taken over — AI agent paused' })
      setTimeout(() => setNotification(null), 3000)
    }
  }

  async function handleHandBack() {
    if (!selectedThread) return
    const r = await fetch(`/api/email/threads/${selectedThread}/handback`, { method: 'POST' })
    if (r.ok) {
      loadThreadDetail(selectedThread)
      loadThreads()
      setNotification({ type: 'success', msg: 'Thread returned to AI agent' })
      setTimeout(() => setNotification(null), 3000)
    }
  }

  const [simulatingReply, setSimulatingReply] = useState(false)

  async function handleSimulateGuestReply() {
    if (!selectedThread) return
    setSimulatingReply(true)
    try {
      const r = await fetch(`/api/email/threads/${selectedThread}/simulate-reply`, { method: 'POST' })
      const d = await r.json()
      if (r.ok) {
        setNotification({ type: 'success', msg: 'Guest follow-up generated' })
        setTimeout(() => setNotification(null), 3000)
        loadThreadDetail(selectedThread)
        loadThreads()
      } else {
        setNotification({ type: 'error', msg: d.detail ?? 'Failed to simulate reply' })
        setTimeout(() => setNotification(null), 4000)
      }
    } catch {
      setNotification({ type: 'error', msg: 'Network error' })
      setTimeout(() => setNotification(null), 3000)
    } finally {
      setSimulatingReply(false)
    }
  }

  async function handleSendReply() {
    if (!selectedThread || !replyBody.trim()) return
    setReplySending(true)
    try {
      const r = await fetch(`/api/email/threads/${selectedThread}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: replyBody }),
      })
      await r.json()
      setReplyBody('')
      loadThreadDetail(selectedThread)
      loadThreads()
      setNotification({ type: 'success', msg: 'Reply sent' })
    } catch {
      setNotification({ type: 'error', msg: 'Network error' })
    } finally {
      setReplySending(false)
      setTimeout(() => setNotification(null), 3000)
    }
  }

  function handleSimulateSent(res: unknown) {
    const r = res as { thread_id?: string; status?: string }
    setNotification({ type: 'success', msg: `Email processed · thread ${r.thread_id ?? ''}` })
    setTimeout(() => setNotification(null), 4000)
    loadThreads()
    if (r.thread_id) {
      setSelectedThread(r.thread_id)
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex-shrink-0 px-6 pt-5 pb-0 border-b border-ui-border bg-ui-surface">
        <div className="flex items-center justify-between mb-3">
          <PageHeader
            title="Email Inbox"
            subtitle="reservations@theresort.com"
          />
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSimulate(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
            >
              <Zap className="w-3.5 h-3.5" /> Simulate Email
            </button>
            <button
              onClick={() => loadThreads(page)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-ui-border bg-ui-hover text-ui-text-2 hover:text-ui-text"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Status tabs */}
        <div className="flex gap-0.5">
          {STATUS_TABS.map(t => (
            <button
              key={t}
              onClick={() => setStatusTab(t)}
              className={`px-3 py-2 text-xs font-medium capitalize border-b-2 transition-colors ${
                statusTab === t
                  ? 'border-ui-accent text-ui-accent'
                  : 'border-transparent text-ui-text-2 hover:text-ui-text'
              }`}
            >
              {t.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        {/* Search bar */}
        <div className="relative flex items-center mt-2 mb-3">
          <Search className="absolute left-3 w-3.5 h-3.5 text-ui-text-2 pointer-events-none" />
          <input
            type="text"
            value={inputValue}
            onChange={e => handleSearchInput(e.target.value)}
            placeholder="Search by email, name, or subject…"
            className="w-full h-8 pl-8 pr-8 text-sm bg-ui-bg border border-ui-border rounded-lg text-ui-text placeholder:text-ui-text-2 focus:outline-none focus:ring-1 focus:ring-ui-accent"
          />
          {inputValue && (
            <button
              onClick={clearSearch}
              className="absolute right-2 w-5 h-5 flex items-center justify-center rounded text-ui-text-2 hover:text-ui-text hover:bg-ui-hover"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Notification */}
      {notification && (
        <div className={`flex-shrink-0 flex items-center gap-2 px-6 py-2 text-sm ${
          notification.type === 'success'
            ? 'bg-emerald-500/10 text-emerald-400 border-b border-emerald-500/20'
            : 'bg-red-500/10 text-red-400 border-b border-red-500/20'
        }`}>
          {notification.type === 'success'
            ? <CheckCircle2 className="w-4 h-4" />
            : <AlertCircle className="w-4 h-4" />}
          {notification.msg}
        </div>
      )}

      {/* Two-panel layout */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Thread list */}
        <div className="w-2/5 flex-shrink-0 border-r border-ui-border flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto">
            {loading && threads.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-ui-text-2 text-sm">Loading...</div>
            ) : threads.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-2">
                <Mail className="w-10 h-10 text-ui-border" />
                <p className="text-ui-text-2 text-sm">No email threads yet</p>
                <p className="text-ui-text-2 text-xs">Try sending a simulated email above</p>
              </div>
            ) : (
              <div>
                {threads.map(thread => (
                  <button
                    key={thread.thread_id}
                    onClick={() => setSelectedThread(thread.thread_id)}
                    className={`w-full text-left px-4 py-3 border-b border-ui-border hover:bg-ui-hover transition-colors ${
                      selectedThread === thread.thread_id ? 'bg-ui-accent/5 border-l-2 border-l-ui-accent' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {/* Unread dot */}
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
                          thread.staff_owned ? 'bg-amber-400' :
                          thread.status === 'open' || thread.status === 'pending_review'
                            ? 'bg-ui-accent' : 'bg-transparent'
                        }`} />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ui-text truncate">{thread.guest_email}</p>
                          <p className="text-xs text-ui-text-2 truncate">{thread.subject || '(no subject)'}</p>
                        </div>
                      </div>
                      <div className="flex-shrink-0 text-right">
                        <div className="flex items-center gap-1 justify-end flex-wrap">
                          {thread.staff_owned && (
                            <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium border border-amber-500/30 bg-amber-500/10 text-amber-400">
                              Staff
                            </span>
                          )}
                          <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium border ${STATUS_COLORS[thread.status] ?? STATUS_COLORS.closed}`}>
                            {thread.status.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 justify-end mt-0.5">
                          <SlaChip status={thread.status} updatedAt={thread.updated_at} />
                        </div>
                        <p className="text-[11px] text-ui-text-2 mt-0.5">{formatTime(thread.last_message_at)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 mt-1 ml-4">
                      <MessageSquare className="w-3 h-3 text-ui-text-2" />
                      <span className="text-[11px] text-ui-text-2">{thread.message_count} messages</span>
                      {thread.reservation_id && (
                        <>
                          <ChevronRight className="w-3 h-3 text-ui-text-2" />
                          <span className="text-[11px] font-mono text-ui-accent">{thread.reservation_id}</span>
                        </>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Pagination bar */}
          {total > 0 && (
            <div className="flex-shrink-0 flex items-center justify-between px-3 py-2 border-t border-ui-border bg-ui-surface">
              <span className="text-[11px] text-ui-text-2 tabular-nums">
                {((page - 1) * PER_PAGE) + 1}–{Math.min(page * PER_PAGE, total)} of {total}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => { const p = page - 1; setPage(p); loadThreads(p) }}
                  disabled={page <= 1 || loading}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-ui-hover text-ui-text-2 disabled:opacity-30"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] text-ui-text tabular-nums px-1">
                  {page} / {Math.ceil(total / PER_PAGE)}
                </span>
                <button
                  onClick={() => { const p = page + 1; setPage(p); loadThreads(p) }}
                  disabled={page >= Math.ceil(total / PER_PAGE) || loading}
                  className="w-6 h-6 flex items-center justify-center rounded hover:bg-ui-hover text-ui-text-2 disabled:opacity-30"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Thread detail */}
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {!selectedThread ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-ui-text-2">
              <Mail className="w-12 h-12 text-ui-border" />
              <p className="text-sm">Select a thread to view conversation</p>
            </div>
          ) : !threadDetail ? (
            <div className="flex items-center justify-center h-full text-ui-text-2 text-sm">Loading thread...</div>
          ) : (
            <>
              {/* Thread header */}
              <div className="flex-shrink-0 px-5 py-3 border-b border-ui-border bg-ui-surface">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold text-ui-text truncate">{threadDetail.thread.guest_email}</p>
                      <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-medium border ${STATUS_COLORS[threadDetail.thread.status] ?? STATUS_COLORS.closed}`}>
                        {threadDetail.thread.status.replace(/_/g, ' ')}
                      </span>
                      <SlaChip status={threadDetail.thread.status} updatedAt={threadDetail.thread.updated_at} />
                    </div>
                    <p className="text-xs text-ui-text-2 mt-0.5">{threadDetail.thread.subject || '(no subject)'}</p>
                    {threadDetail.thread.reservation_id && (
                      <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono bg-ui-hover border border-ui-border text-ui-accent">
                        Reservation: {threadDetail.thread.reservation_id}
                      </span>
                    )}
                  </div>
                  {threadDetail.thread.staff_owned ? (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        onClick={handleSimulateGuestReply}
                        disabled={simulatingReply}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-violet-500/30 bg-violet-500/10 text-violet-400 hover:bg-violet-500/20 disabled:opacity-50"
                      >
                        <Bot className="w-3.5 h-3.5" />
                        {simulatingReply ? 'Generating…' : 'Simulate Guest Reply'}
                      </button>
                      <button
                        onClick={handleHandBack}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                      >
                        <Cpu className="w-3.5 h-3.5" /> Hand Back to AI
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={handleTakeOver}
                      className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-ui-border bg-ui-hover text-ui-text-2 hover:text-ui-text"
                    >
                      <User className="w-3.5 h-3.5" /> Take Over
                    </button>
                  )}
                </div>
              </div>

              {/* SLA countdown bar */}
              <SlaBar status={threadDetail.thread.status} updatedAt={threadDetail.thread.updated_at} />

              {/* Staff ownership banner */}
              {threadDetail.thread.staff_owned && (
                <div className="flex-shrink-0 flex items-center gap-2 px-5 py-2 bg-amber-500/5 border-b border-amber-500/20 text-xs text-amber-400">
                  <User className="w-3.5 h-3.5" />
                  <span>Staff-owned — AI agent is paused for this thread. Replies go directly to guest.</span>
                </div>
              )}

              {/* Messages */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
                {threadDetail.messages.length === 0 ? (
                  <div className="text-center text-ui-text-2 text-sm py-8">No messages in this thread</div>
                ) : (
                  threadDetail.messages.map(msg => {
                    const isInbound = msg.direction === 'inbound'
                    const tr = translations[msg.message_id]
                    const body = msg.body_text || '(empty)'
                    return (
                      <div key={msg.message_id} className={`flex ${isInbound ? 'justify-start' : 'justify-end'}`}>
                        <div className={`max-w-[80%] rounded-xl px-4 py-3 ${
                          isInbound
                            ? 'bg-ui-hover border border-ui-border'
                            : 'bg-ui-accent/10 border border-ui-accent/20'
                        }`}>
                          <div className="flex items-center gap-2 mb-1.5">
                            {isInbound
                              ? <User className="w-3.5 h-3.5 text-ui-text-2" />
                              : <Cpu className="w-3.5 h-3.5 text-ui-accent" />}
                            <span className="text-[11px] font-medium text-ui-text-2">
                              {msg.from_address}
                            </span>
                            <Clock className="w-3 h-3 text-ui-text-2" />
                            <span className="text-[11px] text-ui-text-2" title={msg.sent_at}>
                              {formatTime(msg.sent_at)}
                            </span>
                          </div>

                          <p className="text-sm text-ui-text whitespace-pre-wrap break-words">{body}</p>

                          {/* Translation box — auto-shown for non-English inbound messages */}
                          {tr?.loading && (
                            <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-violet-400/70">
                              <RefreshCw className="w-3 h-3 animate-spin" />
                              Detecting language…
                            </div>
                          )}
                          {tr && !tr.loading && !tr.isEnglish && tr.translation && (
                            <div className="mt-3 rounded-lg border border-violet-500/25 bg-violet-500/8 overflow-hidden">
                              <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-violet-500/20 bg-violet-500/10">
                                <Languages className="w-3 h-3 text-violet-400" />
                                <span className="text-[10px] font-semibold text-violet-400 uppercase tracking-wide">
                                  {tr.language} — English translation
                                </span>
                              </div>
                              <p className="px-3 py-2 text-sm text-ui-text whitespace-pre-wrap break-words">
                                {tr.translation}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              {/* Reply box */}
              <div className="flex-shrink-0 border-t border-ui-border px-5 py-3 bg-ui-surface">
                <textarea
                  value={replyBody}
                  onChange={e => setReplyBody(e.target.value)}
                  placeholder="Type your reply..."
                  rows={3}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40 resize-none"
                />
                <div className="flex justify-end mt-2">
                  <button
                    onClick={handleSendReply}
                    disabled={!replyBody.trim() || replySending}
                    className="flex items-center gap-1.5 px-4 py-1.5 text-sm rounded-lg bg-ui-accent text-ui-on-accent font-medium hover:opacity-90 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {replySending ? 'Sending...' : 'Send Reply'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {showSimulate && (
        <SimulateModal onClose={() => setShowSimulate(false)} onSent={handleSimulateSent} />
      )}
    </div>
  )
}
