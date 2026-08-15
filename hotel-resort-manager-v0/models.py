import json
from sqlalchemy import Column, String, Integer, Float, Boolean, Text
from database import Base

_JSON_COLS: dict[str, set] = {}


def _j(val):
    if val is None:
        return []
    try:
        return json.loads(val)
    except Exception:
        return val


def row_to_dict(row) -> dict:
    d = {c.name: getattr(row, c.name) for c in row.__table__.columns}
    for col_name in _JSON_COLS.get(row.__tablename__, set()):
        if col_name in d:
            d[col_name] = _j(d[col_name])
    return d


class Room(Base):
    __tablename__ = "rooms"
    id             = Column(String, primary_key=True)
    number         = Column(String)
    floor          = Column(Integer)
    type           = Column(String)
    beds           = Column(String)
    view           = Column(String)
    status         = Column(String, default="Available")
    current_guest  = Column(String, nullable=True)
    last_cleaned   = Column(String, nullable=True)
    last_inspected = Column(String, nullable=True)


class Guest(Base):
    __tablename__ = "guests"
    guest_id    = Column(String, primary_key=True)
    guest_name  = Column(String)
    guest_email = Column(String, nullable=True)
    check_in    = Column(String, nullable=True)
    guest_type  = Column(String, nullable=True)
    party_size  = Column(Integer, default=1)


class Reservation(Base):
    __tablename__ = "reservations"
    id                  = Column(String, primary_key=True)
    guest_id            = Column(String)
    room_id             = Column(String, nullable=True)
    room_number         = Column(String)
    check_in            = Column(String)
    check_out           = Column(String)
    status              = Column(String, default="Confirmed")
    source              = Column(String, nullable=True)
    rate                = Column(Float, default=0)
    adults              = Column(Integer, default=1)
    loyalty_tier        = Column(String, nullable=True)
    advance_booking     = Column(Boolean, default=False)
    down_payment_pct    = Column(Float, default=0)
    down_payment_amount = Column(Float, default=0)
    nights              = Column(Integer, default=1)
    booking_type        = Column(String, default="booked")
    rate_plan           = Column(String, nullable=True, default="Flexible")


class ServiceRequest(Base):
    __tablename__ = "service_requests"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=True)
    guest_name     = Column(String)
    room_number    = Column(String)
    type           = Column(String)
    description    = Column(String)
    priority       = Column(String, default="Medium")
    status         = Column(String, default="Open")
    assigned_to    = Column(String, nullable=True)
    created_at     = Column(String)
    resolved_at    = Column(String, nullable=True)
    sla_minutes    = Column(Integer, default=30)


class Complaint(Base):
    __tablename__ = "complaints"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=True)
    guest_name     = Column(String)
    room_number    = Column(String)
    category       = Column(String)
    description    = Column(String)
    priority       = Column(String, default="Medium")
    status         = Column(String, default="Open")
    escalated_to   = Column(String, nullable=True)
    created_at     = Column(String)
    resolved_at    = Column(String, nullable=True)


class Employee(Base):
    __tablename__ = "employees"
    id             = Column(String, primary_key=True)
    name           = Column(String)
    role           = Column(String)
    department     = Column(String)
    email          = Column(String, nullable=True)
    status         = Column(String, default="Active")
    hire_date      = Column(String, nullable=True)
    assigned_floor = Column(Integer, nullable=True)
    specialization = Column(String, nullable=True)


class Shift(Base):
    __tablename__ = "shifts"
    id            = Column(String, primary_key=True)
    employee_id   = Column(String)
    employee_name = Column(String)
    department    = Column(String)
    date          = Column(String)
    start_time    = Column(String)
    end_time      = Column(String)
    status        = Column(String, default="Scheduled")
    clock_in      = Column(String, nullable=True)
    clock_out     = Column(String, nullable=True)


