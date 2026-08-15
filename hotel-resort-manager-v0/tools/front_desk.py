import json
from langchain_core.tools import tool
from database import get_db
from models import (
    Room, Guest, Reservation, ServiceRequest,
    Complaint, Excursion, Shift, WorkOrder, row_to_dict,
)
from time_engine import now_iso, now


def _next_id(db, model, prefix, id_field="id", pad=3):
    nums = []
    for (r,) in db.query(getattr(model, id_field)).all():
        try:
            nums.append(int(str(r).replace(prefix, "")))
        except Exception:
            pass
    return f"{prefix}{str(max(nums, default=0) + 1).zfill(pad)}"


@tool
def get_room_grid() -> str:
    """Get the full room grid with live status for all rooms."""
    with get_db() as db:
        rooms = db.query(Room).order_by(Room.number).all()
        data  = [row_to_dict(r) for r in rooms]
        by_status: dict = {}
        for r in data:
            by_status[r["status"]] = by_status.get(r["status"], 0) + 1
        return json.dumps({"rooms": data,
                           "summary": {**by_status, "total": len(data)}})


@tool
def get_room_details(room_number: str) -> str:
    """Get details for a specific room.

    Args:
        room_number: The room number (e.g. '101').
    """
    with get_db() as db:
        room = db.query(Room).filter(Room.number == room_number).first()
        if not room:
            return json.dumps({"error": f"Room {room_number} not found"})
        return json.dumps(row_to_dict(room))


@tool
def update_room_status(room_number: str, status: str) -> str:
    """Update a room's housekeeping / occupancy status.

    Args:
        room_number: Room number to update.
        status: 'Available', 'Occupied', 'Dirty', 'Maintenance', 'Out of Order'.
    """
    valid = {"Available", "Occupied", "Dirty", "Maintenance", "Out of Order"}
    if status not in valid:
        return json.dumps({"error": f"Invalid status. Valid: {sorted(valid)}"})
    with get_db() as db:
        room = db.query(Room).filter(Room.number == room_number).first()
        if not room:
            return json.dumps({"error": f"Room {room_number} not found"})
        room.status = status
        if status == "Available":
            room.last_cleaned = now_iso()
        return json.dumps({"success": True, "room_number": room_number,
                           "new_status": status, "timestamp": now_iso()})


@tool
def assign_room(reservation_id: str, room_number: str) -> str:
    """Assign a room to a reservation and mark it Occupied.

    Args:
        reservation_id: Reservation ID.
        room_number: Room number to assign.
    """
    with get_db() as db:
        res  = db.query(Reservation).filter(Reservation.id == reservation_id).first()
        room = db.query(Room).filter(Room.number == room_number).first()
        if not res:
            return json.dumps({"error": f"Reservation {reservation_id} not found"})
        if not room:
            return json.dumps({"error": f"Room {room_number} not found"})
        if room.status == "Occupied":
            return json.dumps({"error": f"Room {room_number} is already occupied"})
        room.status = "Occupied"
        room.current_guest = res.guest_id
        res.room_number = room_number
        res.room_id = room.id
        return json.dumps({"success": True, "reservation_id": reservation_id,
                           "room_number": room_number})


@tool
def get_reservations(status_filter: str = "all", date_filter: str = "") -> str:
    """Get reservations optionally filtered by status or check-in date.

    Args:
        status_filter: 'all', 'Confirmed', 'Checked In', 'Checked Out', 'Cancelled'.
        date_filter: ISO date (YYYY-MM-DD) to filter by check-in date.
    """
    with get_db() as db:
        q = db.query(Reservation)
        if status_filter.lower() != "all":
            q = q.filter(Reservation.status == status_filter)
        if date_filter:
            q = q.filter(Reservation.check_in == date_filter)
        results = q.all()
        return json.dumps({"reservations": [row_to_dict(r) for r in results],
                           "total": len(results)})


