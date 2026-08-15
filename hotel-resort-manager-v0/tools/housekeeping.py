import json
from langchain_core.tools import tool
from database import get_db
from models import HousekeepingTask, WorkOrder, Inventory, row_to_dict
from time_engine import now_iso


def _next_id(db, model, prefix, pad=3):
    nums = []
    for (r,) in db.query(model.id).all():
        try:
            nums.append(int(str(r).replace(prefix, "")))
        except Exception:
            pass
    return f"{prefix}{str(max(nums, default=0) + 1).zfill(pad)}"


@tool
def get_housekeeping_tasks(status_filter: str = "all", floor: int = 0) -> str:
    """Get housekeeping tasks optionally filtered by status or floor.

    Args:
        status_filter: 'all', 'Pending', 'In Progress', 'Completed'.
        floor: Floor number (0 = all floors).
    """
    with get_db() as db:
        q = db.query(HousekeepingTask)
        if status_filter.lower() != "all":
            q = q.filter(HousekeepingTask.status == status_filter)
        tasks = q.all()
        if floor:
            tasks = [t for t in tasks if t.room_number.startswith(str(floor))]
        data = [row_to_dict(t) for t in tasks]
        return json.dumps({"tasks": data, "total": len(data)})


@tool
def update_task_status(task_id: str, status: str) -> str:
    """Update the status of a housekeeping task.

    Args:
        task_id: Task ID (e.g. 'HK001').
        status: 'Pending', 'In Progress', 'Completed'.
    """
    with get_db() as db:
        task = db.query(HousekeepingTask).filter(HousekeepingTask.id == task_id).first()
        if not task:
            return json.dumps({"error": f"Task {task_id} not found"})
        task.status = status
        if status == "In Progress" and not task.started_at:
            task.started_at = now_iso()
        if status == "Completed":
            task.completed_at = now_iso()
        return json.dumps({"success": True, "task_id": task_id,
                           "new_status": status, "timestamp": now_iso()})


@tool
def get_work_orders(status_filter: str = "all", category: str = "all") -> str:
    """Get maintenance work orders.

    Args:
        status_filter: 'all', 'Open', 'In Progress', 'Completed'.
        category: 'all' or specific category (HVAC, Plumbing, Electrical...).
    """
    with get_db() as db:
        q = db.query(WorkOrder)
        if status_filter.lower() != "all":
            q = q.filter(WorkOrder.status == status_filter)
        if category.lower() != "all":
            q = q.filter(WorkOrder.category == category)
        results = q.order_by(WorkOrder.created_at.desc()).all()
        return json.dumps({"work_orders": [row_to_dict(r) for r in results],
                           "total": len(results)})


@tool
def create_work_order(
    room_number: str, category: str, description: str,
    priority: str = "Medium", reported_by: str = ""
) -> str:
    """Create a new maintenance work order.

    Args:
        room_number: Room number.
        category: 'HVAC', 'Plumbing', 'Electrical', 'Furniture', 'General'.
        description: Description of the issue.
        priority: 'Low', 'Medium', 'High', 'Critical'.
        reported_by: Employee ID who reported it (optional).
    """
    from datetime import date as _date, timedelta
    with get_db() as db:
        wo_id = _next_id(db, WorkOrder, "WO")
        db.add(WorkOrder(
            id=wo_id, room_number=room_number, room_id=f"R{room_number}",
            category=category, description=description,
            priority=priority, status="Open",
            reported_by=reported_by or None,
            created_at=now_iso(),
            photos=json.dumps([]), parts_used=json.dumps([]),
        ))

        # For High/Critical WOs, set room to Maintenance only when no upcoming reservations
        marked_maintenance = False
        reservation_warning = None
        if priority in ("High", "Critical"):
            from models import Room, Reservation
            room = db.query(Room).filter(Room.number == room_number).first()
            if room:
                today = _date.today()
                upcoming = db.query(Reservation).filter(
                    Reservation.room_id == room.id,
                    Reservation.status.in_(("Confirmed", "Checked In")),
                    Reservation.check_in <= (today + timedelta(days=7)).isoformat(),
                ).all()
                if upcoming:
                    next_ci = min(r.check_in for r in upcoming)
                    reservation_warning = (
                        f"WARNING: Room {room_number} has a confirmed reservation "
                        f"checking in on {next_ci}. Room NOT marked as Maintenance."
                    )
                else:
                    room.status = "Maintenance"
                    marked_maintenance = True

        msg = f"Work order {wo_id} created"
        if marked_maintenance:
            msg += " - room marked as Maintenance"
        result = {"success": True, "id": wo_id, "created_at": now_iso(), "message": msg}
        if reservation_warning:
            result["warning"] = reservation_warning
        return json.dumps(result)


@tool
def update_work_order(wo_id: str, status: str, work_done: str = "") -> str:
    """Update the status of a work order.

    Args:
        wo_id: Work order ID.
        status: 'Open', 'In Progress', 'Resolved', 'Cancelled'.
        work_done: Description of completed work (optional).
    """
    with get_db() as db:
        from models import Room, ServiceRequest
        wo = db.query(WorkOrder).filter(WorkOrder.id == wo_id).first()
        if not wo:
            return json.dumps({"error": f"Work order {wo_id} not found"})
        wo.status = status
        if work_done:
            wo.work_done = work_done
        if status == "In Progress" and not wo.started_at:
            wo.started_at = now_iso()

        if status == "Resolved":
            wo.resolved_at = now_iso()
            if wo.room_number:
                room = db.query(Room).filter(Room.number == wo.room_number).first()
                if room and room.status == "Maintenance":
                    room.status = "Dirty"
                for sr in db.query(ServiceRequest).filter(
                    ServiceRequest.room_number == wo.room_number,
                    ServiceRequest.type == "Maintenance",
                    ServiceRequest.status.notin_(("Completed", "Cancelled")),
                ).all():
                    sr.status = "Completed"
                    sr.resolved_at = now_iso()

        if status == "Cancelled":
            wo.cancelled_at = now_iso()
            if wo.room_number:
                room = db.query(Room).filter(Room.number == wo.room_number).first()
                if room and room.status == "Maintenance":
                    room.status = "Dirty"
                for sr in db.query(ServiceRequest).filter(
                    ServiceRequest.room_number == wo.room_number,
                    ServiceRequest.type == "Maintenance",
                    ServiceRequest.status.notin_(("Completed", "Cancelled")),
                ).all():
                    sr.status = "Cancelled"
                    sr.resolved_at = now_iso()

        return json.dumps({"success": True, "id": wo_id,
                           "new_status": status, "timestamp": now_iso()})


@tool
def get_preventive_maintenance() -> str:
    """Get open and in-progress work orders for preventive maintenance review."""
    with get_db() as db:
        wos = db.query(WorkOrder).filter(
            WorkOrder.status.in_(["Open", "In Progress"])
        ).order_by(WorkOrder.priority).all()
        by_category: dict = {}
        for w in wos:
            by_category[w.category] = by_category.get(w.category, 0) + 1
        return json.dumps({"pending_orders": [row_to_dict(w) for w in wos],
                           "total": len(wos), "by_category": by_category,
                           "as_of": now_iso()})


@tool
def get_inventory_status() -> str:
    """Get housekeeping supply inventory levels and reorder alerts."""
    with get_db() as db:
        items     = db.query(Inventory).all()
        low_stock = [i for i in items if i.current_stock <= i.reorder_threshold]
        return json.dumps({"inventory": [row_to_dict(i) for i in items],
                           "total_items": len(items),
                           "low_stock_count": len(low_stock),
                           "low_stock_items": [row_to_dict(i) for i in low_stock]})