class HousekeepingTask(Base):
    __tablename__ = "housekeeping_tasks"
    id               = Column(String, primary_key=True)
    room_id          = Column(String)
    room_number      = Column(String)
    assigned_to      = Column(String, nullable=True)
    housekeeper_name = Column(String, nullable=True)
    shift_date       = Column(String)
    priority         = Column(String, default="Medium")
    type             = Column(String)
    status           = Column(String, default="Pending")
    checklist        = Column(Text, nullable=True)
    started_at       = Column(String, nullable=True)
    completed_at     = Column(String, nullable=True)
    notes            = Column(String, nullable=True)


class WorkOrder(Base):
    __tablename__ = "work_orders"
    id                  = Column(String, primary_key=True)
    room_id             = Column(String)
    room_number         = Column(String)
    reported_by         = Column(String, nullable=True)
    category            = Column(String)
    description         = Column(String)
    priority            = Column(String, default="Medium")
    status              = Column(String, default="Open")   # Open | In Progress | Resolved | Cancelled | Scheduled
    photos              = Column(Text, nullable=True)
    assigned_to         = Column(String, nullable=True)
    technician_name     = Column(String, nullable=True)
    created_at          = Column(String)
    started_at          = Column(String, nullable=True)
    resolved_at         = Column(String, nullable=True)
    work_done           = Column(String, nullable=True)
    parts_used          = Column(Text, nullable=True)
    # Approval / scheduling fields (added for Facilities Manager workflow)
    approval_status         = Column(String, nullable=True)    # Pending | Approved | Rejected
    approved_by             = Column(String, nullable=True)    # employee ID of approver
    approved_at             = Column(String, nullable=True)
    scheduled_for           = Column(String, nullable=True)    # ISO date when maintenance starts
    estimated_duration_days = Column(Integer, nullable=True, default=2)  # used for calendar block length
    estimated_end_date      = Column(String, nullable=True)    # scheduled_for + duration
    rescheduled_from        = Column(String, nullable=True)    # original WO id
    cancellation_reason     = Column(String, nullable=True)
    cancelled_at            = Column(String, nullable=True)


class Inventory(Base):
    __tablename__ = "inventory"
    id                = Column(String, primary_key=True)
    name              = Column(String)
    category          = Column(String)
    current_stock     = Column(Integer, default=0)
    reorder_threshold = Column(Integer, default=0)
    unit              = Column(String)
    status            = Column(String, default="OK")


class ConciergeActivity(Base):
    __tablename__ = "concierge_activities"
    id                  = Column(String, primary_key=True)
    room_number         = Column(String)
    guest_name          = Column(String)
    concierge_id        = Column(String, nullable=True)
    concierge_name      = Column(String, nullable=True)
    activity_type       = Column(String)
    date                = Column(String)
    time                = Column(String, nullable=True)
    details             = Column(String, nullable=True)
    status              = Column(String, default="Requested")
    notes               = Column(String, nullable=True)
    activity_price      = Column(Float, default=0)
    payment_method      = Column(String, nullable=True)
    downpayment_paid    = Column(Boolean, default=False)
    cancellation_reason = Column(String, nullable=True)
    cancelled_by        = Column(String, nullable=True)
    refund_amount       = Column(Float, nullable=True)
    completed_by        = Column(String, nullable=True)


class Excursion(Base):
    __tablename__ = "excursions"
    id                   = Column(String, primary_key=True)
    reservation_id       = Column(String, nullable=True)
    guest_name           = Column(String)
    room_number          = Column(String)
    excursion_type       = Column(String)
    description          = Column(String, nullable=True)
    requested_date       = Column(String)
    requested_time       = Column(String, nullable=True)
    status               = Column(String, default="Requested")
    assigned_coordinator = Column(String, nullable=True)
    participants         = Column(Integer, default=1)
    cost                 = Column(Float, default=0)
    notes                = Column(String, nullable=True)


class RatePlan(Base):
    __tablename__ = "rate_plans"
    id            = Column(String, primary_key=True)
    name          = Column(String)
    room_type     = Column(String)
    base_rate     = Column(Float)
    currency      = Column(String, default="USD")
    channel_rates = Column(Text, nullable=True)
    valid_from    = Column(String, nullable=True)
    valid_to      = Column(String, nullable=True)


