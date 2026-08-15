"""Add new columns/tables introduced by the Reservation Lifecycle features."""
import sqlite3
from database import DB_PATH

db_path = DB_PATH
print("DB:", db_path)

conn = sqlite3.connect(db_path)
cur  = conn.cursor()

# ── 1. reservations.rate_plan ──────────────────────────────────────────────────
cols = [row[1] for row in cur.execute("PRAGMA table_info(reservations)").fetchall()]
if "rate_plan" not in cols:
    cur.execute("ALTER TABLE reservations ADD COLUMN rate_plan TEXT DEFAULT 'Flexible'")
    print("+ reservations.rate_plan")
else:
    print("  reservations.rate_plan already exists")

# ── 2. New tables ──────────────────────────────────────────────────────────────
tables = {t[0] for t in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}

if "addons" not in tables:
    cur.execute("""
        CREATE TABLE addons (
            id TEXT PRIMARY KEY,
            reservation_id TEXT NOT NULL,
            type TEXT,
            description TEXT,
            price REAL DEFAULT 0,
            status TEXT DEFAULT 'requested',
            requested_at TEXT,
            fulfilled_at TEXT,
            notes TEXT
        )
    """)
    print("+ table: addons")

if "ops_notifications" not in tables:
    cur.execute("""
        CREATE TABLE ops_notifications (
            id TEXT PRIMARY KEY,
            reservation_id TEXT,
            type TEXT,
            target_team TEXT,
            message TEXT,
            status TEXT DEFAULT 'unread',
            created_at TEXT,
            resolved_at TEXT
        )
    """)
    print("+ table: ops_notifications")

if "no_shows" not in tables:
    cur.execute("""
        CREATE TABLE no_shows (
            id TEXT PRIMARY KEY,
            reservation_id TEXT,
            guest_name TEXT,
            room_number TEXT,
            room_type TEXT,
            check_in_date TEXT,
            nights INTEGER DEFAULT 1,
            revenue_lost REAL DEFAULT 0,
            penalty_charged REAL DEFAULT 0,
            no_show_date TEXT,
            notes TEXT
        )
    """)
    print("+ table: no_shows")

if "room_blocks" not in tables:
    cur.execute("""
        CREATE TABLE room_blocks (
            id TEXT PRIMARY KEY,
            block_name TEXT,
            group_name TEXT,
            room_type TEXT,
            total_rooms INTEGER DEFAULT 1,
            allocated_rooms INTEGER DEFAULT 0,
            check_in TEXT,
            check_out TEXT,
            contracted_rate REAL DEFAULT 0,
            source TEXT DEFAULT 'Direct',
            status TEXT DEFAULT 'active',
            contact_name TEXT,
            contact_email TEXT,
            notes TEXT,
            created_at TEXT
        )
    """)
    print("+ table: room_blocks")

if "block_allocations" not in tables:
    cur.execute("""
        CREATE TABLE block_allocations (
            id TEXT PRIMARY KEY,
            block_id TEXT NOT NULL,
            reservation_id TEXT,
            room_number TEXT,
            guest_name TEXT,
            status TEXT DEFAULT 'held',
            allocated_at TEXT
        )
    """)
    print("+ table: block_allocations")

conn.commit()
conn.close()
print("Migration complete.")
