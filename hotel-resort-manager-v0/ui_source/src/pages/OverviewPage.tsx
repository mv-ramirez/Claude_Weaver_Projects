import { useEffect, useState } from 'react'
import { Building2, Users, Wrench, AlertTriangle, BedDouble, ClipboardList, DollarSign, CalendarDays, TrendingUp } from 'lucide-react'
import { BarChart as RechartsBar, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { PageHeader } from '../components/PageHeader'
import { StatCard } from '../components/StatCard'
import { DonutChart } from '../components/charts/DonutChart'
import { BarChart } from '../components/charts/BarChart'
import { Alert } from '../components/ui/Alert'
import { useChartTheme } from '../hooks/useChartTheme'

interface OperationalAlert {
  type: 'complaints' | 'staffing' | 'maintenance'
  severity: 'critical' | 'warning'
  title: string
  details: string
}

interface SummaryData {
  alerts: (OperationalAlert | string)[]
  occupancy: { occupied_rooms: number; total_rooms: number; occupancy_pct: number }
  service_requests: { open: number; high_priority: number }
  complaints: { open: number; critical: number; escalated: number }
  staffing: { scheduled_today: number; active: number; absent: number; completed: number }
  housekeeping: { pending_tasks: number; open_work_orders: number; critical_work_orders: number }
}

interface MetricsData {
  total_rooms: number
  occupied: number
  clean_available: number
  dirty_pending_cleaning: number
  in_progress: number
  out_of_service: number
  occupancy_rate_pct: number
  active_reservations: number
  daily_revenue_estimate: number
  avg_daily_rate: number
  yesterday_occupancy_pct: number
}

interface RunningRevenue {
  today: string
  week_start: string
  month: string
  daily:   { revenue: number; checkouts: number }
  weekly:  { revenue: number; checkouts: number }
  monthly: { revenue: number; checkouts: number }
}

interface DailyRevDay {
  date: string
  label: string
  revenue: number
  synthetic: boolean
}


function alertTargetPage(alert: OperationalAlert | string): string {
  const type = typeof alert === 'string' ? alert.toLowerCase() : alert.type
  if (type.includes('complaint') || type === 'complaints') return 'front-desk'
  if (type.includes('absent')   || type === 'staffing')   return 'staffing'
  if (type.includes('work order') || type === 'maintenance') return 'housekeeping'
  return ''
}

function alertClickLabel(alert: OperationalAlert | string): string {
  const target = alertTargetPage(alert)
  if (target === 'front-desk')  return 'Go to Front Desk'
  if (target === 'staffing')    return 'Go to Staffing'
  if (target === 'housekeeping') return 'Go to Housekeeping'
  return 'View'
}

function alertTitle(alert: OperationalAlert | string): string {
  return typeof alert === 'string' ? 'Operational Alert' : alert.title
}

function alertDetails(alert: OperationalAlert | string): string {
  return typeof alert === 'string' ? alert : alert.details
}

function alertVariant(alert: OperationalAlert | string): 'error' | 'warning' {
  if (typeof alert === 'string') return 'error'
  return alert.severity === 'warning' ? 'warning' : 'error'
}

interface OverviewPageProps { onNavigate?: (page: string) => void }

export function OverviewPage({ onNavigate }: OverviewPageProps) {
  const [summary, setSummary] = useState<SummaryData | null>(null)
  const [metrics, setMetrics] = useState<MetricsData | null>(null)
  const [running, setRunning] = useState<RunningRevenue | null>(null)
  const [hotelDate, setHotelDate] = useState<string>('')
  const [dailyHistory, setDailyHistory] = useState<DailyRevDay[]>([])
  const [dismissedAlerts, setDismissedAlerts] = useState<Set<number>>(new Set())
  const ct = useChartTheme()

  useEffect(() => {
    const load = () =>
      fetch('/api/overview')
        .then(r => r.json())
        .then(d => {
          setSummary(d.summary.summary)
          setMetrics(d.summary.metrics)
          setRunning(d.running)
          setHotelDate(d.world_time.hotel_month_year ?? '')
          setDailyHistory(d.daily_history.days ?? [])
        })
        .catch(console.error)
    load()
    const id = setInterval(load, 15_000)
    return () => clearInterval(id)
  }, [])

  const roomDistribution = metrics ? [
    { name: 'Occupied', value: metrics.occupied, color: '#2563eb' },
    { name: 'Clean', value: metrics.clean_available, color: '#10b981' },
    { name: 'Dirty', value: metrics.dirty_pending_cleaning, color: '#f59e0b' },
    { name: 'In Progress', value: metrics.in_progress, color: '#8b5cf6' },
    { name: 'Out of Service', value: metrics.out_of_service, color: '#ef4444' },
  ] : []

  const staffingData = summary ? [
    { shift: 'On Shift',  count: summary.staffing.active },
    { shift: 'Upcoming',  count: Math.max(0, summary.staffing.scheduled_today - summary.staffing.active - summary.staffing.absent - (summary.staffing.completed ?? 0)) },
    { shift: 'Completed', count: summary.staffing.completed ?? 0 },
    { shift: 'Absent',    count: summary.staffing.absent },
  ] : []

  return (
    <div className="flex-1 overflow-y-auto">
      <PageHeader
        title="Operations Overview"
        subtitle={`Today — ${hotelDate || '…'} · ${metrics?.occupancy_rate_pct ?? 0}% Occupied`}
      />

      <div className="px-6 pt-5 pb-6 space-y-6">
        {summary?.alerts && summary.alerts.filter((_, i) => !dismissedAlerts.has(i)).length > 0 && (
          <div className="space-y-2">
            {summary.alerts.map((alert, i) => {
              if (dismissedAlerts.has(i)) return null
              const target = alertTargetPage(alert)
              return (
                <Alert
                  key={i}
                  variant={alertVariant(alert)}
                  title={alertTitle(alert)}
                  message={alertDetails(alert)}
                  onClick={target && onNavigate ? () => onNavigate(target) : undefined}
                  clickLabel={alertClickLabel(alert)}
                  onDismiss={() => setDismissedAlerts(prev => new Set(prev).add(i))}
                />
              )
            })}
          </div>
        )}

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          <StatCard
            label="Occupancy"
            value={`${metrics?.occupancy_rate_pct ?? 0}%`}
            delta={metrics?.yesterday_occupancy_pct != null
              ? `vs ${metrics.yesterday_occupancy_pct}% yesterday`
              : undefined}
            deltaPositive={(metrics?.occupancy_rate_pct ?? 0) >= (metrics?.yesterday_occupancy_pct ?? 0)}
            icon={<Building2 className="w-5 h-5" />}
          />
          <StatCard
            label="Daily Revenue"
            value={`$${metrics?.daily_revenue_estimate?.toLocaleString() ?? 0}`}
            icon={<BedDouble className="w-5 h-5" />}
            color="emerald"
          />
          <StatCard
            label="Open Requests"
            value={summary?.service_requests.open ?? 0}
            delta={`${summary?.service_requests.high_priority ?? 0} high priority`}
            deltaPositive={false}
            icon={<ClipboardList className="w-5 h-5" />}
            color="amber"
          />
          <StatCard
            label="Open Complaints"
            value={summary?.complaints.open ?? 0}
            delta={`${summary?.complaints.critical ?? 0} critical`}
            deltaPositive={false}
            icon={<AlertTriangle className="w-5 h-5" />}
            color="red"
          />
          <StatCard
            label="Staff On Duty"
            value={summary?.staffing.active ?? 0}
            delta={summary?.staffing.absent
              ? `${summary.staffing.absent} absent`
              : summary?.staffing.scheduled_today
                ? `of ${summary.staffing.scheduled_today} scheduled`
                : undefined}
            deltaPositive={!summary?.staffing.absent}
            icon={<Users className="w-5 h-5" />}
          />
          <StatCard
            label="Work Orders"
            value={summary?.housekeeping.open_work_orders ?? 0}
            delta={`${summary?.housekeeping.critical_work_orders ?? 0} critical`}
            deltaPositive={false}
            icon={<Wrench className="w-5 h-5" />}
            color="orange"
          />
        </div>

        {/* Running Checkout Revenue */}
        {running && (
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-500" />
                Running Checkout Revenue
              </h2>
              <span className="text-xs text-ui-text-2">From completed checkouts · rate × nights</span>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/20 px-4 py-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-[11px] text-ui-text-2 uppercase tracking-wider font-medium">Today</span>
                </div>
                <p className="text-2xl font-bold text-emerald-400">${running.daily.revenue.toLocaleString()}</p>
                <p className="text-xs text-ui-text-2 mt-0.5">{running.daily.checkouts} checkout{running.daily.checkouts !== 1 ? 's' : ''} · {running.today}</p>
              </div>
              <div className="rounded-xl bg-blue-500/8 border border-blue-500/20 px-4 py-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <CalendarDays className="w-3.5 h-3.5 text-blue-400" />
                  <span className="text-[11px] text-ui-text-2 uppercase tracking-wider font-medium">This Week</span>
                </div>
                <p className="text-2xl font-bold text-blue-400">${running.weekly.revenue.toLocaleString()}</p>
                <p className="text-xs text-ui-text-2 mt-0.5">{running.weekly.checkouts} checkout{running.weekly.checkouts !== 1 ? 's' : ''} · from {running.week_start}</p>
              </div>
              <div className="rounded-xl bg-amber-500/8 border border-amber-500/20 px-4 py-3">
                <div className="flex items-center gap-1.5 mb-1">
                  <TrendingUp className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-[11px] text-ui-text-2 uppercase tracking-wider font-medium">This Month</span>
                </div>
                <p className="text-2xl font-bold text-amber-400">${running.monthly.revenue.toLocaleString()}</p>
                <p className="text-xs text-ui-text-2 mt-0.5">{running.monthly.checkouts} checkout{running.monthly.checkouts !== 1 ? 's' : ''} · {running.month}</p>
              </div>
            </div>
          </div>
        )}

        {/* Daily Revenue — Past 3 Weeks */}
        {dailyHistory.length > 0 && (
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-ui-text flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-blue-400" />
                Daily Revenue — Past 3 Weeks
              </h2>
              <span className="text-xs text-ui-text-2">Hotel world days · checkout revenue</span>
            </div>
            <div className="flex items-center gap-4 mb-4">
              <span className="flex items-center gap-1.5 text-xs text-ui-text-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Actual
              </span>
              <span className="flex items-center gap-1.5 text-xs text-ui-text-2">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500/50 inline-block" /> Estimated
              </span>
            </div>
            <div style={{ height: 200 }}>
              <ResponsiveContainer width="100%" height="100%">
                <RechartsBar data={dailyHistory}>
                  <CartesianGrid strokeDasharray="3 3" stroke={ct.gridColor} vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: ct.textColor, fontSize: 10 }}
                    axisLine={{ stroke: ct.gridColor }}
                    tickLine={false}
                    interval={2}
                  />
                  <YAxis
                    tick={{ fill: ct.textColor, fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                    width={38}
                  />
                  <Tooltip
                    contentStyle={{ background: ct.tooltipBg, border: `1px solid ${ct.tooltipBorder}`, borderRadius: 8, color: ct.tooltipText, fontSize: 12 }}
                    formatter={(value: number, _name: string, props: { payload?: DailyRevDay }) => [
                      `$${value.toLocaleString()}${props.payload?.synthetic ? ' (est.)' : ''}`,
                      'Revenue'
                    ]}
                    labelStyle={{ color: ct.tooltipText, fontWeight: 600, marginBottom: 2 }}
                  />
                  <Bar dataKey="revenue" radius={[3, 3, 0, 0]} maxBarSize={28}>
                    {dailyHistory.map((entry, i) => (
                      <Cell
                        key={i}
                        fill={entry.synthetic ? '#3b82f6' : '#10b981'}
                        fillOpacity={entry.synthetic ? 0.45 : 1}
                      />
                    ))}
                  </Bar>
                </RechartsBar>
              </ResponsiveContainer>
            </div>
          </div>
        )}


        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h2 className="text-sm font-semibold text-ui-text mb-1">Room Status Distribution</h2>
            <p className="text-xs text-ui-text-2 mb-4">{metrics?.total_rooms} total rooms</p>
            <DonutChart
              data={roomDistribution}
              centerValue={`${metrics?.occupancy_rate_pct ?? 0}%`}
              centerLabel="Occupied"
              height={220}
            />
          </div>

          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h2 className="text-sm font-semibold text-ui-text mb-1">Today's Staffing</h2>
            <p className="text-xs text-ui-text-2 mb-4">{summary?.staffing.scheduled_today} shifts scheduled</p>
            <BarChart
              data={staffingData}
              series={[{ key: 'count', label: 'Staff Count' }]}
              xKey="shift"
              height={220}
            />
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h3 className="text-sm font-semibold text-ui-text mb-3">Housekeeping</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Pending tasks</span>
                <span className="font-semibold text-ui-text">{summary?.housekeeping.pending_tasks}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Open work orders</span>
                <span className="font-semibold text-ui-text">{summary?.housekeeping.open_work_orders}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Rooms to clean</span>
                <span className="font-semibold text-amber-500">{metrics?.dirty_pending_cleaning}</span>
              </div>
            </div>
          </div>

          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h3 className="text-sm font-semibold text-ui-text mb-3">Front Desk</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Active reservations</span>
                <span className="font-semibold text-ui-text">{metrics?.active_reservations}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Available rooms</span>
                <span className="font-semibold text-emerald-500">{metrics?.clean_available}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Avg daily rate</span>
                <span className="font-semibold text-ui-text">${metrics?.avg_daily_rate?.toFixed(0)}</span>
              </div>
            </div>
          </div>

          <div className="bg-ui-surface rounded-xl border border-ui-border shadow-card p-5">
            <h3 className="text-sm font-semibold text-ui-text mb-3">Guest Experience</h3>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Open complaints</span>
                <span className={`font-semibold ${(summary?.complaints.open ?? 0) > 0 ? 'text-ui-error' : 'text-emerald-500'}`}>
                  {summary?.complaints.open}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">Escalated</span>
                <span className="font-semibold text-amber-500">{summary?.complaints.escalated}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ui-text-2">High priority requests</span>
                <span className="font-semibold text-ui-text">{summary?.service_requests.high_priority}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