@tool
def get_reservation_details(reservation_id: str) -> str:
    """Get full details for a reservation including guest profile.

    Args:
        reservation_id: Reservation ID (e.g. 'RES001').
    """
    with get_db() as db:
        res = db.query(Reservation).filter(Reservation.id == reservation_id).first()
        if not res:
            return json.dumps({"error": f"Reservation {reservation_id} not found"})
        data  = row_to_dict(res)
        guest = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
        if guest:
            data["guest"] = row_to_dict(guest)
        return json.dumps(data)


@tool
def create_walk_in_reservation(
    guest_name: str, room_number: str, nights: int,
    adults: int = 1, rate: float = 0.0
) -> str:
    """Create a walk-in reservation and immediately check the guest in.

    Args:
        guest_name: Full name of the guest.
        room_number: Room number to assign.
        nights: Number of nights.
        adults: Number of adults.
        rate: Nightly rate in USD.
    """
    from datetime import timedelta
    with get_db() as db:
        room = db.query(Room).filter(Room.number == room_number).first()
        if not room:
            return json.dumps({"error": f"Room {room_number} not found"})
        if room.status == "Occupied":
            return json.dumps({"error": f"Room {room_number} is occupied"})
        today    = now().date().isoformat()
        checkout = (now().date() + timedelta(days=nights)).isoformat()
        guest_id = _next_id(db, Guest, "G", id_field="guest_id")
        res_id   = _next_id(db, Reservation, "RES")
        db.add(Guest(guest_id=guest_id, guest_name=guest_name,
                     check_in=today, guest_type="Walk-In", party_size=adults))
        db.add(Reservation(id=res_id, guest_id=guest_id, room_number=room_number,
                           room_id=room.id, check_in=today, check_out=checkout,
                           status="Checked In", source="Walk-In",
                           rate=rate, adults=adults, nights=nights,
                           booking_type="walk-in"))
        room.status = "Occupied"
        room.current_guest = guest_id
        return json.dumps({"success": True, "reservation_id": res_id,
                           "guest_id": guest_id, "room_number": room_number,
                           "check_in": today, "check_out": checkout,
                           "created_at": now_iso()})


@tool
def check_availability(check_in: str, check_out: str, room_type: str = "all") -> str:
    """Check room availability for given dates.

    Args:
        check_in: ISO date (YYYY-MM-DD).
        check_out: ISO date (YYYY-MM-DD).
        room_type: 'all' or a specific type.
    """
    with get_db() as db:
        q = db.query(Room).filter(Room.status == "Available")
        if room_type.lower() != "all":
            q = q.filter(Room.type == room_type)
        rooms = q.all()
        return json.dumps({"available_rooms": [row_to_dict(r) for r in rooms],
                           "total_available": len(rooms),
                           "check_in": check_in, "check_out": check_out})


@tool
def get_service_requests(status_filter: str = "all", room_number: str = "") -> str:
    """Get service requests optionally filtered by status or room.

    Args:
        status_filter: 'all', 'Open', 'In Progress', 'Completed'.
        room_number: Filter by room number (optional).
    """
    with get_db() as db:
        q = db.query(ServiceRequest)
        if status_filter.lower() != "all":
            q = q.filter(ServiceRequest.status == status_filter)
        if room_number:
            q = q.filter(ServiceRequest.room_number == room_number)
        results = q.order_by(ServiceRequest.created_at.desc()).all()
        return json.dumps({"service_requests": [row_to_dict(r) for r in results],
                           "total": len(results)})


@tool
def create_service_request(
    room_number: str, guest_name: str, request_type: str,
    description: str, priority: str = "Medium"
) -> str:
    """Create a new service request. Timestamp uses the active clock mode.

    Args:
        room_number: Room number.
        guest_name: Guest name.
        request_type: 'Housekeeping', 'Maintenance', 'Room Service', etc.
        description: Detailed description.
        priority: 'Low', 'Medium', 'High', 'Urgent'.
    """
    with get_db() as db:
        sr_id = _next_id(db, ServiceRequest, "SR")
        db.add(ServiceRequest(
            id=sr_id, room_number=room_number, guest_name=guest_name,
            type=request_type, description=description, priority=priority,
            status="Open", created_at=now_iso(), sla_minutes=30,
        ))
        return json.dumps({"success": True, "id": sr_id,
                           "created_at": now_iso()})