class Channel(Base):
    __tablename__ = "channels"
    id                     = Column(String, primary_key=True)
    name                   = Column(String)
    type                   = Column(String)
    is_active              = Column(Boolean, default=True)
    monthly_bookings       = Column(Integer, default=0)
    monthly_revenue        = Column(Float, default=0)
    commission_rate_pct    = Column(Float, default=0)
    commission_cost        = Column(Float, default=0)
    revenue_share_pct      = Column(Float, default=0)
    avg_lead_time_days     = Column(Integer, default=0)
    cancellation_rate_pct  = Column(Float, default=0)
    performance_trend      = Column(String, nullable=True)
    last_month_revenue     = Column(Float, default=0)
    monthly_revenue_target = Column(Float, default=0)
    ytd_revenue            = Column(Float, default=0)
    avg_booking_value      = Column(Float, default=0)
    conversion_rate_pct    = Column(Float, default=0)
    top_room_type          = Column(String, nullable=True)


class ParityAlert(Base):
    __tablename__ = "parity_alerts"
    id            = Column(String, primary_key=True)
    room_type     = Column(String)
    channel       = Column(String)
    channel_name  = Column(String)
    expected_rate = Column(Float)
    actual_rate   = Column(Float)
    variance_pct  = Column(Float, default=0)
    type          = Column(String)
    severity      = Column(String, default="medium")
    detected_at   = Column(String)
    resolved_at   = Column(String, nullable=True)
    status        = Column(String, default="open")


class OccupancyForecast(Base):
    __tablename__ = "occupancy_forecast"
    date                        = Column(String, primary_key=True)
    day                         = Column(String)
    predicted_occupancy_pct     = Column(Float, default=0)
    predicted_adr               = Column(Float, default=0)
    predicted_revpar            = Column(Float, default=0)
    flag                        = Column(String, nullable=True)
    forecasted_room_revenue     = Column(Float, default=0)
    forecasted_activity_revenue = Column(Float, default=0)
    forecasted_upsell_revenue   = Column(Float, default=0)
    forecasted_total_revenue    = Column(Float, default=0)


class Cancellation(Base):
    __tablename__ = "cancellations"
    id                = Column(String, primary_key=True)
    reservation_id    = Column(String, nullable=True)
    guest_name        = Column(String)
    room_type         = Column(String, nullable=True)
    channel           = Column(String, nullable=True)
    channel_name      = Column(String, nullable=True)
    check_in_date     = Column(String, nullable=True)
    nights            = Column(Integer, default=0)
    revenue_lost      = Column(Float, default=0)
    cancellation_date = Column(String, nullable=True)
    lead_time_days    = Column(Integer, default=0)
    reason            = Column(String, nullable=True)
    policy_applied    = Column(String, nullable=True)
    penalty_charged   = Column(Float, default=0)
    refund_amount     = Column(Float, default=0)


class AddOn(Base):
    __tablename__ = "addons"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=False)
    type           = Column(String)           # crib | airport_pickup | late_checkout | early_checkin | spa | other
    description    = Column(String, nullable=True)
    price          = Column(Float, default=0)
    status         = Column(String, default="requested")  # requested | confirmed | delivered | cancelled
    requested_at   = Column(String)
    fulfilled_at   = Column(String, nullable=True)
    notes          = Column(String, nullable=True)


class OpsNotification(Base):
    __tablename__ = "ops_notifications"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=True)
    type           = Column(String)           # room_change | date_change | addon_request | no_show | upgrade
    target_team    = Column(String)           # housekeeping | front_desk | concierge | all
    message        = Column(String)
    status         = Column(String, default="unread")  # unread | read | actioned
    created_at     = Column(String)
    resolved_at    = Column(String, nullable=True)


