"""
Seed the SQLite database from hotel-ops-assistant-v2 JSON data.
Idempotent -- clears all tables before inserting.
Run: python seed.py
"""
import json, os
from database import init_db, get_db
from models import (
    Room, Guest, Reservation, ServiceRequest, Complaint, Employee,
    Shift, HousekeepingTask, WorkOrder, Inventory, ConciergeActivity,
    Excursion, RatePlan, Channel, ParityAlert, OccupancyForecast,
    Cancellation, Folio, Sale, RevenueHistory, UpsellOffer, AppUser, AppSetting,
)

try:
    from config import V2_DATA_DIR
except ImportError:
    V2_DATA_DIR = input("Path to hotel-ops-assistant-v2/data: ").strip()


def _load(name):
    path = os.path.join(V2_DATA_DIR, name)
    if not os.path.exists(path):
        print(f"  [skip] {name} not found")
        return []
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _j(val):
    return json.dumps(val) if val is not None else None


def _clean(model, record):
    """Strip keys not in the model's column set so extra v2 fields don't cause TypeError."""
    cols = {c.name for c in model.__table__.columns}
    return {k: v for k, v in record.items() if k in cols}


def seed():
    init_db()
    with get_db() as db:
        for model in [
            Sale, Folio, Cancellation, OccupancyForecast, ParityAlert,
            Channel, RatePlan, Excursion, ConciergeActivity, Inventory,
            WorkOrder, HousekeepingTask, Shift, Employee, Complaint,
            ServiceRequest, Reservation, Guest, Room, RevenueHistory, UpsellOffer,
        ]:
            db.query(model).delete()
        db.commit()

        for r in _load("rooms.json"):
            db.add(Room(**_clean(Room, r)))
        for g in _load("guests.json"):
            db.add(Guest(**_clean(Guest, g)))
        for r in _load("reservations.json"):
            db.add(Reservation(**_clean(Reservation, r)))
        for r in _load("service_requests.json"):
            db.add(ServiceRequest(**_clean(ServiceRequest, r)))
        for r in _load("complaints.json"):
            db.add(Complaint(**_clean(Complaint, r)))
        for r in _load("employees.json"):
            db.add(Employee(**_clean(Employee, r)))
        for r in _load("shifts.json"):
            db.add(Shift(**_clean(Shift, r)))

        for r in _load("housekeeping_tasks.json"):
            r2 = _clean(HousekeepingTask, r)
            r2["checklist"] = _j(r2.get("checklist"))
            db.add(HousekeepingTask(**r2))

        for r in _load("work_orders.json"):
            r2 = _clean(WorkOrder, r)
            r2["photos"]     = _j(r2.get("photos", []))
            r2["parts_used"] = _j(r2.get("parts_used", []))
            db.add(WorkOrder(**r2))

        for r in _load("inventory.json"):
            db.add(Inventory(**_clean(Inventory, r)))
        for r in _load("concierge_activities.json"):
            db.add(ConciergeActivity(**_clean(ConciergeActivity, r)))
        for r in _load("excursions.json"):
            db.add(Excursion(**_clean(Excursion, r)))

        for r in _load("rate_plans.json"):
            r2 = _clean(RatePlan, r)
            r2["channel_rates"] = _j(r2.get("channel_rates"))
            db.add(RatePlan(**r2))

        for r in _load("channels.json"):
            db.add(Channel(**_clean(Channel, r)))
        for r in _load("parity_alerts.json"):
            db.add(ParityAlert(**_clean(ParityAlert, r)))
        for r in _load("occupancy_forecast.json"):
            db.add(OccupancyForecast(**_clean(OccupancyForecast, r)))
        for r in _load("cancellations.json"):
            db.add(Cancellation(**_clean(Cancellation, r)))

        for r in _load("folios.json"):
            r2 = _clean(Folio, r)
            r2["line_items"] = _j(r2.get("line_items", []))
            r2["disputes"]   = _j(r2.get("disputes", []))
            db.add(Folio(**r2))

        for r in _load("sales.json"):
            r2 = _clean(Sale, r)
            r2["line_items"]       = _j(r2.get("line_items", []))
            r2["activity_charges"] = _j(r2.get("activity_charges", []))
            r2["subtotals"]        = _j(r2.get("subtotals", {}))
            db.add(Sale(**r2))

        for r in _load("revenue_history.json"):
            r2 = _clean(RevenueHistory, r)
            r2["channel_revenue"] = _j(r2.get("channel_revenue", {}))
            db.add(RevenueHistory(**r2))

        for r in _load("upsell_offers.json"):
            r2 = _clean(UpsellOffer, r)
            r2["target_segment"] = _j(r2.get("target_segment", []))
            db.add(UpsellOffer(**r2))

        # Create default admin user if none exist
        if db.query(AppUser).count() == 0:
            import hashlib, uuid as _u
            salt = _u.uuid4().hex
            h = hashlib.sha256(f"{salt}admin123".encode()).hexdigest()
            db.add(AppUser(
                id=_u.uuid4().hex[:12],
                username="admin",
                email="admin@hotel.local",
                password_hash=f"{salt}:{h}",
                role="admin",
                entitlements=None,
                is_active=True,
                created_at="2026-07-21T00:00:00+00:00",
            ))

        # Initialize default Claude settings if not present
        if db.query(AppSetting).count() == 0:
            db.add(AppSetting(key="claude_model", value="claude-sonnet-5", updated_at="2026-07-21T00:00:00+00:00"))
            db.add(AppSetting(key="claude_max_tokens", value="1024", updated_at="2026-07-21T00:00:00+00:00"))
            db.add(AppSetting(key="claude_system_prompt", value="", updated_at="2026-07-21T00:00:00+00:00"))

        # Initialize email agent settings if not present
        now_iso = "2026-07-21T00:00:00+00:00"
        email_settings = [
            ("mailtrap_api_token", ""),
            ("mailtrap_inbox_id", ""),
            ("mailtrap_smtp_user", ""),
            ("mailtrap_smtp_pass", ""),
            ("email_agent_enabled", "false"),
            ("email_auto_approve_limit", "5000"),
            ("sim_auto_interval_seconds", "120"),
        ]
        for key, default_val in email_settings:
            if not db.query(AppSetting).filter(AppSetting.key == key).first():
                db.add(AppSetting(key=key, value=default_val, updated_at=now_iso))

        db.commit()
        print("Database seeded successfully.")


if __name__ == "__main__":
    seed()
