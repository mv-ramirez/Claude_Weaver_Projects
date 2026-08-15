import sqlite3
from database import DB_PATH
conn = sqlite3.connect(DB_PATH)
cols = [row[1] for row in conn.execute("PRAGMA table_info(reservations)").fetchall()]
print("rate_plan in reservations:", "rate_plan" in cols)
tables = {t[0] for t in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
for t in ["addons", "ops_notifications", "no_shows", "room_blocks", "block_allocations"]:
    print(f"  table {t}: {t in tables}")
conn.close()