class NoShow(Base):
    __tablename__ = "no_shows"
    id              = Column(String, primary_key=True)
    reservation_id  = Column(String, nullable=True)
    guest_name      = Column(String)
    room_number     = Column(String, nullable=True)
    room_type       = Column(String, nullable=True)
    check_in_date   = Column(String)
    nights          = Column(Integer, default=1)
    revenue_lost    = Column(Float, default=0)
    penalty_charged = Column(Float, default=0)
    no_show_date    = Column(String)
    notes           = Column(String, nullable=True)


class RoomBlock(Base):
    __tablename__ = "room_blocks"
    id              = Column(String, primary_key=True)
    block_name      = Column(String)
    group_name      = Column(String, nullable=True)
    room_type       = Column(String, nullable=True)
    total_rooms     = Column(Integer, default=1)
    allocated_rooms = Column(Integer, default=0)
    check_in        = Column(String)
    check_out       = Column(String)
    contracted_rate = Column(Float, default=0)
    source          = Column(String, default="Direct")
    status          = Column(String, default="active")  # active | closed | cancelled
    contact_name    = Column(String, nullable=True)
    contact_email   = Column(String, nullable=True)
    notes           = Column(String, nullable=True)
    created_at      = Column(String)


class BlockAllocation(Base):
    __tablename__ = "block_allocations"
    id             = Column(String, primary_key=True)
    block_id       = Column(String, nullable=False)
    reservation_id = Column(String, nullable=True)
    room_number    = Column(String, nullable=True)
    guest_name     = Column(String, nullable=True)
    status         = Column(String, default="held")   # held | confirmed | cancelled
    allocated_at   = Column(String)


class Folio(Base):
    __tablename__ = "folios"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=True)
    guest_name     = Column(String)
    room_number    = Column(String)
    room_type      = Column(String, nullable=True)
    check_in       = Column(String, nullable=True)
    check_out      = Column(String, nullable=True)
    status         = Column(String, default="open")
    currency       = Column(String, default="USD")
    line_items     = Column(Text, nullable=True)
    total_charges  = Column(Float, default=0)
    total_paid     = Column(Float, default=0)
    balance_due    = Column(Float, default=0)
    disputes       = Column(Text, nullable=True)


class Sale(Base):
    __tablename__ = "sales"
    id                = Column(String, primary_key=True)
    sale_date         = Column(String)
    reservation_id    = Column(String, nullable=True)
    room_number       = Column(String)
    room_type         = Column(String, nullable=True)
    guest_name        = Column(String)
    check_in          = Column(String, nullable=True)
    check_out         = Column(String, nullable=True)
    nights            = Column(Integer, default=0)
    line_items        = Column(Text, nullable=True)
    activity_charges  = Column(Text, nullable=True)
    subtotals         = Column(Text, nullable=True)
    total_charges     = Column(Float, default=0)
    total_paid        = Column(Float, default=0)
    balance_collected = Column(Float, default=0)
    currency          = Column(String, default="USD")
    recorded_at       = Column(String, nullable=True)


class RevenueHistory(Base):
    __tablename__ = "revenue_history"
    month_iso            = Column(String, primary_key=True)
    month                = Column(String)
    month_short          = Column(String)
    total_revenue        = Column(Float, default=0)
    room_revenue         = Column(Float, default=0)
    upsell_revenue       = Column(Float, default=0)
    fb_revenue           = Column(Float, default=0)
    occupied_room_nights = Column(Integer, default=0)
    occupancy_pct        = Column(Float, default=0)
    adr                  = Column(Float, default=0)
    revpar               = Column(Float, default=0)
    total_bookings       = Column(Integer, default=0)
    channel_revenue      = Column(Text, nullable=True)


class UpsellOffer(Base):
    __tablename__ = "upsell_offers"
    id                        = Column(String, primary_key=True)
    name                      = Column(String)
    category                  = Column(String)
    description               = Column(String, nullable=True)
    price                     = Column(Float, default=0)
    currency                  = Column(String, default="USD")
    is_active                 = Column(Boolean, default=True)
    target_segment            = Column(Text, nullable=True)
    acceptance_rate_pct       = Column(Float, default=0)
    monthly_revenue           = Column(Float, default=0)
    total_sent_this_month     = Column(Integer, default=0)
    total_accepted_this_month = Column(Integer, default=0)


