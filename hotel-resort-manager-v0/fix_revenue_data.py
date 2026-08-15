"""
Fix stale Revenue & Business data:
  1. Regenerate OccupancyForecast for 30 days from today
  2. Add RevenueHistory months Jul–Dec 2026
Run: python fix_revenue_data.py
"""
import json
from datetime import date, timedelta
import time_engine
from database import get_db, init_db
from models import OccupancyForecast, RevenueHistory

DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
TOTAL_ROOMS = 27


def _day(d: date) -> str:
    return DAYS[d.weekday()]


def _occ(d: date, base: float = 0.78) -> float:
    """Return a realistic occupancy pct for a date."""
    day_boost = {0: 0.00, 1: 0.00, 2: 0.02, 3: 0.03, 4: 0.08, 5: 0.12, 6: 0.06}
    # New Year's Eve / Day premium
    if (d.month == 12 and d.day in (30, 31)) or (d.month == 1 and d.day == 1):
        return min(1.00, base + 0.20 + day_boost.get(d.weekday(), 0))
    if d.month == 12 and d.day == 29:
        return min(0.99, base + 0.15)
    if d.month == 12 and 24 <= d.day <= 28:
        return min(0.98, base + 0.12)
    if d.month == 1 and 2 <= d.day <= 5:
        return min(0.95, base + 0.10)
    return min(0.98, max(0.55, base + day_boost.get(d.weekday(), 0)))


def _adr(d: date, base: float = 455.0) -> float:
    if d.month == 12 and d.day == 31:
        return base + 75
    if d.month == 12 and d.day in (30, 29):
        return base + 55
    if d.month == 12 and 24 <= d.day <= 28:
        return base + 40
    if d.month == 1 and d.day == 1:
        return base + 60
    if d.month == 1 and 2 <= d.day <= 5:
        return base + 20
    if d.weekday() in (4, 5):  # Fri, Sat
        return base + 25
    return base


def regen_forecast():
    today = date.fromisoformat(time_engine.now_iso()[:10])
    with get_db() as db:
        db.query(OccupancyForecast).delete()
        for offset in range(30):
            d      = today + timedelta(days=offset)
            occ    = round(_occ(d, 0.78), 4)
            adr    = round(_adr(d, 455.0), 0)
            revpar = round(occ * adr, 2)
            room_r = round(occ * TOTAL_ROOMS * adr, 2)
            act_r  = round(room_r * 0.22, 2)
            ups_r  = round(room_r * 0.07, 2)
            total  = round(room_r + act_r + ups_r, 2)
            occ_pct = round(occ * 100, 1)
            flag = None
            if occ_pct >= 90:
                flag = 'high_demand'
            elif occ_pct < 68:
                flag = 'low_demand'
            db.add(OccupancyForecast(
                date=d.isoformat(),
                day=_day(d),
                predicted_occupancy_pct=occ_pct,
                predicted_adr=adr,
                predicted_revpar=revpar,
                flag=flag,
                forecasted_room_revenue=room_r,
                forecasted_activity_revenue=act_r,
                forecasted_upsell_revenue=ups_r,
                forecasted_total_revenue=total,
            ))
        print(f"Inserted 30 OccupancyForecast rows ({today} → {today + timedelta(days=29)})")


def add_history_months():
    # Months missing after Jun 2026 up to Dec 2026
    months = [
        # (iso, month_name, short, total, room, upsell, fb, nights, occ, adr, revpar, bookings, channel_weights)
        ('2026-07', 'July 2026',      'Jul', 248_000, 213_300, 12_800, 14_200, 765, 92.0, 466, 429, 188),
        ('2026-08', 'August 2026',    'Aug', 241_500, 207_200, 12_200, 13_600, 742, 90.0, 460, 414, 184),
        ('2026-09', 'September 2026', 'Sep', 215_000, 184_500, 10_900, 12_100, 648, 82.0, 442, 362, 175),
        ('2026-10', 'October 2026',   'Oct', 196_000, 168_200,  9_800, 11_000, 585, 77.0, 430, 331, 167),
        ('2026-11', 'November 2026',  'Nov', 174_500, 149_800,  8_700,  9_800, 522, 70.0, 415, 290, 155),
        ('2026-12', 'December 2026',  'Dec', 218_000, 187_400, 10_900, 12_300, 638, 84.0, 448, 376, 170),
    ]

    # Channel split ratios (matching the live channel proportions)
    _CH = {'direct': 0.26, 'booking_com': 0.29, 'expedia': 0.20, 'airbnb': 0.14, 'gds': 0.11}

    with get_db() as db:
        existing = {r.month_iso for r in db.query(RevenueHistory).all()}
        added = 0
        for row in months:
            iso, month, short, total, room, upsell, fb, nights, occ, adr, revpar, bookings = row
            if iso in existing:
                print(f"  [skip] {iso} already exists")
                continue
            ch_rev = json.dumps({k: round(room * v) for k, v in _CH.items()})
            db.add(RevenueHistory(
                month_iso=iso,
                month=month,
                month_short=short,
                total_revenue=float(total),
                room_revenue=float(room),
                upsell_revenue=float(upsell),
                fb_revenue=float(fb),
                occupied_room_nights=nights,
                occupancy_pct=float(occ),
                adr=float(adr),
                revpar=float(revpar),
                total_bookings=bookings,
                channel_revenue=ch_rev,
            ))
            added += 1
        print(f"Added {added} RevenueHistory months")


if __name__ == '__main__':
    init_db()
    regen_forecast()
    add_history_months()
    print("Done.")
