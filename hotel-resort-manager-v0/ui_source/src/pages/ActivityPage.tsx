import { useState, useEffect, useCallback, useRef } from 'react'
import {
  Mail, LogIn, LogOut, Cpu, User, Settings, RefreshCw,
  ChevronDown, ChevronUp, ExternalLink, Activity as ActivityIcon,
  Search, X, CalendarPlus, CalendarX, Star, MessageSquare,
  AlertTriangle, ArrowUp,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'

/* ── Types ─────────────────────────────────────────────────────────────── */
interface ActivityEntry {
  id: string
  reservation_id: string | null
  thread_id: string | null
  timestamp: string
  event_type: string
  actor: string
  actor_type: string
  channel: string
  summary: string
  details: Record<string, unknown> | string | null
}
interface ActivityResponse { total: number; items: ActivityEntry[] }

/* ── Event metadata ─────────────────────────────────────────────────────── */
const EVENT_META: Record<string, { icon: React.ReactNode; label: string; ring: string; text: string; bg: string }> = {
  email_received:       { icon: <Mail className="w-3.5 h-3.5" />,          label: 'Email In',    ring: 'border-blue-500/30',   text: 'text-blue-400',    bg: 'bg-blue-500/10' },
  email_sent:           { icon: <Mail className="w-3.5 h-3.5" />,          label: 'Email Out',   ring: 'border-emerald-500/30',text: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  reservation_created:  { icon: <CalendarPlus className="w-3.5 h-3.5" />,  label: 'New Booking', ring: 'border-violet-500/30', text: 'text-violet-400',  bg: 'bg-violet-500/10' },
  reservation_modified: { icon: <Settings className="w-3.5 h-3.5" />,      label: 'Modified',    ring: 'border-amber-500/30',  text: 'text-amber-400',   bg: 'bg-amber-500/10' },
  checked_in:           { icon: <LogIn className="w-3.5 h-3.5" />,         label: 'Check-in',    ring: 'border-emerald-500/30',text: 'text-emerald-400', bg: 'bg-emerald-500/10' },
  checked_out:          { icon: <LogOut className="w-3.5 h-3.5" />,        label: 'Check-out',   ring: 'border-orange-500/30', text: 'text-orange-400',  bg: 'bg-orange-500/10' },
  agent_action:         { icon: <Cpu className="w-3.5 h-3.5" />,           label: 'AI Agent',    ring: 'border-purple-500/30', text: 'text-purple-400',  bg: 'bg-purple-500/10' },
  staff_note:           { icon: <MessageSquare className="w-3.5 h-3.5" />, label: 'Staff Note',  ring: 'border-sky-500/30',    text: 'text-sky-400',     bg: 'bg-sky-500/10' },
  escalated:            { icon: <AlertTriangle className="w-3.5 h-3.5" />, label: 'Escalated',   ring: 'border-red-500/30',    text: 'text-red-400',     bg: 'bg-red-500/10' },
  upsell_offered:       { icon: <Star className="w-3.5 h-3.5" />,          label: 'Upsell',      ring: 'border-yellow-500/30', text: 'text-yellow-400',  bg: 'bg-yellow-500/10' },
  cancelled:            { icon: <CalendarX className="w-3.5 h-3.5" />,     label: 'Cancelled',   ring: 'border-red-500/30',    text: 'text-red-400',     bg: 'bg-red-500/10' },
}
const DEFAULT_META = { icon: <User className="w-3.5 h-3.5" />, label: 'Event', ring: 'border-ui-border', text: 'text-ui-text-2', bg: 'bg-ui-hover' }

const ACTOR_BADGE: Record<string, string> = {
  agent:  'bg-purple-500/10 text-purple-400 border-purple-500/20',
  staff:  'bg-blue-500/10 text-blue-400 border-blue-500/20',
  guest:  'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  system: 'bg-ui-hover text-ui-text-2 border-ui-border',
}

const CATEGORY_FILTERS = [
  { id: 'all',          label: 'All',          types: null as string[] | null },
  { id: 'email',        label: 'Email',         types: ['email_received', 'email_sent'] },
  { id: 'reservations', label: 'Reservations',  types: ['reservation_created', 'reservation_modified', 'cancelled'] },
  { id: 'checkins',     label: 'Check-in/out',  types: ['checked_in', 'checked_out'] },
  { id: 'agent',        label: 'AI Agent',      types: ['agent_action'] },
  { id: 'staff',        label: 'Staff',         types: ['staff_note', 'upsell_offered', 'escalated'] },
]

const THREAD_TYPES = new Set(['email_received', 'email_sent', 'agent_action'])

/* ── Helpers ────────────────────────────────────────────────────────────── */
function relTime(iso: string, now: string): string {
  const diff = new Date(now).getTime() - new Date(iso).getTime()
  if (diff < 60_000)     return 'just now'
  if (diff < 3_600_000)  return `${Math.floor(diff / 60_000)}m ago`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`
  return `${Math.floor(diff / 86_400_000)}d ago`
}

function fmtAbs(iso: string) {
  try { return new Date(iso).toLocaleString() } catch { return iso }
}

function clean(s: string) { return s.replace(/^\[SIM\]\s*/i, '') }

function emailPreview(d: Record<string, unknown> | string | null): string | null {
  if (!d || typeof d === 'string') return null
  const v = ((d as Record<string, string>).body_preview || (d as Record<string, string>).reply_preview) ?? ''
  return v ? v.slice(0, 180).replace(/\n+/g, ' ').trim() : null
}

function agentTools(d: Record<string, unknown> | string | null): string[] {
  if (!d || typeof d === 'string') return []
  const actions = (d as Record<string, unknown>).actions
  if (!Array.isArray(actions)) return []
  return actions.map((a: unknown) => {
    if (typeof a === 'string') return a.match(/tool=([^;,}]+)/)?.[1]?.trim() ?? ''
    if (typeof a === 'object' && a) return String((a as Record<string, unknown>).tool ?? '')
    return ''
  }).filter(Boolean)
}

/* ── Timeline builder ───────────────────────────────────────────────────── */
interface ThreadGroup { thread_id: string; events: ActivityEntry[]; primary: ActivityEntry }
type TRow =
  | { kind: 'day';    date: string; label: string }
  | { kind: 'thread'; group: ThreadGroup }
  | { kind: 'event';  event: ActivityEntry }

function buildTimeline(items: ActivityEntry[], hotelNow: string): TRow[] {
  const today     = hotelNow.slice(0, 10)
  const yesterday = new Date(new Date(hotelNow).getTime() - 86_400_000).toISOString().slice(0, 10)

  function dayLabel(d: string) {
    if (d === today)     return 'Today'
    if (d === yesterday) return 'Yesterday'
    return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  }

  // Pre-group thread events
  const threadMap = new Map<string, ActivityEntry[]>()
  for (const it of items) {
    if (it.thread_id && THREAD_TYPES.has(it.event_type)) {
      const g = threadMap.get(it.thread_id) ?? []
      g.push(it)
      threadMap.set(it.thread_id, g)
    }
  }

  const rows: TRow[] = []
  let lastDate = ''
  const emitted = new Set<string>() // thread_ids already emitted

  for (const item of items) {
    const isThread = !!(item.thread_id && THREAD_TYPES.has(item.event_type))

    if (isThread) {
      if (emitted.has(item.thread_id!)) continue
      emitted.add(item.thread_id!)
    }

    const date = item.timestamp.slice(0, 10)
    if (date !== lastDate) {
      rows.push({ kind: 'day', date, label: dayLabel(date) })
      lastDate = date
    }

    if (isThread) {
      const events = threadMap.get(item.thread_id!)!
      rows.push({ kind: 'thread', group: { thread_id: item.thread_id!, events, primary: events[0] } })
    } else {
      rows.push({ kind: 'event', event: item })
    }
  }
  return rows
}

/* ── Sub-components ─────────────────────────────────────────────────────── */
function RawExpander({ details }: { details: Record<string, unknown> | string | null }) {
  const [open, setOpen] = useState(false)
  if (!details) return null
  const str = typeof details === 'string' ? details : JSON.stringify(details, null, 2)
  return (
    <div className="mt-1.5">
      <button onClick={() => setOpen(v => !v)} className="flex items-center gap-1 text-[11px] text-ui-accent hover:underline">
        {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        {open ? 'Hide raw' : 'Raw data'}
      </button>
      {open && (
        <pre className="mt-1.5 p-2.5 text-[10px] font-mono bg-black/20 rounded-lg border border-ui-border text-ui-text-2 overflow-x-auto max-h-40 whitespace-pre-wrap break-all">
          {str}
        </pre>
      )}
    </div>
  )
}

function EventCard({
  item, hotelNow, onNavigate, compact = false,
}: {
  item: ActivityEntry; hotelNow: string; onNavigate?: (p: string) => void; compact?: boolean
}) {
  const m  = EVENT_META[item.event_type] ?? DEFAULT_META
  const ac = ACTOR_BADGE[item.actor_type] ?? ACTOR_BADGE.system
  const ep = emailPreview(item.details)
  const at = agentTools(item.details)

  return (
    <div className="flex gap-3 py-2.5">
      <div className={`flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center border ${m.ring} ${m.bg} ${m.text}`}>
        {m.icon}
      </div>
      <div className="flex-1 min-w-0">
        {/* Summary row */}
        <div className="flex items-start gap-2 flex-wrap">
          <span className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-ui-text leading-snug flex-1 min-w-0`}>
            {clean(item.summary)}
          </span>
          <div className="flex items-center gap-1.5 flex-shrink-0 mt-px">
            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${ac}`}>
              {item.actor.split('@')[0].slice(0, 20)}
            </span>
            {item.reservation_id && (
              <button
                onClick={() => onNavigate?.('reservations')}
                className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-mono bg-ui-hover border border-ui-border text-ui-text-2 hover:text-ui-accent hover:border-ui-accent/30 transition-colors"
              >
                {item.reservation_id.slice(0, 8)}
                <ExternalLink className="w-2.5 h-2.5" />
              </button>
            )}
            <span className="text-[11px] text-ui-text-2 tabular-nums" title={fmtAbs(item.timestamp)}>
              {relTime(item.timestamp, hotelNow)}
            </span>
          </div>
        </div>

        {/* Type pill */}
        <div className="flex items-center gap-2 mt-0.5">
          <span className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded border ${m.ring} ${m.bg} ${m.text}`}>
            {m.label}
          </span>
          {item.channel && item.channel !== 'email' && (
            <span className="text-[11px] text-ui-text-2 capitalize">{item.channel}</span>
          )}
        </div>

        {/* Email body preview */}
        {!compact && ep && (
          <p className="mt-1.5 text-[11px] text-ui-text-2 leading-relaxed bg-ui-hover/60 rounded-lg px-2.5 py-1.5 border border-ui-border/50 line-clamp-2">
            {ep}
          </p>
        )}

        {/* Agent tool chips */}
        {!compact && at.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {at.map(t => (
              <span key={t} className="text-[10px] font-mono bg-purple-500/10 text-purple-400 border border-purple-500/20 px-1.5 py-0.5 rounded">
                {t}()
              </span>
            ))}
          </div>
        )}

        {!compact && <RawExpander details={item.details} />}
      </div>
    </div>
  )
}

