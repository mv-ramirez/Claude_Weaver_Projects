"""
Run sequential simulations with rate-limit-safe pacing.
12k TPM budget: 70B model uses ~3-4k tokens/sim → 1 sim per 20s is safe.
Usage: python run_batch_sim.py [count] [delay_seconds]
"""
import sys, time
from collections import defaultdict
from datetime import date, timedelta

import time_engine
import guest_simulator
from database import get_db
from models import Reservation, Room

def show_occupancy():
    today_str = time_engine.now_iso()[:10]
    today = date.fromisoformat(today_str)
    with get_db() as db:
        rooms = {r.number: r.floor for r in db.query(Room).all()}
        active = db.query(Reservation).filter(
            Reservation.status.in_(["Confirmed", "Checked In"]),
            Reservation.check_out > today_str,
        ).all()
        active_data = [(r.check_in, r.check_out, r.room_number) for r in active]

    print(f"\nDay-by-day ({today_str} → +14d):")
    for offset in range(0, 15, 2):
        d = (today + timedelta(days=offset)).isoformat()
        occ = sum(1 for ci, co, _ in active_data if ci <= d < co)
        pct = round(occ / 27 * 100)
        bar = "#" * (pct // 5)
        print(f"  +{offset:2d}d {d}: {occ:2d}/27 = {pct:3d}%  {bar}")

    # Floor occupancy today
    floor_total = defaultdict(int)
    floor_booked = defaultdict(int)
    for num, floor in rooms.items():
        floor_total[floor] += 1
    for ci, co, rnum in active_data:
        if ci <= today_str < co:
            floor = rooms.get(rnum)
            if floor:
                floor_booked[floor] += 1

    print(f"\nFloor occupancy (today):")
    all_ok = True
    for floor in sorted(floor_total):
        total = floor_total[floor]
        b = floor_booked.get(floor, 0)
        pct = round(b / total * 100)
        bar = "#" * (pct // 5)
        ok = "OK" if pct >= 30 else f"need {max(0, round(total * 0.30 - b + 0.49))} more"
        print(f"  Floor {floor}: {b}/{total} = {pct}%  {bar}  {ok}")
        if pct < 30:
            all_ok = False
    return all_ok

count = int(sys.argv[1]) if len(sys.argv) > 1 else 20
delay = float(sys.argv[2]) if len(sys.argv) > 2 else 25  # seconds between sims

print(f"Hotel today: {time_engine.now_iso()[:10]}")
print(f"Running {count} simulations — {delay}s apart (70B model, 12k TPM budget)\n")

confirmed = 0
for i in range(count):
    t0 = time.time()
    try:
        result = guest_simulator.run_simulation()
        outcome = result.get("outcome", "?")
        email = (result.get("persona_email") or "?")[:35]
        elapsed = round(time.time() - t0, 1)
        tag = "✓" if outcome == "confirmed" else " "
        print(f"[{i+1:02d}] {tag} {email:35s}  {outcome}  ({elapsed}s)")
        if outcome == "confirmed":
            confirmed += 1
    except Exception as e:
        print(f"[{i+1:02d}] EXCEPTION: {str(e)[:80]}")

    if i < count - 1:
        remaining = delay - (time.time() - t0)
        if remaining > 0:
            time.sleep(remaining)

print(f"\n{'='*60}")
print(f"Confirmed: {confirmed}/{count}")
show_occupancy()