@tool
def update_service_request(sr_id: str, status: str, notes: str = "") -> str:
    """Update the status of a service request.

    Args:
        sr_id: Service request ID.
        status: 'Open', 'In Progress', 'Completed'.
        notes: Optional resolution notes.
    """
    with get_db() as db:
        sr = db.query(ServiceRequest).filter(ServiceRequest.id == sr_id).first()
        if not sr:
            return json.dumps({"error": f"Service request {sr_id} not found"})
        sr.status = status
        if status == "Completed":
            sr.resolved_at = now_iso()
        return json.dumps({"success": True, "id": sr_id,
                           "new_status": status, "timestamp": now_iso()})


@tool
def get_complaints(status_filter: str = "all") -> str:
    """Get guest complaints.

    Args:
        status_filter: 'all', 'Open', 'In Progress', 'Resolved'.
    """
    with get_db() as db:
        q = db.query(Complaint)
        if status_filter.lower() != "all":
            q = q.filter(Complaint.status == status_filter)
        results = q.order_by(Complaint.created_at.desc()).all()
        return json.dumps({"complaints": [row_to_dict(r) for r in results],
                           "total": len(results)})


@tool
def create_complaint(
    room_number: str, guest_name: str, category: str,
    description: str, priority: str = "Medium"
) -> str:
    """Log a new guest complaint.

    Args:
        room_number: Room number.
        guest_name: Guest name.
        category: 'Noise', 'Cleanliness', 'Service', 'Facilities', etc.
        description: Detailed description.
        priority: 'Low', 'Medium', 'High', 'Critical'.
    """
    with get_db() as db:
        c_id = _next_id(db, Complaint, "C")
        db.add(Complaint(id=c_id, room_number=room_number, guest_name=guest_name,
                         category=category, description=description,
                         priority=priority, status="Open", created_at=now_iso()))
        return json.dumps({"success": True, "id": c_id, "created_at": now_iso()})


@tool
def escalate_complaint(complaint_id: str, escalate_to: str) -> str:
    """Escalate a complaint to a manager or department.

    Args:
        complaint_id: Complaint ID.
        escalate_to: Name or role to escalate to.
    """
    with get_db() as db:
        c = db.query(Complaint).filter(Complaint.id == complaint_id).first()
        if not c:
            return json.dumps({"error": f"Complaint {complaint_id} not found"})
        c.escalated_to = escalate_to
        c.status = "Escalated"
        return json.dumps({"success": True, "id": complaint_id,
                           "escalated_to": escalate_to})


@tool
def get_excursions(status_filter: str = "all") -> str:
    """Get excursion / concierge requests.

    Args:
        status_filter: 'all', 'Requested', 'Confirmed', 'Completed', 'Cancelled'.
    """
    with get_db() as db:
        q = db.query(Excursion)
        if status_filter.lower() != "all":
            q = q.filter(Excursion.status == status_filter)
        results = q.all()
        return json.dumps({"excursions": [row_to_dict(r) for r in results],
                           "total": len(results)})


@tool
def create_excursion_request(
    guest_name: str, room_number: str, excursion_type: str,
    requested_date: str, participants: int = 1,
    notes: str = "", reservation_id: str = ""
) -> str:
    """Create a new excursion request for a guest.

    Args:
        guest_name: Guest name.
        room_number: Room number.
        excursion_type: Type of excursion (e.g. 'Snorkeling', 'City Tour').
        requested_date: ISO date (YYYY-MM-DD).
        participants: Number of participants.
        notes: Special requirements.
        reservation_id: Optional reservation ID.
    """
    with get_db() as db:
        ex_id = _next_id(db, Excursion, "EX")
        db.add(Excursion(id=ex_id, guest_name=guest_name, room_number=room_number,
                         excursion_type=excursion_type, requested_date=requested_date,
                         participants=participants, notes=notes or None,
                         reservation_id=reservation_id or None, status="Requested"))
        return json.dumps({"success": True, "id": ex_id, "created_at": now_iso()})


