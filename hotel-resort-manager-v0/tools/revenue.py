import json
from langchain_core.tools import tool
from database import get_db
from models import (
    RatePlan, ParityAlert, Channel, OccupancyForecast,
    Cancellation, Folio, Sale, RevenueHistory, UpsellOffer, row_to_dict,
)
from time_engine import now_iso


@tool
def get_revenue_summary() -> str:
    """Get high-level revenue KPIs including RevPAR, ADR, channel revenue, and upsell."""
    with get_db() as db:
        channels  = db.query(Channel).all()
        alerts    = db.query(ParityAlert).filter(ParityAlert.status == "open").all()
        cancels   = db.query(Cancellation).all()
        upsells   = db.query(UpsellOffer).filter(UpsellOffer.is_active == True).all()
        forecasts = db.query(OccupancyForecast).order_by(OccupancyForecast.date).all()
        total_rev  = sum(c.monthly_revenue for c in channels)
        total_bk   = sum(c.monthly_bookings for c in channels)
        lost       = sum(c.revenue_lost for c in cancels[:6])
        upsell_rev = sum(u.monthly_revenue for u in upsells)
        today_fc   = row_to_dict(forecasts[0]) if forecasts else {}
        return json.dumps({
            "monthly_revenue": total_rev, "monthly_bookings": total_bk,
            "today_predicted_occupancy_pct": today_fc.get("predicted_occupancy_pct"),
            "today_predicted_revpar":        today_fc.get("predicted_revpar"),
            "today_predicted_adr":           today_fc.get("predicted_adr"),
            "open_parity_alerts":            len(alerts),
            "recent_cancellation_revenue_lost": lost,
            "monthly_upsell_revenue":        upsell_rev,
            "channel_count":                 len(channels),
            "as_of":                         now_iso(),
        })


@tool
def get_rate_plans(room_type: str = "all") -> str:
    """Get rate plans and channel rates.

    Args:
        room_type: 'all' or a specific room type.
    """
    with get_db() as db:
        q = db.query(RatePlan)
        if room_type.lower() != "all":
            q = q.filter(RatePlan.room_type == room_type)
        plans = q.all()
        return json.dumps({"rate_plans": [row_to_dict(p) for p in plans],
                           "total": len(plans)})


@tool
def get_parity_alerts(status: str = "open") -> str:
    """Get rate parity alerts.

    Args:
        status: 'open', 'resolved', or 'all'.
    """
    with get_db() as db:
        q = db.query(ParityAlert)
        if status != "all":
            q = q.filter(ParityAlert.status == status)
        alerts = q.all()
        high   = sum(1 for a in alerts if a.severity == "high")
        medium = sum(1 for a in alerts if a.severity == "medium")
        return json.dumps({"alerts": [row_to_dict(a) for a in alerts],
                           "total": len(alerts),
                           "high_severity": high, "medium_severity": medium})


@tool
def get_channel_performance() -> str:
    """Get performance metrics for all booking channels."""
    with get_db() as db:
        channels  = db.query(Channel).all()
        total_rev = sum(c.monthly_revenue for c in channels)
        total_bk  = sum(c.monthly_bookings for c in channels)
        data = []
        for c in channels:
            d = row_to_dict(c)
            d["revenue_share_pct"] = round(c.monthly_revenue / total_rev * 100, 1) if total_rev else 0
            d["commission_cost"]   = round(c.monthly_revenue * c.commission_rate_pct / 100)
            data.append(d)
        return json.dumps({"channels": data,
                           "total_monthly_revenue": total_rev,
                           "total_monthly_bookings": total_bk})


@tool
def get_occupancy_forecast(days: int = 30) -> str:
    """Get demand and occupancy forecast for the next N days.

    Args:
        days: Number of days (default 30).
    """
    with get_db() as db:
        forecasts = db.query(OccupancyForecast).order_by(
            OccupancyForecast.date).limit(min(days, 30)).all()
        data = [row_to_dict(f) for f in forecasts]
        avg_occ    = sum(f["predicted_occupancy_pct"] for f in data) / len(data) if data else 0
        avg_revpar = sum(f["predicted_revpar"] for f in data) / len(data) if data else 0
        return json.dumps({"forecast": data,
                           "summary": {"avg_occupancy_pct": round(avg_occ, 1),
                                       "avg_revpar": round(avg_revpar),
                                       "high_demand_dates": sum(1 for f in data if f.get("flag") == "high_demand"),
                                       "low_demand_dates":  sum(1 for f in data if f.get("flag") == "low_demand")}})


@tool
def get_cancellation_analytics() -> str:
    """Get cancellation records and analytics including revenue lost and channel breakdown."""
    with get_db() as db:
        cancels    = db.query(Cancellation).all()
        total_lost = sum(c.revenue_lost for c in cancels)
        total_pen  = sum(c.penalty_charged for c in cancels)
        by_channel: dict = {}
        for c in cancels:
            ch = c.channel_name or "Unknown"
            if ch not in by_channel:
                by_channel[ch] = {"count": 0, "revenue_lost": 0}
            by_channel[ch]["count"] += 1
            by_channel[ch]["revenue_lost"] += c.revenue_lost
        return json.dumps({"cancellations": [row_to_dict(c) for c in cancels],
                           "total": len(cancels),
                           "total_revenue_lost": total_lost,
                           "total_penalties_collected": total_pen,
                           "by_channel": by_channel})


@tool
def get_open_folios() -> str:
    """Get open guest folios including charges, balance due, and disputes."""
    with get_db() as db:
        folios = db.query(Folio).filter(Folio.status == "open").all()
        data   = [row_to_dict(f) for f in folios]
        return json.dumps({"folios": data, "total_open": len(data),
                           "total_balance_due": sum(f["balance_due"] for f in data),
                           "open_disputes": sum(len(d.get("disputes") or []) for d in data)})


@tool
def get_upsell_analytics() -> str:
    """Get upsell offer performance including acceptance rates and revenue by category."""
    with get_db() as db:
        offers  = db.query(UpsellOffer).all()
        active  = [o for o in offers if o.is_active]
        total_rev      = sum(o.monthly_revenue for o in active)
        total_sent     = sum(o.total_sent_this_month for o in active)
        total_accepted = sum(o.total_accepted_this_month for o in active)
        avg_acc = round(total_accepted / total_sent * 100, 1) if total_sent else 0
        by_category: dict = {}
        for o in active:
            cat = o.category
            if cat not in by_category:
                by_category[cat] = {"revenue": 0, "offers": 0}
            by_category[cat]["revenue"] += o.monthly_revenue
            by_category[cat]["offers"]  += 1
        top = sorted(active, key=lambda x: x.monthly_revenue, reverse=True)[:3]
        return json.dumps({"offers": [row_to_dict(o) for o in offers],
                           "total_monthly_revenue": total_rev,
                           "overall_acceptance_rate_pct": avg_acc,
                           "by_category": by_category,
                           "top_offers": [{"name": o.name, "revenue": o.monthly_revenue,
                                           "acceptance_pct": o.acceptance_rate_pct}
                                          for o in top]})
