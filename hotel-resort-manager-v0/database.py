import os
from contextlib import contextmanager
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, declarative_base

DB_PATH = os.path.join(os.path.dirname(__file__), "hotel_ops.db")
engine  = create_engine(f"sqlite:///{DB_PATH}", connect_args={"check_same_thread": False})

@event.listens_for(engine, "connect")
def _set_wal_mode(dbapi_conn, _):
    dbapi_conn.execute("PRAGMA journal_mode=WAL")

Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base    = declarative_base()


def init_db():
    from models import (  # noqa: F401
        Room, Guest, Reservation, ServiceRequest, Complaint, Employee,
        Shift, HousekeepingTask, WorkOrder, Inventory, ConciergeActivity,
        Excursion, RatePlan, Channel, ParityAlert, OccupancyForecast,
        Cancellation, Folio, Sale, RevenueHistory, UpsellOffer,
        AddOn, OpsNotification, NoShow, RoomBlock, BlockAllocation,
    )
    Base.metadata.create_all(engine)
    _migrate(engine)


def _migrate(eng):
    """Add new columns to existing tables without dropping data."""
    migrations = [
        "ALTER TABLE email_messages ADD COLUMN body_text_en TEXT",
        "ALTER TABLE email_messages ADD COLUMN lang TEXT",
        "ALTER TABLE reservations ADD COLUMN rate_plan TEXT DEFAULT 'Flexible'",
    ]
    with eng.connect() as conn:
        for sql in migrations:
            try:
                conn.execute(__import__("sqlalchemy").text(sql))
                conn.commit()
            except Exception:
                pass  # column already exists


@contextmanager
def get_db():
    db = Session()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
