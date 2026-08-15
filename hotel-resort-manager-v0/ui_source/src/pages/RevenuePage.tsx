import { useEffect, useState } from 'react'
import {
  RefreshCw, TrendingUp, BarChart2, AlertTriangle, DollarSign,
  Wifi, Globe, CalendarDays, XCircle, Receipt, Tag, ArrowUpRight,
  ArrowDownRight, Minus, CheckCircle, Clock, ShoppingBag, Activity,
  UtensilsCrossed, Coffee, Wine, Soup, CupSoda,
} from 'lucide-react'
import { PageHeader } from '../components/PageHeader'
import { StatCard } from '../components/StatCard'
import { StatusBadge } from '../components/StatusBadge'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { AreaChart } from '../components/charts/AreaChart'
import { BarChart } from '../components/charts/BarChart'
import { DonutChart } from '../components/charts/DonutChart'

/* ─── Types ────────────────────────────────────────────────────────── */
interface RevenueSummary {
  monthly_revenue: number
  monthly_bookings: number
  today_revpar: number
  today_adr: number
  today_occupancy_pct: number
  open_parity_alerts: number
  cancellation_revenue_lost: number
  monthly_upsell_revenue: number
}

interface RatePlan {
  id: string
  name: string
  room_type: string
  base_rate: number
  currency: string
  channel_rates: Record<string, { rate: number; commission_pct: number; status: string; last_synced: string }>
}

interface Channel {
  id: string
  name: string
  type: string
  is_active: boolean
  monthly_bookings: number
  monthly_revenue: number
  commission_rate_pct: number
  commission_cost: number
  revenue_share_pct: number
  avg_lead_time_days: number
  cancellation_rate_pct: number
  performance_trend: string
  last_month_revenue?: number
  monthly_revenue_target?: number
  ytd_revenue?: number
  avg_booking_value?: number
  conversion_rate_pct?: number
  top_room_type?: string
}

interface ParityAlert {
  id: string
  room_type: string
  channel: string
  channel_name: string
  expected_rate: number
  actual_rate: number
  variance_pct: number
  type: string
  severity: string
  detected_at: string
  status: string
}

interface ForecastDay {
  date: string
  day: string
  predicted_occupancy_pct: number
  predicted_adr: number
  predicted_revpar: number
  flag: string | null
  forecasted_room_revenue?: number
  forecasted_activity_revenue?: number
  forecasted_upsell_revenue?: number
  forecasted_total_revenue?: number
}

interface Cancellation {
  id: string
  reservation_id: string
  guest_name: string
  room_type: string
  channel_name: string
  check_in_date: string
  nights: number
  revenue_lost: number
  cancellation_date: string
  lead_time_days: number
  reason: string
  policy_applied: string
  penalty_charged: number
  refund_amount: number
}

interface FolioLineItem { id: string; dept: string; description: string; amount: number; posted_at: string }
interface FolioDispute { id: string; line_item_id: string; reason: string; amount: number; status: string; raised_at: string }
interface Folio {
  id: string
  guest_name: string
  room_number: string
  room_type: string
  check_in: string
  check_out: string
  status: string
  total_charges: number
  total_paid: number
  balance_due: number
  line_items: FolioLineItem[]
  disputes: FolioDispute[]
}

interface UpsellOffer {
  id: string
  name: string
  category: string
  description: string
  price: number
  is_active: boolean
  acceptance_rate_pct: number
  monthly_revenue: number
  total_sent_this_month: number
  total_accepted_this_month: number
}

interface OverviewMetrics {
  total_rooms: number
  occupied: number
  clean_available: number
  occupancy_rate_pct: number
  active_reservations: number
  daily_revenue_estimate: number
  avg_daily_rate: number
}

interface RevHistoryMonth {
  month: string
  month_short: string
  month_iso: string
  total_revenue: number
  room_revenue: number
  upsell_revenue: number
  fb_revenue: number
  occupied_room_nights: number
  occupancy_pct: number
  adr: number
  revpar: number
  total_bookings: number
  channel_revenue: Record<string, number>
}

interface ActivityCharge {
  activity_id: string
  activity_type: string
  activity_date: string
  brief_info: string
  amount: number
}

interface SaleSubtotals {
  room: number
  fb: number
  spa: number
  activities: number
  dining: number
  other: number
}

interface Sale {
  id: string
  sale_date: string
  reservation_id: string
  room_number: string
  room_type: string
  guest_name: string
  check_in: string
  check_out: string
  nights: number
  line_items: FolioLineItem[]
  activity_charges: ActivityCharge[]
  subtotals: SaleSubtotals
  total_charges: number
  total_paid: number
  balance_collected: number
  currency: string
  recorded_at: string
}

interface RunningRevenue {
  today: string
  week_start: string
  month: string
  daily:   { revenue: number; checkouts: number }
  weekly:  { revenue: number; checkouts: number }
  monthly: { revenue: number; checkouts: number }
}

type SubTab = 'overview' | 'history' | 'rates' | 'forecast' | 'cancellations' | 'billing' | 'upsell' | 'sales'

/* ─── Helpers ──────────────────────────────────────────────────────── */
const CHANNEL_LABELS: Record<string, string> = {
  direct: 'Direct', booking_com: 'Booking.com', expedia: 'Expedia', airbnb: 'Airbnb', gds: 'GDS'
}

function trendIcon(trend: string) {
  if (trend === 'up')     return <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" />
  if (trend === 'down')   return <ArrowDownRight className="w-3.5 h-3.5 text-red-400" />
  return <Minus className="w-3.5 h-3.5 text-ui-text-2" />
}

function severityVariant(s: string): 'error' | 'warning' | 'neutral' {
  if (s === 'high')   return 'error'
  if (s === 'medium') return 'warning'
  return 'neutral'
}

function flagColor(flag: string | null) {
  if (flag === 'high_demand') return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
  if (flag === 'low_demand')  return 'text-red-400 bg-red-500/10 border-red-500/30'
  return 'text-ui-text-2'
}