function ThreadCard({ group, hotelNow, onNavigate }: { group: ThreadGroup; hotelNow: string; onNavigate?: (p: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const primary = group.primary
  const ep = emailPreview(primary.details)
  const guests = [...new Set(
    group.events.filter(e => e.actor_type === 'guest' && e.actor.includes('@')).map(e => e.actor.split('@')[0])
  )].slice(0, 2)
  const emailCount  = group.events.filter(e => ['email_received', 'email_sent'].includes(e.event_type)).length
  const agentCount  = group.events.filter(e => e.event_type === 'agent_action').length
  const hasBooking  = group.events.some(e => e.reservation_id)

  return (
    <div className={`rounded-xl border transition-all ${expanded ? 'border-blue-500/30 bg-blue-500/3' : 'border-ui-border bg-ui-surface hover:border-ui-border/60'}`}>
      {/* Header row — click to expand */}
      <button className="w-full text-left px-4 pt-3 pb-2" onClick={() => setExpanded(v => !v)}>
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 w-7 h-7 rounded-full flex items-center justify-center border border-blue-500/30 bg-blue-500/10 text-blue-400 mt-0.5">
            <Mail className="w-3.5 h-3.5" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start gap-2 flex-wrap">
              <span className="text-sm font-medium text-ui-text leading-snug flex-1 min-w-0 truncate">
                {clean(primary.summary)}
              </span>
              <div className="flex items-center gap-1.5 flex-shrink-0 mt-px">
                {hasBooking && (
                  <span className="text-[10px] bg-violet-500/10 text-violet-400 border border-violet-500/20 px-1.5 py-0.5 rounded font-medium">booked</span>
                )}
                <span className="text-[10px] bg-ui-hover border border-ui-border text-ui-text-2 px-1.5 py-0.5 rounded font-medium tabular-nums">
                  {group.events.length} events
                </span>
                <span className="text-[11px] text-ui-text-2 tabular-nums" title={fmtAbs(primary.timestamp)}>
                  {relTime(primary.timestamp, hotelNow)}
                </span>
                {expanded
                  ? <ChevronUp className="w-3.5 h-3.5 text-ui-text-2" />
                  : <ChevronDown className="w-3.5 h-3.5 text-ui-text-2" />}
              </div>
            </div>

            {/* Thread meta pills */}
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              {guests.map(g => (
                <span key={g} className="text-[10px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-1.5 py-0.5 rounded">
                  {g}
                </span>
              ))}
              <span className="text-[10px] text-ui-text-2">{emailCount} emails · {agentCount} AI actions</span>
            </div>

            {/* Collapsed preview */}
            {!expanded && ep && (
              <p className="mt-1 text-[11px] text-ui-text-2 line-clamp-1 pr-2">{ep}</p>
            )}
          </div>
        </div>
      </button>

      {/* Expanded events */}
      {expanded && (
        <div className="border-t border-blue-500/10 divide-y divide-ui-border/40 px-4">
          {group.events.map(ev => (
            <EventCard key={ev.id} item={ev} hotelNow={hotelNow} onNavigate={onNavigate} compact />
          ))}
        </div>
      )}
    </div>
  )
}

/* ── Sparkline ───────────────────────────────────────────────────────────── */
function Sparkline({ items, hotelNow }: { items: ActivityEntry[]; hotelNow: string }) {
  const now = new Date(hotelNow).getTime()
  const buckets = Array.from({ length: 12 }, (_, i) => {
    const start = now - (11 - i) * 3_600_000
    const end   = start + 3_600_000
    const count = items.filter(ev => {
      const t = new Date(ev.timestamp).getTime()
      return t >= start && t < end
    }).length
    return { hour: new Date(start).getHours(), count }
  })
  const max = Math.max(...buckets.map(b => b.count), 1)
  return (
    <div className="flex items-end gap-0.5 h-7">
      {buckets.map((b, i) => (
        <div
          key={i}
          title={`${b.hour}:00 — ${b.count} event${b.count !== 1 ? 's' : ''}`}
          className={`flex-1 rounded-sm transition-colors cursor-default ${b.count > 0 ? 'bg-ui-accent/40 hover:bg-ui-accent/70' : 'bg-ui-border/30'}`}
          style={{ height: `${Math.max(10, (b.count / max) * 100)}%` }}
        />
      ))}
    </div>
  )
}

/* ── Page ────────────────────────────────────────────────────────────────── */
export function ActivityPage({ onNavigate }: { onNavigate?: (page: string) => void }) {
  const [data, setData]             = useState<ActivityResponse>({ total: 0, items: [] })
  const [loading, setLoading]       = useState(true)
  const [category, setCategory]     = useState('all')
  const [search, setSearch]         = useState('')
  const [hotelNow, setHotelNow]     = useState(new Date().toISOString())
  const [pulse, setPulse]           = useState(false)
  const [showTop, setShowTop]       = useState(false)
  const scrollRef                   = useRef<HTMLDivElement>(null)
  const LIMIT = 50

  const load = useCallback(async (off = 0) => {
    setLoading(true)
    try {
      const [actRes, healthRes] = await Promise.all([
        fetch(`/api/activity?limit=${LIMIT}&offset=${off}`),
        fetch('/api/health'),
      ])
      if (actRes.ok) {
        const d: ActivityResponse = await actRes.json()
        if (off === 0) {
          setData(d)
          setPulse(true)
          setTimeout(() => setPulse(false), 700)
        } else {
          setData(prev => ({ total: d.total, items: [...prev.items, ...d.items] }))
        }
      }
      if (healthRes.ok) {
        const h = await healthRes.json()
        setHotelNow(h.time?.hotel_world_time ?? new Date().toISOString())
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(0)
    const id = setInterval(() => load(0), 30_000)
    return () => clearInterval(id)
  }, [load])

  const catDef = CATEGORY_FILTERS.find(c => c.id === category)!
  const filtered = data.items.filter(item => {
    if (catDef.types && !catDef.types.includes(item.event_type)) return false
    if (search) {
      const q = search.toLowerCase()
      return (
        clean(item.summary).toLowerCase().includes(q) ||
        (item.actor || '').toLowerCase().includes(q) ||
        (item.reservation_id || '').toLowerCase().includes(q)
      )
    }
    return true
  })

  const todayStr   = hotelNow.slice(0, 10)
  const todayItems = data.items.filter(i => i.timestamp.slice(0, 10) === todayStr)
  const stats = [
    { label: 'Events Today',  value: todayItems.length,                                                              icon: <ActivityIcon className="w-4 h-4" />, color: 'text-ui-text' },
    { label: 'Email Threads', value: new Set(todayItems.filter(i => i.thread_id).map(i => i.thread_id)).size,        icon: <Mail className="w-4 h-4" />,          color: 'text-blue-400' },
    { label: 'Check-ins',     value: todayItems.filter(i => i.event_type === 'checked_in').length,                   icon: <LogIn className="w-4 h-4" />,         color: 'text-emerald-400' },
    { label: 'AI Actions',    value: todayItems.filter(i => i.event_type === 'agent_action').length,                  icon: <Cpu className="w-4 h-4" />,           color: 'text-violet-400' },
  ]

  const timeline = buildTimeline(filtered, hotelNow)

  return (
    <div className="relative flex flex-col h-full overflow-hidden">

      {/* ── Sticky header ─────────────────────────────────────────────── */}
      <div className="flex-shrink-0 px-6 pt-5 pb-4 border-b border-ui-border bg-ui-surface space-y-4">

        {/* Title row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <PageHeader title="Activity Feed" subtitle="Real-time audit trail of all hotel operations" />
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20">
              <span className={`w-1.5 h-1.5 rounded-full bg-emerald-400 ${pulse ? 'scale-150' : 'animate-pulse'} transition-transform duration-200`} />
              <span className="text-[10px] font-semibold text-emerald-400 tracking-wide">LIVE</span>
            </div>
          </div>
          <button
            onClick={() => load(0)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-ui-border bg-ui-hover text-ui-text-2 hover:text-ui-text hover:border-ui-accent/30 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-4 gap-3">
          {stats.map(s => (
            <div key={s.label} className="bg-ui-bg rounded-xl border border-ui-border px-4 py-3">
              <div className={`mb-1.5 ${s.color} opacity-50`}>{s.icon}</div>
              <div className={`text-2xl font-bold tabular-nums ${s.color}`}>{s.value}</div>
              <div className="text-[11px] text-ui-text-2 mt-0.5">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Sparkline */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] text-ui-text-2">Activity — last 12 hotel hours</span>
            <span className="text-[11px] text-ui-text-2 tabular-nums">{data.total.toLocaleString()} total events</span>
          </div>
          <Sparkline items={data.items} hotelNow={hotelNow} />
        </div>

        {/* Category pills + search */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-ui-bg border border-ui-border">
            {CATEGORY_FILTERS.map(c => (
              <button
                key={c.id}
                onClick={() => setCategory(c.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all whitespace-nowrap ${
                  category === c.id
                    ? 'bg-ui-surface text-ui-text shadow-sm'
                    : 'text-ui-text-2 hover:text-ui-text'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-64">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ui-text-2 pointer-events-none" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search events…"
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-ui-border bg-ui-bg text-ui-text placeholder-ui-text-2 focus:outline-none focus:ring-2 focus:ring-ui-accent/40"
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-2 top-1/2 -translate-y-1/2">
                <X className="w-3.5 h-3.5 text-ui-text-2 hover:text-ui-text" />
              </button>
            )}
          </div>

          <span className="text-xs text-ui-text-2 ml-auto tabular-nums">
            {filtered.length.toLocaleString()} of {data.total.toLocaleString()}
          </span>
        </div>
      </div>

      {/* ── Timeline ──────────────────────────────────────────────────── */}
      <div
        ref={scrollRef}
        onScroll={() => setShowTop((scrollRef.current?.scrollTop ?? 0) > 500)}
        className="flex-1 overflow-y-auto px-6 py-5"
      >
        {loading && data.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3 text-ui-text-2">
            <RefreshCw className="w-6 h-6 animate-spin" />
            <span className="text-sm">Loading activity…</span>
          </div>
        ) : timeline.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 gap-2">
            <ActivityIcon className="w-10 h-10 text-ui-border" />
            <p className="text-sm text-ui-text-2">No events found</p>
            {(search || category !== 'all') && (
              <button
                onClick={() => { setSearch(''); setCategory('all') }}
                className="text-xs text-ui-accent hover:underline mt-1"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="max-w-4xl space-y-0.5">
            {timeline.map((row, idx) => {
              if (row.kind === 'day') {
                return (
                  <div key={`day-${row.date}`} className={`flex items-center gap-3 ${idx > 0 ? 'mt-6' : ''} mb-3`}>
                    <div className="h-px flex-1 bg-ui-border" />
                    <span className="text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider">
                      {row.label}
                    </span>
                    <div className="h-px flex-1 bg-ui-border" />
                  </div>
                )
              }

              if (row.kind === 'thread') {
                return (
                  <div key={`thread-${row.group.thread_id}`} className="mb-1">
                    <ThreadCard group={row.group} hotelNow={hotelNow} onNavigate={onNavigate} />
                  </div>
                )
              }

              const ev = row.event
              const m  = EVENT_META[ev.event_type] ?? DEFAULT_META
              return (
                <div key={ev.id} className="relative flex gap-0 group">
                  {/* Track line */}
                  <div className="relative flex flex-col items-center w-10 flex-shrink-0">
                    <div className={`relative z-10 mt-3 w-7 h-7 rounded-full flex items-center justify-center border ${m.ring} ${m.bg} ${m.text}`}>
                      {m.icon}
                    </div>
                    <div className="flex-1 w-px bg-ui-border/40 mt-1" />
                  </div>
                  <div className="flex-1 min-w-0 rounded-xl px-3 hover:bg-ui-surface/60 transition-colors">
                    <EventCard item={ev} hotelNow={hotelNow} onNavigate={onNavigate} />
                  </div>
                </div>
              )
            })}

            {/* Load more */}
            {data.total > data.items.length && (
              <div className="flex justify-center pt-6 pb-2">
                <button
                  onClick={() => load(data.items.length)}
                  disabled={loading}
                  className="px-5 py-2 text-sm rounded-lg border border-ui-border bg-ui-surface text-ui-text-2 hover:text-ui-text hover:border-ui-accent/40 disabled:opacity-40 transition-colors"
                >
                  {loading
                    ? 'Loading…'
                    : `Load ${Math.min(LIMIT, data.total - data.items.length)} more · ${(data.total - data.items.length).toLocaleString()} remaining`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Scroll-to-top ─────────────────────────────────────────────── */}
      {showTop && (
        <button
          onClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
          className="absolute bottom-8 right-8 z-10 w-9 h-9 rounded-full bg-ui-surface border border-ui-border shadow-lg flex items-center justify-center hover:border-ui-accent/40 hover:text-ui-accent transition-colors text-ui-text-2"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  )
}