@tool
def update_excursion_status(excursion_id: str, status: str, notes: str = "") -> str:
    """Update the status of an excursion request.

    Args:
        excursion_id: Excursion ID.
        status: 'Confirmed', 'In Progress', 'Completed', 'Cancelled'.
        notes: Optional notes.
    """
    with get_db() as db:
        ex = db.query(Excursion).filter(Excursion.id == excursion_id).first()
        if not ex:
            return json.dumps({"error": f"Excursion {excursion_id} not found"})
        ex.status = status
        if notes:
            ex.notes = notes
        return json.dumps({"success": True, "id": excursion_id,
                           "new_status": status, "timestamp": now_iso()})


@tool
def get_occupancy_metrics() -> str:
    """Get current occupancy metrics -- counts and percentages by room status and type."""
    with get_db() as db:
        rooms = db.query(Room).all()
        total = len(rooms)
        by_status: dict = {}
        by_type: dict   = {}
        for r in rooms:
            by_status[r.status] = by_status.get(r.status, 0) + 1
            by_type[r.type]     = by_type.get(r.type, 0) + 1
        occupied = by_status.get("Occupied", 0)
        return json.dumps({"total_rooms": total, "occupied": occupied,
                           "occupancy_pct": round(occupied / total * 100, 1) if total else 0,
                           "by_status": by_status, "by_type": by_type,
                           "as_of": now_iso()})


@tool
def get_operations_summary() -> str:
    """Get a high-level operations snapshot with structured alerts."""
    with get_db() as db:
        rooms         = db.query(Room).all()
        occupied      = sum(1 for r in rooms if r.status == "Occupied")
        open_sr       = db.query(ServiceRequest).filter(ServiceRequest.status == "Open").count()
        checked_in    = db.query(Reservation).filter(Reservation.status == "Checked In").count()
        open_cmp      = db.query(Complaint).filter(Complaint.status.in_(("Open","Escalated"))).all()
        critical_cmp  = [c for c in open_cmp if c.priority == "Critical"]
        today_shifts  = db.query(Shift).filter(Shift.date == now_iso()[:10]).all()
        absent        = [s for s in today_shifts if s.status == "Absent"]
        critical_wos  = db.query(WorkOrder).filter(
            WorkOrder.status.in_(("Open","In Progress")),
            WorkOrder.priority == "Critical",
        ).all()

        alerts = []
        if critical_cmp:
            details = "; ".join(
                f"Room {c.room_number} - {c.category} (ID: {c.id})"
                for c in critical_cmp[:5]
            )
            alerts.append({"type": "complaints", "severity": "critical",
                           "title": f"{len(critical_cmp)} CRITICAL complaint(s) require immediate attention",
                           "details": details})
        if absent:
            details = "; ".join(
                f"{s.employee_name} ({s.department})" for s in absent[:5]
            )
            alerts.append({"type": "staffing", "severity": "warning",
                           "title": f"{len(absent)} staff member(s) absent today - may cause coverage gap",
                           "details": details})
        if critical_wos:
            details = "; ".join(
                f"Room {w.room_number} - {w.category}: {w.description[:60]} (ID: {w.id})"
                for w in critical_wos[:5]
            )
            alerts.append({"type": "maintenance", "severity": "critical",
                           "title": f"{len(critical_wos)} CRITICAL work order(s) open",
                           "details": details})

        return json.dumps({"total_rooms": len(rooms), "occupied_rooms": occupied,
                           "occupancy_pct": round(occupied / len(rooms) * 100, 1) if rooms else 0,
                           "checked_in_guests": checked_in,
                           "open_service_requests": open_sr,
                           "open_complaints": len(open_cmp),
                           "alerts": alerts,
                           "as_of": now_iso()})