/* ─── Rates & Channels Tab ─────────────────────────────────────────── */
function RatesChannelsTab({ rates, channels, alerts }: {
  rates: RatePlan[]
  channels: Channel[]
  alerts: ParityAlert[]
}) {
  const openAlerts = alerts.filter(a => a.status === 'open')
  const CHANNELS_ORDER = ['direct', 'booking_com', 'expedia', 'airbnb', 'gds']
  const totalRev = channels.reduce((s, c) => s + c.monthly_revenue, 0)
  const totalComm = channels.reduce((s, c) => s + (c.commission_cost ?? 0), 0)
  const netRev = totalRev - totalComm
  const parityImpact = alerts.filter(a => a.status === 'open').reduce((s, a) => s + Math.abs(a.actual_rate - a.expected_rate), 0)

  return (
    <div className="space-y-6">
      {/* Revenue summary callout */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Monthly Gross Revenue" value={`$${totalRev.toLocaleString()}`} icon={<DollarSign className="w-5 h-5" />} color="emerald" />
        <StatCard label="Commission Cost" value={`$${totalComm.toLocaleString()}`} icon={<ArrowDownRight className="w-5 h-5" />} color="red" delta="total paid to OTAs" deltaPositive={false} />
        <StatCard label="Net Revenue" value={`$${netRev.toLocaleString()}`} icon={<TrendingUp className="w-5 h-5" />} color="brand" delta={`${Math.round(netRev/totalRev*100)}% retention`} deltaPositive />
        <StatCard label="Parity Rate Gap" value={`$${parityImpact}`} icon={<AlertTriangle className="w-5 h-5" />} color={openAlerts.length > 0 ? 'amber' : 'emerald'} delta={`${openAlerts.length} open alerts`} deltaPositive={openAlerts.length === 0} />
      </div>
      {/* Rate comparison table */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 shadow-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-emerald-500/20 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-emerald-400 flex items-center gap-2">
            <Globe className="w-3.5 h-3.5" /> Rate Comparison by Channel
          </h3>
          <span className="text-xs text-ui-text-2">{openAlerts.length} parity alert{openAlerts.length !== 1 ? 's' : ''} open</span>
        </div>
        <div className="overflow-x-auto bg-ui-surface">
          <table className="w-full">
            <thead>
              <tr className="border-b border-ui-border">
                <th className="text-left py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider">Room Type</th>
                <th className="text-right py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider">Base Rate</th>
                {CHANNELS_ORDER.map(ch => (
                  <th key={ch} className="text-right py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider whitespace-nowrap">
                    {CHANNEL_LABELS[ch]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-border">
              {rates.map(plan => (
                <tr key={plan.id} className="hover:bg-emerald-500/5 transition-colors cursor-default">
                  <td className="py-3 px-4">
                    <span className="text-sm font-medium text-ui-text">{plan.room_type}</span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <span className="text-sm font-semibold text-ui-text">${plan.base_rate}</span>
                  </td>
                  {CHANNELS_ORDER.map(ch => {
                    const cr = plan.channel_rates[ch]
                    if (!cr) return <td key={ch} className="py-3 px-4 text-right"><span className="text-sm text-ui-text-2">—</span></td>
                    return (
                      <td key={ch} className="py-3 px-4 text-right whitespace-nowrap">
                        <span className={`text-sm font-medium ${cr.status === 'alert' ? 'text-amber-400' : 'text-ui-text'}`}>
                          ${cr.rate}
                        </span>
                        {cr.status === 'alert' && (
                          <span className="ml-1 text-[10px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-1 py-0.5 rounded">!</span>
                        )}
                        <p className="text-[10px] text-ui-text-2 mt-0.5">{cr.commission_pct}% comm</p>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Parity alerts */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" /> Parity Alerts
          </h3>
          <div className="space-y-2">
            {alerts.length === 0 && <p className="text-sm text-ui-text-2 text-center py-4">No parity alerts.</p>}
            {alerts.map(a => (
              <div key={a.id} className={`p-3 rounded-lg border transition-colors ${
                a.status === 'resolved' ? 'border-ui-border opacity-50' : 'border-amber-500/30 bg-amber-500/5 hover:bg-amber-500/8'
              }`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-ui-text">
                      {a.room_type} — {a.channel_name}
                    </p>
                    <p className="text-xs text-ui-text-2 mt-0.5">
                      Expected ${a.expected_rate} · Actual ${a.actual_rate}
                      <span className={`ml-1.5 font-semibold ${a.variance_pct < 0 ? 'text-red-400' : 'text-amber-400'}`}>
                        ({a.variance_pct > 0 ? '+' : ''}{a.variance_pct.toFixed(1)}%)
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge label={a.severity} variant={severityVariant(a.severity)} />
                    {a.status === 'resolved' && <StatusBadge label="Resolved" variant="success" />}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Channel performance */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
            <Wifi className="w-3.5 h-3.5 text-blue-400" /> Channel Performance
          </h3>
          <div className="space-y-3">
            {channels.map(ch => {
              const mom = ch.last_month_revenue
                ? Math.round((ch.monthly_revenue - ch.last_month_revenue) / ch.last_month_revenue * 100)
                : 0
              const targetPct = ch.monthly_revenue_target
                ? Math.min(100, Math.round(ch.monthly_revenue / ch.monthly_revenue_target * 100))
                : ch.revenue_share_pct
              return (
                <div key={ch.id} className="p-3 rounded-lg border border-ui-border hover:bg-blue-500/5 transition-colors cursor-default">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      {trendIcon(ch.performance_trend)}
                      <div>
                        <p className="text-sm font-medium text-ui-text">{ch.name}</p>
                        <p className="text-xs text-ui-text-2">{ch.monthly_bookings} bookings · avg ${ch.avg_booking_value?.toLocaleString() ?? '—'}/booking</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-ui-text">${ch.monthly_revenue.toLocaleString()}</p>
                      <p className={`text-[10px] font-semibold ${mom >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {mom >= 0 ? '▲' : '▼'} {Math.abs(mom)}% MoM
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[10px] text-ui-text-2 mb-2">
                    <span>Share: <span className="text-emerald-400 font-semibold">{ch.revenue_share_pct}%</span></span>
                    <span>Comm: <span className="text-red-400 font-semibold">{ch.commission_rate_pct}%</span></span>
                    <span>Cancel: <span className="text-amber-400 font-semibold">{ch.cancellation_rate_pct}%</span></span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-ui-text-2">
                      <span>vs target</span>
                      <span>${ch.monthly_revenue_target?.toLocaleString() ?? '—'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 bg-ui-border rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${targetPct >= 100 ? 'bg-emerald-400' : targetPct >= 80 ? 'bg-blue-400' : 'bg-amber-400'}`}
                          style={{ width: `${targetPct}%` }}
                        />
                      </div>
                      <span className={`text-[10px] font-semibold whitespace-nowrap ${targetPct >= 100 ? 'text-emerald-400' : targetPct >= 80 ? 'text-blue-400' : 'text-amber-400'}`}>
                        {targetPct}%
                      </span>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* YTD Revenue by Channel */}
      {channels.length > 0 && (
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Year-to-Date Revenue by Channel
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {channels.map(ch => (
              <div key={ch.id} className="bg-emerald-500/5 rounded-lg border border-emerald-500/20 p-3 text-center">
                <p className="text-[10px] text-ui-text-2 mb-1 truncate">{ch.name}</p>
                <p className="text-base font-bold text-emerald-400">${((ch.ytd_revenue ?? 0) / 1000).toFixed(0)}k</p>
                <p className="text-[10px] text-ui-text-2 mt-0.5">{ch.conversion_rate_pct ?? 0}% conv.</p>
                <p className="text-[10px] text-ui-text-2">{ch.top_room_type ?? '—'}</p>
              </div>
            ))}
          </div>
          <p className="text-[10px] text-ui-text-2 mt-3 text-right">
            Total YTD: <span className="font-semibold text-ui-text">${channels.reduce((s, c) => s + (c.ytd_revenue ?? 0), 0).toLocaleString()}</span>
          </p>
        </div>
      )}
    </div>
  )
}

/* ─── Demand Forecast Tab ──────────────────────────────────────────── */
function DemandForecastTab({ forecast, avgOcc, avgRevpar, highDemand, lowDemand,
  sevenDayRev, thirtyDayRev, activitySharePct, bestDayTotal, thirtyDayActivityRev, thirtyDayUpsellRev,
}: {
  forecast: ForecastDay[]
  avgOcc: number; avgRevpar: number; highDemand: number; lowDemand: number
  sevenDayRev: number; thirtyDayRev: number; activitySharePct: number
  bestDayTotal: number; thirtyDayActivityRev: number; thirtyDayUpsellRev: number
}) {
  const occ14 = forecast.slice(0, 14).map(f => ({
    date: `${f.day} ${f.date.slice(5)}`,
    Occupancy: f.predicted_occupancy_pct,
    RevPAR: f.predicted_revpar,
    ADR: f.predicted_adr,
  }))

  const rev14 = forecast.slice(0, 14).map(f => ({
    date: `${f.day} ${f.date.slice(5)}`,
    'Room Revenue': f.forecasted_room_revenue ?? 0,
    'Activities': f.forecasted_activity_revenue ?? 0,
    'Upsell': f.forecasted_upsell_revenue ?? 0,
  }))

  return (
    <div className="space-y-6">
      {/* Occupancy / rate KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Avg Occupancy (30d)" value={`${avgOcc}%`} icon={<BarChart2 className="w-5 h-5" />} color="brand" />
        <StatCard label="Avg RevPAR (30d)" value={`$${avgRevpar}`} icon={<DollarSign className="w-5 h-5" />} color="emerald" />
        <StatCard label="High-Demand Dates" value={highDemand} icon={<ArrowUpRight className="w-5 h-5" />} color="amber" delta="next 30 days" deltaPositive />
        <StatCard label="Low-Demand Dates" value={lowDemand} icon={<ArrowDownRight className="w-5 h-5" />} color="red" delta="opportunity to promote" deltaPositive={false} />
      </div>

      {/* Revenue forecast KPIs */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
        <div className="flex items-center gap-2 mb-3">
          <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
          <h3 className="text-sm font-semibold text-emerald-400">Forecasted Revenue — Rooms + Activities + Upsell</h3>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">7-Day Total</p>
            <p className="text-lg font-bold text-emerald-400">${sevenDayRev.toLocaleString()}</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">30-Day Total</p>
            <p className="text-lg font-bold text-ui-text">${thirtyDayRev.toLocaleString()}</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Activity Revenue (30d)</p>
            <p className="text-lg font-bold text-blue-400">${thirtyDayActivityRev.toLocaleString()}</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Upsell Revenue (30d)</p>
            <p className="text-lg font-bold text-purple-400">${thirtyDayUpsellRev.toLocaleString()}</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Activity Share</p>
            <p className="text-lg font-bold text-amber-400">{activitySharePct}%</p>
            <p className="text-[10px] text-ui-text-2">of total revenue</p>
          </div>
        </div>
      </div>

      {/* 14-day revenue breakdown chart */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">14-Day Revenue Forecast Breakdown</h3>
        <p className="text-xs text-ui-text-2 mb-4">Room revenue + booked activities + upsell projections · USD</p>
        <BarChart
          data={rev14}
          series={[
            { key: 'Room Revenue', label: 'Room Revenue' },
            { key: 'Activities', label: 'Activity Revenue' },
            { key: 'Upsell', label: 'Upsell Revenue' },
          ]}
          xKey="date"
          height={240}
        />
      </div>

      {/* 14-day occupancy & RevPAR chart */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">14-Day Occupancy & RevPAR Forecast</h3>
        <p className="text-xs text-ui-text-2 mb-4">Predicted values based on historical patterns, seasonal trends, and current bookings on hand</p>
        <AreaChart
          data={occ14}
          series={[
            { key: 'Occupancy', label: 'Occupancy %' },
            { key: 'RevPAR', label: 'RevPAR $' },
          ]}
          xKey="date"
          height={220}
        />
      </div>

      {/* 30-day calendar view */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-4">30-Day Demand Calendar</h3>
        <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-1.5">
          {forecast.map(f => (
            <div key={f.date} className={`p-2 rounded-lg border text-center cursor-default ${
              f.flag === 'high_demand' ? 'border-emerald-500/40 bg-emerald-500/10' :
              f.flag === 'low_demand'  ? 'border-red-500/40 bg-red-500/10' :
              'border-ui-border bg-ui-bg'
            }`}>
              <p className="text-[10px] font-semibold text-ui-text-2 uppercase">{f.day}</p>
              <p className="text-[10px] text-ui-text-2">{f.date.slice(5)}</p>
              <p className={`text-sm font-bold mt-0.5 ${
                f.predicted_occupancy_pct >= 95 ? 'text-emerald-400' :
                f.predicted_occupancy_pct >= 85 ? 'text-blue-400' :
                f.predicted_occupancy_pct < 76  ? 'text-red-400' :
                'text-ui-text'
              }`}>{f.predicted_occupancy_pct}%</p>
              <p className="text-[9px] text-emerald-400 font-semibold mt-0.5">${((f.forecasted_total_revenue ?? 0) / 1000).toFixed(1)}k</p>
              <p className="text-[9px] text-ui-text-2">${f.predicted_revpar} RPR</p>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 mt-4 text-xs text-ui-text-2">
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-emerald-500/30" />High demand</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-red-500/30" />Low demand</span>
          <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-sm bg-ui-border" />Normal · Green $ = forecasted total revenue</span>
        </div>
      </div>
    </div>
  )
}

/* ─── Cancellations & Yield Tab ────────────────────────────────────── */
function CancellationsTab({ cancellations, totalLost, totalPenalties }: {
  cancellations: Cancellation[]
  totalLost: number
  totalPenalties: number
}) {
  const byChannel: Record<string, { count: number; revenue_lost: number }> = {}
  cancellations.forEach(c => {
    if (!byChannel[c.channel_name]) byChannel[c.channel_name] = { count: 0, revenue_lost: 0 }
    byChannel[c.channel_name].count++
    byChannel[c.channel_name].revenue_lost += c.revenue_lost
  })

  const chartData = Object.entries(byChannel).map(([ch, d]) => ({ channel: ch, lost: d.revenue_lost, count: d.count }))

  const avgLostPerCancel = cancellations.length ? Math.round(totalLost / cancellations.length) : 0
  const netLoss = totalLost - totalPenalties

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Cancellations" value={cancellations.length} icon={<XCircle className="w-5 h-5" />} color="red" />
        <StatCard label="Revenue Lost" value={`$${totalLost.toLocaleString()}`} icon={<DollarSign className="w-5 h-5" />} color="red" />
        <StatCard label="Penalties Collected" value={`$${totalPenalties.toLocaleString()}`} icon={<CheckCircle className="w-5 h-5" />} color="emerald"
          delta={`${Math.round(totalPenalties / totalLost * 100)}% recovery`} deltaPositive />
        <StatCard label="Net Revenue Loss" value={`$${netLoss.toLocaleString()}`} icon={<ArrowDownRight className="w-5 h-5" />} color="red"
          delta={`Avg $${avgLostPerCancel} per cancellation`} deltaPositive={false} />
      </div>
      {/* Yield opportunity callout */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
        <div className="flex items-center gap-2 mb-2">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
          <h3 className="text-sm font-semibold text-amber-400">Yield Management Opportunity</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <p className="text-xs text-ui-text-2 mb-0.5">Estimated Re-booking Revenue</p>
            <p className="text-lg font-bold text-emerald-400">${Math.round(netLoss * 0.65).toLocaleString()}</p>
            <p className="text-[10px] text-ui-text-2">If cancelled inventory re-sold at 65% occupancy rate</p>
          </div>
          <div>
            <p className="text-xs text-ui-text-2 mb-0.5">Revenue at Risk (Flexible Policy)</p>
            <p className="text-lg font-bold text-amber-400">${cancellations.filter(c => c.policy_applied === 'Flexible').reduce((s,c)=>s+c.revenue_lost,0).toLocaleString()}</p>
            <p className="text-[10px] text-ui-text-2">Flexible policy guests — no penalty on cancellation</p>
          </div>
          <div>
            <p className="text-xs text-ui-text-2 mb-0.5">Protected Revenue (Strict Policy)</p>
            <p className="text-lg font-bold text-blue-400">${cancellations.filter(c => c.policy_applied === 'Strict').reduce((s,c)=>s+c.penalty_charged,0).toLocaleString()}</p>
            <p className="text-[10px] text-ui-text-2">Retained via strict cancellation penalties</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue lost by channel chart */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Revenue Lost by Channel</h3>
          <p className="text-xs text-ui-text-2 mb-4">Past 30 days</p>
          <BarChart
            data={chartData}
            series={[{ key: 'lost', label: 'Revenue Lost ($)' }]}
            xKey="channel"
            height={200}
          />
        </div>

        {/* Cancellation policy stats */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-ui-text-2" /> Policy Breakdown
          </h3>
          <div className="space-y-3">
            {['Flexible', 'Moderate', 'Strict'].map(policy => {
              const subset = cancellations.filter(c => c.policy_applied === policy)
              const lost = subset.reduce((s, c) => s + c.revenue_lost, 0)
              const penalty = subset.reduce((s, c) => s + c.penalty_charged, 0)
              return (
                <div key={policy} className="flex items-center justify-between p-3 rounded-lg bg-ui-bg border border-ui-border">
                  <div>
                    <p className="text-sm font-medium text-ui-text">{policy}</p>
                    <p className="text-xs text-ui-text-2">{subset.length} cancellation{subset.length !== 1 ? 's' : ''}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-red-400">${lost.toLocaleString()} lost</p>
                    <p className="text-xs text-emerald-400">${penalty.toLocaleString()} penalty</p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Cancellations table */}
      <div className="rounded-xl border border-red-500/20 bg-red-500/3 shadow-card overflow-hidden">
        <div className="px-5 py-3 border-b border-red-500/15">
          <h3 className="text-sm font-semibold text-ui-text flex items-center gap-2">
            <XCircle className="w-3.5 h-3.5 text-red-400" /> Recent Cancellations
          </h3>
        </div>
        <div className="overflow-x-auto bg-ui-surface">
          <table className="w-full">
            <thead>
              <tr className="border-b border-ui-border">
                {['Guest', 'Room Type', 'Channel', 'Check-in', 'Lead Time', 'Revenue Lost', 'Penalty', 'Policy'].map(col => (
                  <th key={col} className="text-left py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider whitespace-nowrap">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-border">
              {cancellations.map(c => (
                <tr key={c.id} className="hover:bg-red-500/5 transition-colors cursor-default">
                  <td className="py-3 px-4">
                    <p className="text-sm font-medium text-ui-text">{c.guest_name}</p>
                    <p className="text-xs text-ui-text-2">{c.reservation_id}</p>
                  </td>
                  <td className="py-3 px-4"><span className="text-sm text-ui-text-2">{c.room_type}</span></td>
                  <td className="py-3 px-4"><span className="text-sm text-ui-text-2">{c.channel_name}</span></td>
                  <td className="py-3 px-4"><span className="text-sm tabular-nums text-ui-text">{c.check_in_date}</span></td>
                  <td className="py-3 px-4">
                    <span className={`text-sm font-medium ${c.lead_time_days <= 3 ? 'text-red-400' : 'text-ui-text-2'}`}>
                      {c.lead_time_days}d
                    </span>
                  </td>
                  <td className="py-3 px-4"><span className="text-sm font-semibold text-red-400">${c.revenue_lost.toLocaleString()}</span></td>
                  <td className="py-3 px-4">
                    <span className={`text-sm font-medium ${c.penalty_charged > 0 ? 'text-emerald-400' : 'text-ui-text-2'}`}>
                      {c.penalty_charged > 0 ? `$${c.penalty_charged.toLocaleString()}` : '—'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge
                      label={c.policy_applied}
                      variant={c.policy_applied === 'Strict' ? 'error' : c.policy_applied === 'Moderate' ? 'warning' : 'neutral'}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ─── Billing & Folios Tab ─────────────────────────────────────────── */
function BillingFoliosTab({ folios, totalBalance, openDisputes }: {
  folios: Folio[]
  totalBalance: number
  openDisputes: number
}) {
  const [expandedFolio, setExpandedFolio] = useState<string | null>(null)

  const totalCharges = folios.reduce((s, f) => s + f.total_charges, 0)
  const totalPaid    = folios.reduce((s, f) => s + f.total_paid, 0)
  const disputeAmt   = folios.flatMap(f => f.disputes).reduce((s, d) => s + d.amount, 0)

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Open Folios" value={folios.length} icon={<Receipt className="w-5 h-5" />} color="brand" />
        <StatCard label="Total Balance Due" value={`$${totalBalance.toLocaleString()}`} icon={<DollarSign className="w-5 h-5" />} color="emerald" />
        <StatCard label="Total Charges Billed" value={`$${totalCharges.toLocaleString()}`} icon={<TrendingUp className="w-5 h-5" />} color="brand"
          delta={`$${totalPaid.toLocaleString()} collected`} deltaPositive />
        <StatCard label="Disputed Amount" value={`$${disputeAmt.toLocaleString()}`} icon={<AlertTriangle className="w-5 h-5" />} color={openDisputes > 0 ? 'amber' : 'emerald'}
          delta={`${openDisputes} open dispute${openDisputes !== 1 ? 's' : ''}`} deltaPositive={openDisputes === 0} />
      </div>

      {/* Expected revenue by checkout */}
      <div className="rounded-xl border border-blue-500/30 bg-blue-500/5 p-4">
        <div className="flex items-center gap-2 mb-3">
          <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
          <h3 className="text-sm font-semibold text-blue-400">Expected Revenue by Checkout</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {folios.slice(0, 3).map(f => (
            <div key={f.id} className="bg-ui-surface rounded-lg border border-blue-500/20 px-4 py-3">
              <p className="text-xs font-medium text-ui-text truncate">{f.guest_name}</p>
              <p className="text-[10px] text-ui-text-2 mb-1">Room {f.room_number} · Checkout {f.check_out}</p>
              <p className="text-base font-bold text-emerald-400">${f.balance_due.toLocaleString()}</p>
              <p className="text-[10px] text-ui-text-2">balance due at checkout</p>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {folios.map(folio => (
          <div key={folio.id} className="bg-ui-surface rounded-xl border border-ui-border shadow-card overflow-hidden">
            <button
              className="w-full flex items-center justify-between px-5 py-4 hover:bg-ui-hover/30 transition-colors text-left"
              onClick={() => setExpandedFolio(expandedFolio === folio.id ? null : folio.id)}>
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
                  <Receipt className="w-3.5 h-3.5 text-emerald-400" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-ui-text">{folio.guest_name}</p>
                  <p className="text-xs text-ui-text-2">Room {folio.room_number} — {folio.room_type} · Check-out {folio.check_out}</p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                {folio.disputes.length > 0 && (
                  <span className="text-xs font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full">
                    {folio.disputes.length} dispute{folio.disputes.length !== 1 ? 's' : ''}
                  </span>
                )}
                <div className="text-right">
                  <p className="text-sm font-bold text-emerald-400">${folio.balance_due.toLocaleString()}</p>
                  <p className="text-xs text-ui-text-2">balance due</p>
                </div>
              </div>
            </button>

            {expandedFolio === folio.id && (
              <div className="px-5 pb-4 border-t border-ui-border">
                <div className="mt-3 space-y-1.5">
                  {folio.line_items.map(item => {
                    const disputed = folio.disputes.find(d => d.line_item_id === item.id)
                    return (
                      <div key={item.id} className={`flex items-center justify-between py-1.5 px-3 rounded-lg text-sm ${
                        disputed ? 'bg-amber-500/5 border border-amber-500/20' : 'hover:bg-ui-hover/30'
                      }`}>
                        <div>
                          <span className="text-ui-text">{item.description}</span>
                          <span className="ml-2 text-[10px] text-ui-text-2 bg-ui-bg px-1.5 py-0.5 rounded uppercase">{item.dept}</span>
                          {disputed && (
                            <span className="ml-2 text-[10px] font-semibold text-amber-400">⚠ Disputed</span>
                          )}
                        </div>
                        <span className="font-semibold text-ui-text tabular-nums">${item.amount.toLocaleString()}</span>
                      </div>
                    )
                  })}
                  <div className="border-t border-ui-border mt-2 pt-2 flex items-center justify-between">
                    <div className="text-sm text-ui-text-2">
                      Total Charges: <span className="font-semibold text-ui-text">${folio.total_charges.toLocaleString()}</span>
                      &nbsp;·&nbsp; Paid: <span className="font-semibold text-emerald-400">${folio.total_paid.toLocaleString()}</span>
                    </div>
                    <span className="text-sm font-bold text-emerald-400">Balance: ${folio.balance_due.toLocaleString()}</span>
                  </div>
                </div>

                {folio.disputes.length > 0 && (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wider">Disputes</p>
                    {folio.disputes.map(d => (
                      <div key={d.id} className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 flex items-center justify-between">
                        <div>
                          <p className="text-sm text-ui-text">{d.reason}</p>
                          <p className="text-xs text-ui-text-2 mt-0.5">Raised {d.raised_at}</p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-amber-400">${d.amount}</p>
                          <StatusBadge label={d.status.replace('_', ' ')} variant="warning" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ─── Upselling Tab ────────────────────────────────────────────────── */
function UpsellTab({ offers, totalRevenue, overallAcceptance }: {
  offers: UpsellOffer[]
  totalRevenue: number
  overallAcceptance: number
}) {
  const byCategory: Record<string, number> = {}
  offers.filter(o => o.is_active).forEach(o => {
    byCategory[o.category] = (byCategory[o.category] ?? 0) + o.monthly_revenue
  })
  const chartData = Object.entries(byCategory).map(([cat, rev]) => ({ category: cat, revenue: rev }))
  const sorted = [...offers].sort((a, b) => b.monthly_revenue - a.monthly_revenue)

  const totalSent     = offers.filter(o => o.is_active).reduce((s, o) => s + o.total_sent_this_month, 0)
  const totalAccepted = offers.filter(o => o.is_active).reduce((s, o) => s + o.total_accepted_this_month, 0)
  const projectedNextMonth = Math.round(totalRevenue * 1.08)
  const topOffer = [...offers].sort((a, b) => b.acceptance_rate_pct - a.acceptance_rate_pct)[0]

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Monthly Upsell Revenue" value={`$${totalRevenue.toLocaleString()}`} icon={<TrendingUp className="w-5 h-5" />} color="emerald" />
        <StatCard label="Overall Acceptance Rate" value={`${overallAcceptance}%`} icon={<CheckCircle className="w-5 h-5" />} color="brand" />
        <StatCard label="Active Offers" value={offers.filter(o => o.is_active).length} icon={<Tag className="w-5 h-5" />} color="amber" />
        <StatCard label="Offers Sent This Month" value={totalSent} icon={<ArrowUpRight className="w-5 h-5" />} color="brand"
          delta={`${totalAccepted} accepted`} deltaPositive />
      </div>

      {/* Revenue projection callout */}
      <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
        <div className="flex items-center gap-2 mb-3">
          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
          <h3 className="text-sm font-semibold text-emerald-400">30-Day Revenue Projection</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Projected Next Month</p>
            <p className="text-xl font-bold text-emerald-400">${projectedNextMonth.toLocaleString()}</p>
            <p className="text-[10px] text-ui-text-2">+8% based on current growth trend</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Best Performing Offer</p>
            <p className="text-base font-bold text-blue-400 truncate">{topOffer?.name ?? '—'}</p>
            <p className="text-[10px] text-ui-text-2">{topOffer?.acceptance_rate_pct ?? 0}% acceptance rate</p>
          </div>
          <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Revenue per Accepted Offer</p>
            <p className="text-xl font-bold text-amber-400">${totalAccepted ? Math.round(totalRevenue / totalAccepted) : 0}</p>
            <p className="text-[10px] text-ui-text-2">avg value per acceptance this month</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue by category */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Revenue by Offer Category</h3>
          <p className="text-xs text-ui-text-2 mb-4">Monthly · USD</p>
          <BarChart
            data={chartData}
            series={[{ key: 'revenue', label: 'Revenue ($)' }]}
            xKey="category"
            height={200}
          />
        </div>

        {/* Top offers */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-4">Offer Performance</h3>
          <div className="space-y-2">
            {sorted.map(o => (
              <div key={o.id} className="p-3 rounded-lg border border-ui-border hover:bg-ui-hover/30 transition-colors cursor-default">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-ui-text truncate">{o.name}</span>
                      <span className="text-[10px] text-ui-text-2 bg-ui-bg px-1.5 py-0.5 rounded border border-ui-border uppercase whitespace-nowrap flex-shrink-0">{o.category}</span>
                    </div>
                    <p className="text-xs text-ui-text-2 mt-0.5">${o.price} · {o.total_sent_this_month} sent · {o.total_accepted_this_month} accepted</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="flex-1 bg-ui-border rounded-full h-1 overflow-hidden">
                        <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${Math.min(o.acceptance_rate_pct, 100)}%` }} />
                      </div>
                      <span className={`text-xs font-semibold whitespace-nowrap ${
                        o.acceptance_rate_pct >= 40 ? 'text-emerald-400' :
                        o.acceptance_rate_pct >= 25 ? 'text-blue-400' :
                        'text-ui-text-2'
                      }`}>{o.acceptance_rate_pct}%</span>
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-bold text-emerald-400">${o.monthly_revenue.toLocaleString()}</p>
                    <p className="text-[10px] text-ui-text-2">this month</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ─── Revenue History Tab ──────────────────────────────────────────── */
function RevenueHistorySection({ history, total6mo, bestMonth, growth, overviewMetrics }: {
  history: RevHistoryMonth[]
  total6mo: number
  bestMonth: string
  growth: number
  overviewMetrics: OverviewMetrics | null
}) {
  const last6  = history.slice(-6)
  const startM = last6[0]?.month_short ?? 'Jan'
  const endM   = last6[last6.length - 1]?.month_short ?? 'Jun'
  const endY   = last6[last6.length - 1]?.month_iso?.split('-')[0] ?? '2026'
  const startY = last6[0]?.month_iso?.split('-')[0] ?? '2026'
  const rangeLabel  = startY === endY ? `${startM} – ${endM} ${endY}` : `${startM} ${startY} – ${endM} ${endY}`
  const growthLabel = `${startM} vs ${endM} ${endY}`

  const revenueChart = last6.map(m => ({
    month: m.month_short,
    'Total Revenue': m.total_revenue,
    'Room Revenue': m.room_revenue,
    'Upsell': m.upsell_revenue,
  }))

  const channelChart = last6.map(m => ({
    month: m.month_short,
    Direct: m.channel_revenue.direct ?? 0,
    'Booking.com': m.channel_revenue.booking_com ?? 0,
    Expedia: m.channel_revenue.expedia ?? 0,
    Airbnb: m.channel_revenue.airbnb ?? 0,
    GDS: m.channel_revenue.gds ?? 0,
  }))

  const occChart = last6.map(m => ({
    month: m.month_short,
    'Occupancy %': m.occupancy_pct,
    'ADR ($)': m.adr,
    'RevPAR ($)': m.revpar,
  }))

  return (
    <div className="space-y-6">
      {/* Live today panel — from Overview data */}
      {overviewMetrics && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            <h3 className="text-sm font-semibold text-emerald-400">Live Today — Operational Snapshot</h3>
            <span className="text-xs text-ui-text-2 ml-auto">Source: Live operations data</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Today's Revenue Est.</p>
              <p className="text-xl font-bold text-emerald-400">${overviewMetrics.daily_revenue_estimate?.toLocaleString()}</p>
            </div>
            <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Avg Daily Rate</p>
              <p className="text-xl font-bold text-ui-text">${overviewMetrics.avg_daily_rate?.toFixed(0)}</p>
            </div>
            <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Occupancy</p>
              <p className="text-xl font-bold text-ui-text">{overviewMetrics.occupancy_rate_pct}%</p>
            </div>
            <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-0.5">Occupied Rooms</p>
              <p className="text-xl font-bold text-ui-text">{overviewMetrics.occupied} / {overviewMetrics.total_rooms}</p>
            </div>
          </div>
        </div>
      )}

      {/* 6-month summary stats */}
      <div className="grid grid-cols-3 gap-4">
        <StatCard
          label="6-Month Total Revenue"
          value={`$${total6mo.toLocaleString()}`}
          icon={<DollarSign className="w-5 h-5" />}
          color="emerald"
          delta={rangeLabel}
          deltaPositive
        />
        <StatCard
          label="Best Month"
          value={bestMonth}
          icon={<TrendingUp className="w-5 h-5" />}
          color="brand"
          delta="highest monthly revenue"
          deltaPositive
        />
        <StatCard
          label="Revenue Growth"
          value={`${growth >= 0 ? '+' : ''}${growth}%`}
          icon={growth >= 0 ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownRight className="w-5 h-5" />}
          color={growth >= 0 ? 'emerald' : 'red'}
          delta={growthLabel}
          deltaPositive={growth >= 0}
        />
      </div>

      {/* Revenue trend chart */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">6-Month Revenue Breakdown</h3>
        <p className="text-xs text-ui-text-2 mb-4">{rangeLabel} · Total, Room, and Upsell Revenue · USD</p>
        <AreaChart
          data={revenueChart}
          series={[
            { key: 'Total Revenue', label: 'Total Revenue' },
            { key: 'Room Revenue', label: 'Room Revenue' },
            { key: 'Upsell', label: 'Upsell Revenue' },
          ]}
          xKey="month"
          height={260}
        />
      </div>

      {/* Occupancy & rate metrics */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">Occupancy, ADR & RevPAR Trend</h3>
        <p className="text-xs text-ui-text-2 mb-4">{rangeLabel} · Occupancy and rate metrics</p>
        <AreaChart
          data={occChart}
          series={[
            { key: 'Occupancy %', label: 'Occupancy %' },
            { key: 'RevPAR ($)', label: 'RevPAR $' },
            { key: 'ADR ($)', label: 'ADR $' },
          ]}
          xKey="month"
          height={220}
        />
      </div>

      {/* Channel revenue by month */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">Channel Revenue by Month</h3>
        <p className="text-xs text-ui-text-2 mb-4">{rangeLabel} · USD per channel</p>
        <BarChart
          data={channelChart}
          series={[
            { key: 'Direct', label: 'Direct' },
            { key: 'Booking.com', label: 'Booking.com' },
            { key: 'Expedia', label: 'Expedia' },
            { key: 'Airbnb', label: 'Airbnb' },
            { key: 'GDS', label: 'GDS' },
          ]}
          xKey="month"
          height={240}
        />
      </div>

      {/* Monthly breakdown table */}
      <div className="rounded-xl border border-ui-border bg-ui-surface shadow-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-ui-border flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ui-text flex items-center gap-2">
            <CalendarDays className="w-3.5 h-3.5 text-emerald-400" /> Monthly Performance Table
          </h3>
          <span className="text-xs text-ui-text-2">{rangeLabel}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-ui-border">
                {['Month', 'Occupancy', 'ADR', 'RevPAR', 'Bookings', 'Room Revenue', 'Upsell', 'Total'].map(col => (
                  <th key={col} className="text-left py-2.5 px-4 text-[11px] font-semibold text-ui-text-2 uppercase tracking-wider whitespace-nowrap">{col}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-ui-border">
              {history.map(m => (
                <tr key={m.month_iso} className="hover:bg-emerald-500/3 transition-colors cursor-default">
                  <td className="py-3 px-4 font-semibold text-sm text-ui-text whitespace-nowrap">{m.month}</td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <div className="w-16 bg-ui-border rounded-full h-1 overflow-hidden">
                        <div className="h-full bg-emerald-400 rounded-full" style={{ width: `${m.occupancy_pct}%` }} />
                      </div>
                      <span className="text-sm tabular-nums text-ui-text">{m.occupancy_pct}%</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 tabular-nums text-sm text-ui-text">${m.adr}</td>
                  <td className="py-3 px-4 tabular-nums text-sm text-ui-text">${m.revpar}</td>
                  <td className="py-3 px-4 tabular-nums text-sm text-ui-text">{m.total_bookings}</td>
                  <td className="py-3 px-4 tabular-nums text-sm text-ui-text">${(m.room_revenue ?? 0).toLocaleString()}</td>
                  <td className="py-3 px-4 tabular-nums text-sm text-emerald-400">${(m.upsell_revenue ?? 0).toLocaleString()}</td>
                  <td className="py-3 px-4 tabular-nums text-sm font-semibold text-ui-text">${(m.total_revenue ?? 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ─── F&B helpers ──────────────────────────────────────────────────────────── */
interface FnBItem {
  saleId: string
  guestName: string
  roomNumber: string
  dept: string
  description: string
  amount: number
  postedAt: string
  category: string
  saleDate: string
}

const FNB_CATEGORIES: { key: string; label: string; color: string; bg: string; Icon: React.ElementType }[] = [
  { key: 'Room Service',  label: 'Room Service',  color: '#f97316', bg: '#f9731615', Icon: Soup },
  { key: 'Minibar',       label: 'Minibar',       color: '#a78bfa', bg: '#a78bfa15', Icon: CupSoda },
  { key: 'Bar & Drinks',  label: 'Bar & Drinks',  color: '#f59e0b', bg: '#f59e0b15', Icon: Wine },
  { key: 'Restaurant',    label: 'Restaurant',    color: '#10b981', bg: '#10b98115', Icon: UtensilsCrossed },
  { key: 'Breakfast',     label: 'Breakfast',     color: '#3b82f6', bg: '#3b82f615', Icon: Coffee },
  { key: 'Other F&B',     label: 'Other F&B',     color: '#9ca3af', bg: '#9ca3af15', Icon: ShoppingBag },
]

function fnbCategory(dept: string, desc: string): string {
  const d = desc.toLowerCase()
  if (d.includes('room service') || d.includes('room svc'))                         return 'Room Service'
  if (d.includes('minibar'))                                                         return 'Minibar'
  if (d.includes('breakfast'))                                                       return 'Breakfast'
  if (d.includes('restaurant') || d.includes('dinner') || d.includes('lunch'))      return 'Restaurant'
  if (d.includes('pool bar') || d.includes('cocktail') || d.includes('drink') ||
      (d.includes('bar') && !d.includes('minibar')))                                 return 'Bar & Drinks'
  if (dept === 'Dining')                                                              return 'Restaurant'
  return 'Other F&B'
}

/* ─── Sales Ledger Tab ─────────────────────────────────────────────────────── */
function SalesTab({ sales, totalRevenue, totalCollected, totalActivityRev, avgSaleValue, running }: {
  sales: Sale[]
  totalRevenue: number
  totalCollected: number
  totalActivityRev: number
  avgSaleValue: number
  running: RunningRevenue | null
}) {
  const [fnbFilter, setFnbFilter] = useState<string>('All')

  const deptTotals: Record<string, number> = {}
  sales.forEach(s => {
    Object.entries(s.subtotals ?? {}).forEach(([dept, amt]) => {
      deptTotals[dept] = (deptTotals[dept] ?? 0) + (amt as number)
    })
  })
  const deptChartData = Object.entries(deptTotals)
    .filter(([, v]) => v > 0)
    .map(([dept, amt]) => ({ dept: dept.charAt(0).toUpperCase() + dept.slice(1), amount: amt }))
    .sort((a, b) => b.amount - a.amount)

  const _salesByDate = new Map<string, { total: number; count: number }>()
  sales.forEach(s => {
    if (!_salesByDate.has(s.sale_date)) _salesByDate.set(s.sale_date, { total: 0, count: 0 })
    const e = _salesByDate.get(s.sale_date)!
    e.total += s.total_charges
    e.count++
  })
  const salesTrendData = Array.from(_salesByDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { total, count }]) => ({ date: date.slice(5), 'Total Sales': total, checkouts: count }))

  // ── F&B data derived from line items
  const allFnbItems: FnBItem[] = []
  sales.forEach(s => {
    (s.line_items ?? []).forEach(li => {
      if (li.dept === 'F&B' || li.dept === 'Dining') {
        allFnbItems.push({
          saleId: s.id,
          guestName: s.guest_name || '—',
          roomNumber: s.room_number,
          dept: li.dept,
          description: li.description,
          amount: li.amount,
          postedAt: li.posted_at,
          category: fnbCategory(li.dept, li.description),
          saleDate: s.sale_date,
        })
      }
    })
  })
  allFnbItems.sort((a, b) => b.postedAt.localeCompare(a.postedAt))

  const totalFnb    = allFnbItems.reduce((s, i) => s + i.amount, 0)
  const totalFnbRev = (deptTotals.fb ?? 0) + (deptTotals.dining ?? 0)
  const fnbPct      = totalRevenue > 0 ? Math.round(totalFnbRev / totalRevenue * 100) : 0
  const avgFnbPerStay = sales.length > 0 ? Math.round(totalFnbRev / sales.length) : 0

  const fnbByCategory: Record<string, { amount: number; count: number }> = {}
  allFnbItems.forEach(i => {
    if (!fnbByCategory[i.category]) fnbByCategory[i.category] = { amount: 0, count: 0 }
    fnbByCategory[i.category].amount += i.amount
    fnbByCategory[i.category].count  += 1
  })
  const fnbCatChart = FNB_CATEGORIES
    .map(c => ({ category: c.label, revenue: fnbByCategory[c.key]?.amount ?? 0, count: fnbByCategory[c.key]?.count ?? 0 }))
    .filter(c => c.revenue > 0)

  const filteredFnbItems = fnbFilter === 'All'
    ? allFnbItems
    : allFnbItems.filter(i => i.category === fnbFilter)

  const _fnbTrendMap = new Map<string, Record<string, number>>()
  allFnbItems.forEach(item => {
    if (!_fnbTrendMap.has(item.saleDate)) _fnbTrendMap.set(item.saleDate, {})
    const e = _fnbTrendMap.get(item.saleDate)!
    e[item.category] = (e[item.category] ?? 0) + 1
  })
  const fnbTrendData = Array.from(_fnbTrendMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, counts]) => ({ date: date.slice(5), ...counts }))

  const _activeFnbCats = FNB_CATEGORIES.filter(c => (fnbByCategory[c.key]?.count ?? 0) > 0)
  const fnbTrendSeries = (fnbFilter === 'All' ? _activeFnbCats : _activeFnbCats.filter(c => c.key === fnbFilter))
    .map(c => ({ key: c.key, label: c.label, color: c.color }))

  function deptBg(dept: string) {
    const map: Record<string, string> = {
      Room: '#3b82f620', Fb: '#f59e0b20', Spa: '#a78bfa20', Activities: '#34d39920', Dining: '#f9731620', Other: '#6b728020',
    }
    return map[dept] ?? '#6b728020'
  }
  function deptFg(dept: string) {
    const map: Record<string, string> = {
      Room: '#3b82f6', Fb: '#f59e0b', Spa: '#a78bfa', Activities: '#34d399', Dining: '#f97316', Other: '#9ca3af',
    }
    return map[dept] ?? '#9ca3af'
  }

  return (
    <div className="space-y-6">
      {/* Running Revenue panel */}
      {running && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <div className="flex items-center gap-2 mb-4">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
            <h3 className="text-sm font-semibold text-emerald-400">Running Checkout Revenue</h3>
            <span className="text-xs text-ui-text-2 ml-auto">Source: sales.json · Actual checkout totals</span>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <div className="bg-ui-surface rounded-lg border border-emerald-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1 flex items-center gap-1">
                <DollarSign className="w-3 h-3" /> Today
              </p>
              <p className="text-2xl font-bold text-emerald-400">${running.daily.revenue.toLocaleString()}</p>
              <p className="text-[11px] text-ui-text-2 mt-0.5">{running.daily.checkouts} checkout{running.daily.checkouts !== 1 ? 's' : ''} · {running.today}</p>
            </div>
            <div className="bg-ui-surface rounded-lg border border-blue-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1 flex items-center gap-1">
                <CalendarDays className="w-3 h-3" /> This Week
              </p>
              <p className="text-2xl font-bold text-blue-400">${running.weekly.revenue.toLocaleString()}</p>
              <p className="text-[11px] text-ui-text-2 mt-0.5">{running.weekly.checkouts} checkout{running.weekly.checkouts !== 1 ? 's' : ''} · from {running.week_start}</p>
            </div>
            <div className="bg-ui-surface rounded-lg border border-amber-500/20 px-4 py-3">
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1 flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> This Month
              </p>
              <p className="text-2xl font-bold text-amber-400">${running.monthly.revenue.toLocaleString()}</p>
              <p className="text-[11px] text-ui-text-2 mt-0.5">{running.monthly.checkouts} checkout{running.monthly.checkouts !== 1 ? 's' : ''} · {running.month}</p>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Checkouts" value={sales.length} icon={<ShoppingBag className="w-5 h-5" />} color="brand" />
        <StatCard label="Total Revenue Billed" value={`$${totalRevenue.toLocaleString()}`} icon={<DollarSign className="w-5 h-5" />} color="emerald" />
        <StatCard label="Activity Revenue" value={`$${totalActivityRev.toLocaleString()}`} icon={<Activity className="w-5 h-5" />} color="amber"
          delta="billed to room" deltaPositive />
        <StatCard label="Avg Sale Value" value={`$${avgSaleValue.toLocaleString()}`} icon={<TrendingUp className="w-5 h-5" />} color="brand"
          delta="per checkout" deltaPositive />
      </div>

      {sales.length === 0 ? (
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-12 text-center">
          <ShoppingBag className="w-10 h-10 text-ui-text-2 mx-auto mb-3 opacity-40" />
          <p className="text-sm font-medium text-ui-text mb-1">No sales recorded yet</p>
          <p className="text-xs text-ui-text-2">Sales are recorded automatically when a guest checks out via the Front Desk.</p>
        </div>
      ) : (
        <>
          {/* ── F&B Services & Products Panel ── */}
          {allFnbItems.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 shadow-card overflow-hidden">
              {/* Header */}
              <div className="px-5 py-3.5 border-b border-amber-500/20 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-amber-400 flex items-center gap-2">
                  <UtensilsCrossed className="w-3.5 h-3.5" /> F&amp;B Services &amp; Products — Live
                </h3>
                <span className="text-xs text-ui-text-2">{allFnbItems.length} items across {sales.length} checkout{sales.length !== 1 ? 's' : ''}</span>
              </div>

              <div className="p-5 space-y-5 bg-ui-surface">
                {/* F&B KPI row */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/8 px-4 py-3">
                    <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-0.5">F&amp;B Revenue</p>
                    <p className="text-xl font-bold text-amber-400">${(deptTotals.fb ?? 0).toLocaleString()}</p>
                    <p className="text-[10px] text-ui-text-2 mt-0.5">room service · minibar · bar</p>
                  </div>
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-4 py-3">
                    <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-0.5">Dining Revenue</p>
                    <p className="text-xl font-bold text-emerald-400">${(deptTotals.dining ?? 0).toLocaleString()}</p>
                    <p className="text-[10px] text-ui-text-2 mt-0.5">restaurant &amp; dining</p>
                  </div>
                  <div className="rounded-lg border border-blue-500/25 bg-blue-500/8 px-4 py-3">
                    <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-0.5">F&amp;B % of Total</p>
                    <p className="text-xl font-bold text-blue-400">{fnbPct}%</p>
                    <p className="text-[10px] text-ui-text-2 mt-0.5">of total billed revenue</p>
                  </div>
                  <div className="rounded-lg border border-purple-500/25 bg-purple-500/8 px-4 py-3">
                    <p className="text-[10px] text-ui-text-2 uppercase tracking-wider mb-0.5">Avg F&amp;B / Stay</p>
                    <p className="text-xl font-bold text-purple-400">${avgFnbPerStay}</p>
                    <p className="text-[10px] text-ui-text-2 mt-0.5">per checkout</p>
                  </div>
                </div>

                {/* Category breakdown */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Category cards */}
                  <div>
                    <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wider mb-3">Revenue by Category</p>
                    <div className="space-y-2">
                      {FNB_CATEGORIES.filter(c => fnbByCategory[c.key]?.amount > 0).map(cat => {
                        const { amount, count } = fnbByCategory[cat.key] ?? { amount: 0, count: 0 }
                        const pct = totalFnb > 0 ? Math.round(amount / totalFnb * 100) : 0
                        return (
                          <button
                            key={cat.key}
                            onClick={() => setFnbFilter(fnbFilter === cat.key ? 'All' : cat.key)}
                            className={`w-full flex items-center gap-3 p-3 rounded-lg border transition-all text-left ${
                              fnbFilter === cat.key
                                ? 'border-opacity-60 bg-opacity-20 scale-[1.01]'
                                : 'border-ui-border hover:border-opacity-50'
                            }`}
                            style={fnbFilter === cat.key ? { borderColor: cat.color, backgroundColor: cat.bg } : {}}
                          >
                            <div className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0"
                              style={{ backgroundColor: cat.bg, color: cat.color }}>
                              <cat.Icon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-xs font-semibold text-ui-text">{cat.label}</span>
                                <span className="text-xs font-bold text-ui-text">${amount.toLocaleString()}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <div className="flex-1 bg-ui-border rounded-full h-1 overflow-hidden">
                                  <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: cat.color }} />
                                </div>
                                <span className="text-[10px] text-ui-text-2 whitespace-nowrap">{pct}% · {count} item{count !== 1 ? 's' : ''}</span>
                              </div>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {/* Bar chart */}
                  <div>
                    <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wider mb-3">Category Chart</p>
                    <BarChart
                      data={fnbCatChart}
                      series={[{ key: 'revenue', label: 'Revenue ($)' }]}
                      xKey="category"
                      height={220}
                    />
                  </div>
                </div>

                {/* F&B category trend line chart */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-semibold text-ui-text-2 uppercase tracking-wider">
                      {fnbFilter === 'All' ? 'Category Trend — Orders by Date' : `${fnbFilter} — Orders by Date`}
                    </p>
                    {fnbFilter !== 'All' && (
                      <button onClick={() => setFnbFilter('All')}
                        className="text-xs text-ui-text-2 hover:text-ui-text transition-colors underline underline-offset-2">
                        Clear filter
                      </button>
                    )}
                  </div>
                  {fnbTrendData.length > 0
                    ? <AreaChart data={fnbTrendData} series={fnbTrendSeries} xKey="date" height={240} gradient={false} />
                    : <p className="text-xs text-ui-text-2 py-6 text-center">No F&B data available.</p>
                  }
                  {allFnbItems.length > 0 && (
                    <p className="text-[10px] text-ui-text-2 mt-2 px-1">
                      Total F&amp;B billed: <span className="font-semibold text-amber-400">${totalFnb.toLocaleString()}</span>
                      <span className="ml-2 opacity-60">· click a category above to filter</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {deptChartData.length > 0 && (
            <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
              <h3 className="text-sm font-semibold text-ui-text mb-4 flex items-center gap-2">
                <BarChart2 className="w-3.5 h-3.5 text-emerald-400" /> Revenue by Department (All Checkouts)
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {deptChartData.map(({ dept, amount }) => (
                  <div key={dept} className="rounded-lg border border-ui-border bg-ui-elevated p-3 text-center">
                    <div className="w-7 h-7 rounded-full mx-auto mb-1.5 flex items-center justify-center"
                      style={{ backgroundColor: deptBg(dept) }}>
                      <span className="text-[10px] font-bold" style={{ color: deptFg(dept) }}>{dept.charAt(0)}</span>
                    </div>
                    <p className="text-[10px] text-ui-text-2 mb-0.5 truncate">{dept}</p>
                    <p className="text-sm font-bold text-ui-text">${amount.toLocaleString()}</p>
                    <p className="text-[10px] text-ui-text-2">
                      {totalRevenue > 0 ? Math.round(amount / totalRevenue * 100) : 0}%
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-ui-border bg-ui-surface shadow-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                <Receipt className="w-3.5 h-3.5 text-emerald-400" /> Checkout Sales by Date
              </h3>
              <span className="text-xs text-ui-text-2">{sales.length} checkout{sales.length !== 1 ? 's' : ''}</span>
            </div>
            {salesTrendData.length > 0
              ? <AreaChart
                  data={salesTrendData}
                  series={[{ key: 'Total Sales', label: 'Total Sales ($)', color: '#10b981' }]}
                  xKey="date"
                  height={260}
                  gradient={false}
                />
              : <p className="text-xs text-ui-text-2 py-10 text-center">No checkout sales data available.</p>
            }
            {sales.length > 0 && (
              <p className="text-[10px] text-ui-text-2 mt-2 px-1">
                Grand total: <span className="font-semibold text-emerald-400">${totalRevenue.toLocaleString()}</span>
                <span className="ml-2 opacity-60">· avg ${Math.round(totalRevenue / sales.length).toLocaleString()} / checkout</span>
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}

/* ─── Overview Dashboard ───────────────────────────────────────────── */
function OverviewDashboard({
  summary, overviewMetrics, history, channels, cancellations,
  upsellMeta, sales, salesMeta, runningRevenue, forecastMeta, cancelMeta,
}: {
  summary: RevenueSummary | null
  overviewMetrics: OverviewMetrics | null
  history: RevHistoryMonth[]
  channels: Channel[]
  cancellations: Cancellation[]
  upsellMeta: { totalRevenue: number; overallAcceptance: number }
  sales: Sale[]
  salesMeta: { totalRevenue: number; totalCollected: number; totalActivityRev: number; avgSaleValue: number }
  runningRevenue: RunningRevenue | null
  forecastMeta: { avgOcc: number; avgRevpar: number; sevenDayRev: number; thirtyDayRev: number }
  cancelMeta: { totalLost: number; totalPenalties: number }
}) {
  // Revenue mix from sales dept totals
  const deptTotals: Record<string, number> = {}
  sales.forEach(s => {
    Object.entries(s.subtotals ?? {}).forEach(([dept, amt]) => {
      deptTotals[dept] = (deptTotals[dept] ?? 0) + (amt as number)
    })
  })
  const revMixSlices = [
    { name: 'Rooms',      value: deptTotals.room ?? 0,       color: '#10b981' },
    { name: 'F&B',        value: (deptTotals.fb ?? 0) + (deptTotals.dining ?? 0), color: '#f59e0b' },
    { name: 'Activities', value: deptTotals.activities ?? 0, color: '#60a5fa' },
    { name: 'Spa',        value: deptTotals.spa ?? 0,        color: '#a78bfa' },
    { name: 'Other',      value: deptTotals.other ?? 0,      color: '#94a3b8' },
  ].filter(s => s.value > 0)

  // Channel mix donut
  const channelSlices = channels.map((c, i) => ({
    name: c.name,
    value: c.monthly_revenue,
    color: ['#10b981','#3b82f6','#f59e0b','#f472b6','#a78bfa'][i % 5],
  }))

  // 6-month area chart (condensed)
  const trendData = history.map(m => ({
    month: m.month_short,
    'Total': m.total_revenue,
    'Rooms': m.room_revenue,
    'Upsell': m.upsell_revenue,
  }))

  // Occupancy trend
  const occData = history.map(m => ({
    month: m.month_short,
    'Occupancy': m.occupancy_pct,
    'RevPAR': m.revpar,
  }))

  // Channel revenue bar
  const channelBarData = channels.map(c => ({
    channel: c.name.replace('Booking.com','Booking').replace('Direct','Direct'),
    revenue: c.monthly_revenue,
    net: c.monthly_revenue - (c.commission_cost ?? 0),
  }))

  const totalChannelRev = channels.reduce((s, c) => s + c.monthly_revenue, 0)
  const totalCommission = channels.reduce((s, c) => s + (c.commission_cost ?? 0), 0)
  const netRetained     = totalChannelRev - totalCommission
  const parityOpen      = summary?.open_parity_alerts ?? 0

  return (
    <div className="space-y-6">

      {/* ── Running Revenue ── */}
      {runningRevenue && (
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: "Today's Revenue", value: runningRevenue.daily.revenue, sub: `${runningRevenue.daily.checkouts} checkout${runningRevenue.daily.checkouts !== 1 ? 's' : ''} · ${runningRevenue.today}`, color: 'text-emerald-400', border: 'border-emerald-500/30 bg-emerald-500/5' },
            { label: 'This Week',        value: runningRevenue.weekly.revenue, sub: `${runningRevenue.weekly.checkouts} checkouts · from ${runningRevenue.week_start}`, color: 'text-blue-400', border: 'border-blue-500/30 bg-blue-500/5' },
            { label: 'This Month',       value: runningRevenue.monthly.revenue, sub: `${runningRevenue.monthly.checkouts} checkouts · ${runningRevenue.month}`, color: 'text-amber-400', border: 'border-amber-500/30 bg-amber-500/5' },
          ].map(card => (
            <div key={card.label} className={`rounded-xl border p-5 ${card.border}`}>
              <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1">{card.label}</p>
              <p className={`text-3xl font-bold ${card.color}`}>${card.value.toLocaleString()}</p>
              <p className="text-xs text-ui-text-2 mt-1">{card.sub}</p>
            </div>
          ))}
        </div>
      )}

      {/* ── Revenue Mix + Channel Mix ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Revenue breakdown donut */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Revenue Mix by Department</h3>
          <p className="text-xs text-ui-text-2 mb-3">From settled guest folios</p>
          {revMixSlices.length > 0 ? (
            <>
              <DonutChart
                data={revMixSlices}
                height={220}
                centerLabel="Total"
                centerValue={`$${(salesMeta.totalRevenue / 1000).toFixed(0)}k`}
                showLegend
              />
              <div className="grid grid-cols-2 gap-2 mt-3">
                {revMixSlices.map(s => (
                  <div key={s.name} className="flex items-center justify-between text-xs px-2 py-1.5 rounded-lg bg-ui-bg border border-ui-border">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: s.color }} />
                      {s.name}
                    </span>
                    <span className="font-semibold text-ui-text">${s.value.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-ui-text-2 text-center py-12">No sales data yet.</p>
          )}
        </div>

        {/* Channel mix donut + commission */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Channel Revenue Mix</h3>
          <p className="text-xs text-ui-text-2 mb-3">Monthly gross vs net after commission</p>
          <DonutChart
            data={channelSlices}
            height={180}
            centerLabel="Gross"
            centerValue={`$${(totalChannelRev / 1000).toFixed(0)}k`}
            showLegend
          />
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-emerald-500/5 border border-emerald-500/20 px-3 py-2">
              <p className="text-[10px] text-ui-text-2 mb-0.5">Gross Revenue</p>
              <p className="text-sm font-bold text-emerald-400">${totalChannelRev.toLocaleString()}</p>
            </div>
            <div className="rounded-lg bg-red-500/5 border border-red-500/20 px-3 py-2">
              <p className="text-[10px] text-ui-text-2 mb-0.5">Commission Paid</p>
              <p className="text-sm font-bold text-red-400">${totalCommission.toLocaleString()}</p>
            </div>
            <div className="rounded-lg bg-blue-500/5 border border-blue-500/20 px-3 py-2">
              <p className="text-[10px] text-ui-text-2 mb-0.5">Net Retained</p>
              <p className="text-sm font-bold text-blue-400">${netRetained.toLocaleString()}</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── 6-Month Trends ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">6-Month Revenue Trend</h3>
          <p className="text-xs text-ui-text-2 mb-4">Total · Rooms · Upsell · USD</p>
          <AreaChart data={trendData} series={[
            { key: 'Total',  label: 'Total Revenue' },
            { key: 'Rooms',  label: 'Room Revenue' },
            { key: 'Upsell', label: 'Upsell Revenue' },
          ]} xKey="month" height={220} />
        </div>

        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
          <h3 className="text-sm font-semibold text-ui-text mb-1">Occupancy & RevPAR Trend</h3>
          <p className="text-xs text-ui-text-2 mb-4">6 months · Occupancy % and RevPAR $</p>
          <AreaChart data={occData} series={[
            { key: 'Occupancy', label: 'Occupancy %' },
            { key: 'RevPAR',    label: 'RevPAR $' },
          ]} xKey="month" height={220} />
        </div>
      </div>

      {/* ── Channel gross vs net bar ── */}
      <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
        <h3 className="text-sm font-semibold text-ui-text mb-1">Monthly Revenue by Channel — Gross vs Net</h3>
        <p className="text-xs text-ui-text-2 mb-4">Gross billed revenue vs net after commission deduction · USD</p>
        <BarChart
          data={channelBarData}
          series={[
            { key: 'revenue', label: 'Gross Revenue', color: '#3b82f6' },
            { key: 'net',     label: 'Net Revenue',   color: '#10b981' },
          ]}
          xKey="channel"
          height={220}
        />
      </div>

      {/* ── Health Scorecards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Occupancy */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-4">
          <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-2">Live Occupancy</p>
          <div className="flex items-end gap-1 mb-2">
            <span className="text-3xl font-bold text-ui-text">{overviewMetrics?.occupancy_rate_pct ?? 0}</span>
            <span className="text-sm text-ui-text-2 mb-0.5">%</span>
          </div>
          <div className="h-2 bg-ui-border rounded-full overflow-hidden mb-1">
            <div className={`h-full rounded-full transition-all ${
              (overviewMetrics?.occupancy_rate_pct ?? 0) >= 90 ? 'bg-emerald-400' :
              (overviewMetrics?.occupancy_rate_pct ?? 0) >= 75 ? 'bg-blue-400' : 'bg-amber-400'
            }`} style={{ width: `${overviewMetrics?.occupancy_rate_pct ?? 0}%` }} />
          </div>
          <p className="text-xs text-ui-text-2">{overviewMetrics?.occupied ?? 0} / {overviewMetrics?.total_rooms ?? 0} rooms</p>
        </div>

        {/* Cancellations */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-4">
          <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-2">Cancellation Impact</p>
          <p className="text-3xl font-bold text-red-400 mb-2">${cancelMeta.totalLost.toLocaleString()}</p>
          <div className="h-2 bg-ui-border rounded-full overflow-hidden mb-1">
            <div className="h-full bg-emerald-400 rounded-full transition-all"
              style={{ width: `${cancelMeta.totalLost > 0 ? Math.round(cancelMeta.totalPenalties / cancelMeta.totalLost * 100) : 0}%` }} />
          </div>
          <p className="text-xs text-ui-text-2">${cancelMeta.totalPenalties.toLocaleString()} recovered · {cancellations.length} cancels</p>
        </div>

        {/* Upsell */}
        <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-4">
          <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-2">Upsell Performance</p>
          <p className="text-3xl font-bold text-emerald-400 mb-2">${upsellMeta.totalRevenue.toLocaleString()}</p>
          <div className="h-2 bg-ui-border rounded-full overflow-hidden mb-1">
            <div className="h-full bg-emerald-400 rounded-full transition-all"
              style={{ width: `${Math.min(upsellMeta.overallAcceptance, 100)}%` }} />
          </div>
          <p className="text-xs text-ui-text-2">{upsellMeta.overallAcceptance}% acceptance rate</p>
        </div>

        {/* Parity */}
        <div className={`bg-ui-surface rounded-xl border shadow-card p-4 ${parityOpen > 0 ? 'border-amber-500/30' : 'border-ui-border'}`}>
          <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-2">Rate Parity</p>
          <p className={`text-3xl font-bold mb-2 ${parityOpen > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {parityOpen > 0 ? `${parityOpen} open` : '✓ Clear'}
          </p>
          <div className="h-2 bg-ui-border rounded-full overflow-hidden mb-1">
            <div className={`h-full rounded-full transition-all ${parityOpen > 0 ? 'bg-amber-400' : 'bg-emerald-400'}`}
              style={{ width: parityOpen > 0 ? '60%' : '100%' }} />
          </div>
          <p className="text-xs text-ui-text-2">{parityOpen > 0 ? 'Rate parity alerts require attention' : 'All channels in parity'}</p>
        </div>
      </div>

      {/* ── 30-day Forecast mini ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Avg Occupancy (30d)', value: `${forecastMeta.avgOcc}%`,        color: 'text-blue-400' },
          { label: 'Avg RevPAR (30d)',     value: `$${forecastMeta.avgRevpar}`,     color: 'text-emerald-400' },
          { label: '7-Day Rev Forecast',   value: `$${forecastMeta.sevenDayRev.toLocaleString()}`,  color: 'text-amber-400' },
          { label: '30-Day Rev Forecast',  value: `$${forecastMeta.thirtyDayRev.toLocaleString()}`, color: 'text-ui-text' },
        ].map(kpi => (
          <div key={kpi.label} className="bg-ui-surface rounded-xl border border-ui-border shadow-card px-4 py-3">
            <p className="text-[11px] text-ui-text-2 uppercase tracking-wider mb-1">{kpi.label}</p>
            <p className={`text-xl font-bold ${kpi.color}`}>{kpi.value}</p>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ─── Main Page ────────────────────────────────────────────────────── */
const SUB_TABS: { id: SubTab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview',      label: 'Overview',              icon: <BarChart2 className="w-3.5 h-3.5" /> },
  { id: 'history',       label: 'Revenue History',       icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: 'rates',         label: 'Rates & Channels',      icon: <Globe className="w-3.5 h-3.5" /> },
  { id: 'forecast',      label: 'Demand Forecast',       icon: <CalendarDays className="w-3.5 h-3.5" /> },
  { id: 'cancellations', label: 'Cancellations & Yield', icon: <XCircle className="w-3.5 h-3.5" /> },
  { id: 'billing',       label: 'Billing & Folios',      icon: <Receipt className="w-3.5 h-3.5" /> },
  { id: 'upsell',        label: 'Upselling',             icon: <TrendingUp className="w-3.5 h-3.5" /> },
  { id: 'sales',         label: 'Sales Ledger',          icon: <ShoppingBag className="w-3.5 h-3.5" /> },
]

export function RevenuePage() {
  const [subTab, setSubTab] = useState<SubTab>('overview')
  const [loading, setLoading] = useState(true)

  const [summary, setSummary] = useState<RevenueSummary | null>(null)
  const [overviewMetrics, setOverviewMetrics] = useState<OverviewMetrics | null>(null)
  const [history, setHistory] = useState<RevHistoryMonth[]>([])
  const [historyMeta, setHistoryMeta] = useState({ total6mo: 0, bestMonth: '', growth: 0 })
  const [rates, setRates] = useState<RatePlan[]>([])
  const [channels, setChannels] = useState<Channel[]>([])
  const [alerts, setAlerts] = useState<ParityAlert[]>([])
  const [forecast, setForecast] = useState<ForecastDay[]>([])
  const [forecastMeta, setForecastMeta] = useState({
    avgOcc: 0, avgRevpar: 0, highDemand: 0, lowDemand: 0,
    sevenDayRev: 0, thirtyDayRev: 0, activitySharePct: 0, bestDayDate: '', bestDayTotal: 0,
    thirtyDayActivityRev: 0, thirtyDayUpsellRev: 0,
  })
  const [cancellations, setCancellations] = useState<Cancellation[]>([])
  const [cancelMeta, setCancelMeta] = useState({ totalLost: 0, totalPenalties: 0 })
  const [folios, setFolios] = useState<Folio[]>([])
  const [folioMeta, setFolioMeta] = useState({ totalBalance: 0, openDisputes: 0 })
  const [upsellOffers, setUpsellOffers] = useState<UpsellOffer[]>([])
  const [upsellMeta, setUpsellMeta] = useState({ totalRevenue: 0, overallAcceptance: 0 })
  const [sales, setSales] = useState<Sale[]>([])
  const [salesMeta, setSalesMeta] = useState({ totalRevenue: 0, totalCollected: 0, totalActivityRev: 0, avgSaleValue: 0 })
  const [runningRevenue, setRunningRevenue] = useState<RunningRevenue | null>(null)

  const fetchData = () => {
    Promise.all([
      fetch('/api/revenue/summary').then(r => r.json()),
      fetch('/api/revenue/rates').then(r => r.json()),
      fetch('/api/revenue/channels').then(r => r.json()),
      fetch('/api/revenue/parity-alerts').then(r => r.json()),
      fetch('/api/revenue/forecast').then(r => r.json()),
      fetch('/api/revenue/cancellations').then(r => r.json()),
      fetch('/api/revenue/folios').then(r => r.json()),
      fetch('/api/revenue/upsell').then(r => r.json()),
      fetch('/api/summary').then(r => r.json()),
      fetch('/api/revenue/history').then(r => r.json()),
      fetch('/api/sales').then(r => r.json()),
      fetch('/api/revenue/running').then(r => r.json()),
    ]).then(([s, r, ch, pa, fc, cxl, fol, us, ov, hist, sl, rv]) => {
      setSummary(s)
      setOverviewMetrics(ov.metrics ?? null)
      setHistory(hist.history ?? [])
      setHistoryMeta({ total6mo: hist.total_6_months ?? 0, bestMonth: hist.best_month ?? '', growth: hist.mom_growth_pct ?? 0 })
      setRates(r.rate_plans ?? [])
      setChannels(ch.channels ?? [])
      setAlerts(pa.alerts ?? [])
      setForecast(fc.forecast ?? [])
      setForecastMeta({
        avgOcc: fc.avg_occupancy_pct ?? 0,
        avgRevpar: fc.avg_revpar ?? 0,
        highDemand: fc.high_demand_dates ?? 0,
        lowDemand: fc.low_demand_dates ?? 0,
        sevenDayRev: fc.seven_day_total_revenue ?? 0,
        thirtyDayRev: fc.thirty_day_total_revenue ?? 0,
        activitySharePct: fc.activity_revenue_share_pct ?? 0,
        bestDayDate: fc.best_day_date ?? '',
        bestDayTotal: fc.best_day_total ?? 0,
        thirtyDayActivityRev: fc.thirty_day_activity_revenue ?? 0,
        thirtyDayUpsellRev: fc.thirty_day_upsell_revenue ?? 0,
      })
      setCancellations(cxl.cancellations ?? [])
      setCancelMeta({ totalLost: cxl.total_revenue_lost ?? 0, totalPenalties: cxl.total_penalties_collected ?? 0 })
      setFolios(fol.folios ?? [])
      setFolioMeta({ totalBalance: fol.total_balance_due ?? 0, openDisputes: fol.open_disputes ?? 0 })
      setUpsellOffers(us.offers ?? [])
      setUpsellMeta({ totalRevenue: us.total_monthly_revenue ?? 0, overallAcceptance: us.overall_acceptance_rate_pct ?? 0 })
      setSales(sl.sales ?? [])
      setSalesMeta({
        totalRevenue:     sl.total_revenue ?? 0,
        totalCollected:   sl.total_collected ?? 0,
        totalActivityRev: sl.total_activity_revenue ?? 0,
        avgSaleValue:     sl.avg_sale_value ?? 0,
      })
      setRunningRevenue(rv?.today ? rv : null)
    }).catch(console.error).finally(() => setLoading(false))
  }

  useEffect(() => { fetchData() }, [])

  if (loading) return (
    <div className="flex-1 flex items-center justify-center">
      <Spinner size="lg" label="Loading revenue data…" />
    </div>
  )

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Revenue & Business"
        subtitle={overviewMetrics
          ? `Today · Revenue est. $${overviewMetrics.daily_revenue_estimate?.toLocaleString()} · ADR $${overviewMetrics.avg_daily_rate?.toFixed(0)} · Occupancy ${overviewMetrics.occupancy_rate_pct}%`
          : `Today's RevPAR: $${summary?.today_revpar ?? '—'} · ADR: $${summary?.today_adr ?? '—'} · Occupancy: ${summary?.today_occupancy_pct ?? '—'}%`}
        actions={
          <Button variant="secondary" size="sm" icon={<RefreshCw className="w-3.5 h-3.5" />} onClick={fetchData}>
            Refresh
          </Button>
        }
      />

      <div className="px-6 pt-5 pb-6 space-y-5">
        {/* Top KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Monthly Revenue"
            value={`$${summary?.monthly_revenue?.toLocaleString() ?? 0}`}
            icon={<DollarSign className="w-5 h-5" />}
            color="emerald"
          />
          <StatCard
            label="Parity Alerts Open"
            value={summary?.open_parity_alerts ?? 0}
            icon={<AlertTriangle className="w-5 h-5" />}
            color={summary?.open_parity_alerts ? 'amber' : 'emerald'}
            delta={summary?.open_parity_alerts ? 'requires attention' : 'all clear'}
            deltaPositive={!summary?.open_parity_alerts}
          />
          <StatCard
            label="Cancellation Rev Lost"
            value={`$${summary?.cancellation_revenue_lost?.toLocaleString() ?? 0}`}
            icon={<XCircle className="w-5 h-5" />}
            color="red"
            delta="past 30 days"
            deltaPositive={false}
          />
          <StatCard
            label="Monthly Upsell Rev"
            value={`$${summary?.monthly_upsell_revenue?.toLocaleString() ?? 0}`}
            icon={<TrendingUp className="w-5 h-5" />}
            color="emerald"
            delta="incremental revenue"
            deltaPositive
          />
        </div>

        {/* Sub-module tabs */}
        <div className="border-b border-ui-border">
          <div className="flex gap-0.5 overflow-x-auto">
            {SUB_TABS.map(tab => (
              <button key={tab.id} onClick={() => setSubTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${
                  subTab === tab.id ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-ui-text-2 hover:text-ui-text'
                }`}>
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab content */}
        {subTab === 'overview' && (
          <OverviewDashboard
            summary={summary}
            overviewMetrics={overviewMetrics}
            history={history}
            channels={channels}
            cancellations={cancellations}
            upsellMeta={upsellMeta}
            sales={sales}
            salesMeta={salesMeta}
            runningRevenue={runningRevenue}
            forecastMeta={forecastMeta}
            cancelMeta={cancelMeta}
          />
        )}
        {subTab === 'history' && (
          <RevenueHistorySection
            history={history}
            total6mo={historyMeta.total6mo}
            bestMonth={historyMeta.bestMonth}
            growth={historyMeta.growth}
            overviewMetrics={overviewMetrics}
          />
        )}
        {subTab === 'rates' && (
          <RatesChannelsTab rates={rates} channels={channels} alerts={alerts} />
        )}
        {subTab === 'forecast' && (
          <DemandForecastTab
            forecast={forecast}
            avgOcc={forecastMeta.avgOcc}
            avgRevpar={forecastMeta.avgRevpar}
            highDemand={forecastMeta.highDemand}
            lowDemand={forecastMeta.lowDemand}
            sevenDayRev={forecastMeta.sevenDayRev}
            thirtyDayRev={forecastMeta.thirtyDayRev}
            activitySharePct={forecastMeta.activitySharePct}
            bestDayTotal={forecastMeta.bestDayTotal}
            thirtyDayActivityRev={forecastMeta.thirtyDayActivityRev}
            thirtyDayUpsellRev={forecastMeta.thirtyDayUpsellRev}
          />
        )}
        {subTab === 'cancellations' && (
          <CancellationsTab
            cancellations={cancellations}
            totalLost={cancelMeta.totalLost}
            totalPenalties={cancelMeta.totalPenalties}
          />
        )}
        {subTab === 'billing' && (
          <BillingFoliosTab
            folios={folios}
            totalBalance={folioMeta.totalBalance}
            openDisputes={folioMeta.openDisputes}
          />
        )}
        {subTab === 'upsell' && (
          <UpsellTab
            offers={upsellOffers}
            totalRevenue={upsellMeta.totalRevenue}
            overallAcceptance={upsellMeta.overallAcceptance}
          />
        )}
        {subTab === 'sales' && (
          <SalesTab
            sales={sales}
            totalRevenue={salesMeta.totalRevenue}
            totalCollected={salesMeta.totalCollected}
            totalActivityRev={salesMeta.totalActivityRev}
            avgSaleValue={salesMeta.avgSaleValue}
            running={runningRevenue}
          />
        )}
      </div>
    </div>
  )
}