class AppUser(Base):
    __tablename__ = "app_users"
    id            = Column(String, primary_key=True)
    username      = Column(String, unique=True)
    email         = Column(String, nullable=True)
    password_hash = Column(String)
    role          = Column(String, default="viewer")   # admin | manager | viewer
    entitlements  = Column(Text, nullable=True)        # JSON array of page IDs, null = all pages
    is_active     = Column(Boolean, default=True)
    created_at    = Column(String)
    last_login    = Column(String, nullable=True)


class AppSetting(Base):
    __tablename__ = "app_settings"
    key        = Column(String, primary_key=True)
    value      = Column(Text, nullable=True)
    updated_at = Column(String, nullable=True)


class EmailThread(Base):
    __tablename__ = "email_threads"
    thread_id       = Column(String, primary_key=True)
    reservation_id  = Column(String, nullable=True)
    guest_email     = Column(String, nullable=False)
    guest_name      = Column(String, nullable=True)
    subject         = Column(String, nullable=True)
    status          = Column(String, default="open")   # open | confirmed | pending_review | escalated | closed
    created_at      = Column(String)
    updated_at      = Column(String)
    message_count   = Column(Integer, default=0)
    last_message_at = Column(String, nullable=True)
    staff_owned     = Column(Boolean, default=False, nullable=True)


class EmailMessage(Base):
    __tablename__ = "email_messages"
    message_id      = Column(String, primary_key=True)
    thread_id       = Column(String)
    mailtrap_id     = Column(String, nullable=True, unique=True)  # prevent duplicate processing
    direction       = Column(String)   # inbound | outbound
    from_address    = Column(String)
    to_address      = Column(String)
    subject         = Column(String, nullable=True)
    body_text       = Column(Text, nullable=True)
    body_text_en    = Column(Text, nullable=True)   # English translation; null if already English or unknown
    lang            = Column(String, nullable=True)  # detected language name, e.g. "Japanese"
    sent_at         = Column(String)
    is_read         = Column(Boolean, default=False)


class ActivityLog(Base):
    __tablename__ = "activity_log"
    id             = Column(String, primary_key=True)
    reservation_id = Column(String, nullable=True)
    thread_id      = Column(String, nullable=True)
    timestamp      = Column(String)
    event_type     = Column(String)   # reservation_created | reservation_modified | email_received | email_sent | checked_in | checked_out | cancelled | agent_action | staff_note | escalated | upsell_offered
    actor          = Column(String)   # "AI Agent", "Staff", guest name, "System"
    actor_type     = Column(String)   # agent | staff | guest | system
    channel        = Column(String)   # email | walk_in | phone | online | internal
    summary        = Column(String)
    details        = Column(Text, nullable=True)   # JSON


class SimulationRun(Base):
    __tablename__ = "simulation_runs"
    id            = Column(String, primary_key=True)
    persona_name  = Column(String)
    persona_email = Column(String)
    persona_type  = Column(String)   # archetype label
    language      = Column(String, default="English")
    thread_id     = Column(String, nullable=True)
    status        = Column(String, default="running")   # running | completed | failed
    turn_count    = Column(Integer, default=0)
    started_at    = Column(String)
    completed_at  = Column(String, nullable=True)
    outcome       = Column(String, nullable=True)   # confirmed | escalated | abandoned | error
    notes         = Column(Text, nullable=True)


_JSON_COLS.update({
    "housekeeping_tasks": {"checklist"},
    "work_orders":        {"photos", "parts_used"},  # approval/scheduling cols are plain strings
    "rate_plans":         {"channel_rates"},
    "folios":             {"line_items", "disputes"},
    "sales":              {"line_items", "activity_charges", "subtotals"},
    "revenue_history":    {"channel_revenue"},
    "upsell_offers":      {"target_segment"},
    "app_users":          {"entitlements"},
    "app_settings":       set(),
    "activity_log":       {"details"},
})
