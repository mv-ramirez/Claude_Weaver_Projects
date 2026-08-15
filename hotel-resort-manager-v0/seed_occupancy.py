"""
Fill hotel occupancy to ~70% for the next 90 hotel-world days.
Majority of bookings are sourced as 'Email', rest spread across other channels.
Run once: python seed_occupancy.py
"""
import random, uuid
from datetime import date, timedelta

import time_engine
from database import get_db, init_db
from models import Room, Reservation, Guest

TARGET_PCT   = 0.70
TOTAL_DAYS   = 90
ROOMS_TOTAL  = 27
TARGET_ROOMS = round(ROOMS_TOTAL * TARGET_PCT)  # 19

SOURCES = ['Email'] * 60 + ['Direct'] * 15 + ['OTA'] * 10 + ['Phone'] * 10 + ['Walk-In'] * 5

RATE_MAP = {
    'Standard':        169,
    'Deluxe':          219,
    'Suite':           499,
    'Penthouse':       749,
    'Honeymoon Suite': 589,
    'Seaside Suite':   619,
    'Moonlight Suite': 569,
    'Nature View Suite': 489,
}

FIRST = ['James','Emma','Liam','Olivia','Noah','Ava','William','Sophia','Benjamin','Isabella',
         'Lucas','Mia','Henry','Charlotte','Alexander','Amelia','Mason','Harper','Ethan','Evelyn',
         'Daniel','Abigail','Matthew','Emily','Joseph','Elizabeth','Samuel','Camille','David','Luna',
         'Carter','Chloe','Owen','Penelope','Wyatt','Layla','John','Riley','Jack','Zoey',
         'Hiroshi','Yuki','Marco','Sofia','Lars','Ingrid','Pierre','Marie','Carlos','Ana']

LAST  = ['Smith','Johnson','Williams','Brown','Jones','Garcia','Miller','Davis','Wilson','Moore',
         'Taylor','Anderson','Thomas','Jackson','White','Harris','Martin','Thompson','Young','Lee',
         'Walker','Hall','Allen','King','Wright','Scott','Green','Baker','Adams','Nelson',
         'Lopez','Hill','Campbell','Mitchell','Roberts','Carter','Phillips','Evans','Turner','Torres']

DOMAINS = ['gmail.com','yahoo.com','outlook.com','hotmail.com','icloud.com']


def _make_guest_name():
    return f"{random.choice(FIRST)} {random.choice(LAST)}"

def _make_email(name: str) -> str:
    safe = name.lower().replace(' ', '.').replace("'", '')
    return f"{safe}{random.randint(1,99)}@{random.choice(DOMAINS)}"

def _rate(room_type: str) -> float:
    base = RATE_MAP.get(room_type, 199)
    return round(base * random.uniform(0.90, 1.15), 0)


def run():
    init_db()
    today = date.fromisoformat(time_engine.now_iso()[:10])
    end   = today + timedelta(days=TOTAL_DAYS)

    with get_db() as db:
        rooms = db.query(Room).filter(
            Room.status.notin_(['Out of Order', 'Maintenance', 'Out of Service'])
        ).all()
        room_ids = {r.id: r for r in rooms}

        # Build a day → set-of-occupied-room-ids map from existing reservations
        existing: dict[date, set[str]] = {}
        for offset in range(TOTAL_DAYS + 14):
            d = today + timedelta(days=offset)
            existing[d] = set()

        for res in db.query(Reservation).filter(
            Reservation.status.in_(['Confirmed', 'Checked In']),
            Reservation.check_out > today.isoformat(),
        ).all():
            ci = date.fromisoformat(res.check_in[:10])
            co = date.fromisoformat(res.check_out[:10])
            d = ci
            while d < co and d in existing:
                existing[d].add(res.room_id)
                d += timedelta(days=1)

        created = 0
        # Walk forward day by day; when a day is under-occupied, create a reservation starting that day
        d = today
        while d < end:
            occupied_today = existing.get(d, set())
            gap = TARGET_ROOMS - len(occupied_today)
            if gap <= 0:
                d += timedelta(days=1)
                continue

            # Find rooms not occupied on day d
            free_rooms = [r for r in rooms if r.id not in occupied_today]
            random.shuffle(free_rooms)
            to_fill = min(gap, len(free_rooms))

            for room in free_rooms[:to_fill]:
                nights   = random.choice([2, 3, 4, 5, 7])
                ci_date  = d
                co_date  = d + timedelta(days=nights)
                # Don't go beyond 90-day window
                if co_date > end + timedelta(days=14):
                    co_date = d + timedelta(days=2)
                    nights  = 2

                guest_name = _make_guest_name()
                guest_email = _make_email(guest_name)

                # Upsert guest
                guest = db.query(Guest).filter(Guest.guest_email == guest_email).first()
                if not guest:
                    guest = Guest(
                        guest_id=uuid.uuid4().hex[:12],
                        guest_name=guest_name,
                        guest_email=guest_email,
                        guest_type='Email Booking',
                        party_size=random.randint(1, 2),
                    )
                    db.add(guest)
                    db.flush()

                source = random.choice(SOURCES)
                res = Reservation(
                    id=f"RES{uuid.uuid4().hex[:6].upper()}",
                    guest_id=guest.guest_id,
                    room_id=room.id,
                    room_number=room.number,
                    check_in=ci_date.isoformat(),
                    check_out=co_date.isoformat(),
                    status='Confirmed',
                    source=source,
                    rate=_rate(room.type),
                    adults=random.randint(1, 2),
                    nights=nights,
                    booking_type='email' if source == 'Email' else 'booked',
                )
                db.add(res)
                created += 1

                # Mark those days as occupied
                for offset in range(nights):
                    day = ci_date + timedelta(days=offset)
                    if day in existing:
                        existing[day].add(room.id)

            d += timedelta(days=1)

        db.commit()
        print(f"Created {created} reservations")

    # Verify
    with get_db() as db:
        print("\nOccupancy check (every 10 days):")
        for offset in range(0, 91, 10):
            d = today + timedelta(days=offset)
            ds = d.isoformat()
            booked = db.query(Reservation).filter(
                Reservation.status.in_(['Confirmed', 'Checked In']),
                Reservation.check_in <= ds,
                Reservation.check_out > ds,
            ).count()
            pct = round(booked / ROOMS_TOTAL * 100)
            bar = '█' * (pct // 5)
            print(f"  {ds}: {booked:2d}/27 = {pct:3d}%  {bar}")


if __name__ == '__main__':
    run()
