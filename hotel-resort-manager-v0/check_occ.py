"""Show current hotel occupancy and simulation state."""
import time_engine
from database import get_db
from models import Reservation, Room, AppSetting, SimulationRun
from datetime import date, timedelta
from collections import defaultdict

today_str = time_engine.now_iso()[:10]
today = date.fromisoformat(today_str)

with get_db() as db:
    cfg = {r.key: r.value for r in db.query(AppSetting).all()}

    # Counts by status
    from sqlalchemy import func
    counts = {}
    for status in ["Confirmed", "Checked In", "Checked Out", "Cancelled"]:
        counts[status] = db.query(Reservation).filter(Reservation.status == status).count()
    print("Reservations:", dict(counts))

    # Active reservations
    active = db.query(Reservation).filter(
        Reservation.status.in_(["Confirmed", "Checked In"]),
        Reservation.check_out > today_str,
    ).all()
    active_data = [(r.check_in, r.check_out, r.room_number, r.id) for r in active]
    print(f"\nActive (current/future): {len(active_data)}")
    for ci, co, rnum, rid in sorted(active_data):
        flag = " <<< TODAY" if ci <= today_str < co else ""
        print(f"  {rid}  room={rnum}  {ci} → {co}{flag}")

    rooms = {r.number: r.floor for r in db.query(Room).all()}

print(f"\nHotel world today: {today_str}")
print("\nDay-by-day occupancy (next 30 days):")
for offset in range(0, 31, 5):
    d = (today + timedelta(days=offset)).isoformat()
    occ = sum(1 for ci, co, _, _ in active_data if ci <= d < co)
    pct = round(occ / 27 * 100)
    bar = "#" * (pct // 5)
    print(f"  +{offset:2d}d {d}: {occ:2d}/27 = {pct:3d}%  {bar}")

# Floor occupancy today
floor_total = defaultdict(int)
floor_booked = defaultdict(int)
for num, floor in rooms.items():
    floor_total[floor] += 1
for ci, co, rnum, _ in active_data:
    if ci <= today_str < co:
        floor = rooms.get(rnum)
        if floor:
            floor_booked[floor] += 1

print(f"\nFloor occupancy (today {today_str}):")
for floor in sorted(floor_total):
    total = floor_total[floor]
    b = floor_booked.get(floor, 0)
    pct = round(b / total * 100)
    bar = "#" * (pct // 5)
    print(f"  Floor {floor}: {b}/{total} = {pct}%  {bar}")

with get_db() as db:
    print(f"\nSim: model={cfg.get('groq_model')}  interval={cfg.get('sim_auto_interval_seconds')}s  enabled={cfg.get('sim_auto_enabled')}")
    last = db.query(SimulationRun).filter(SimulationRun.status == "completed").order_by(SimulationRun.completed_at.desc()).first()
    if last:
        print(f"Last successful sim: {last.completed_at[:19]}  {last.persona_email}  outcome={last.outcome}")
