import json
from langchain_core.tools import tool
from database import get_db
from models import Employee, Shift, row_to_dict
from time_engine import now_iso, now


def _today(db):
    row = db.query(Shift.date).order_by(Shift.date.desc()).first()
    return row[0] if row else now().date().isoformat()


@tool
def get_employees(department: str = "all", status_filter: str = "Active") -> str:
    """Get employee roster by department.

    Args:
        department: 'all' or department name.
        status_filter: 'all', 'Active', 'On Leave', 'Inactive'.
    """
    with get_db() as db:
        q = db.query(Employee)
        if department.lower() != "all":
            q = q.filter(Employee.department == department)
        if status_filter.lower() != "all":
            q = q.filter(Employee.status == status_filter)
        employees = q.all()
        dept_summary: dict = {}
        for e in employees:
            dept_summary[e.department] = dept_summary.get(e.department, 0) + 1
        return json.dumps({"total": len(employees),
                           "by_department": dept_summary,
                           "employees": [row_to_dict(e) for e in employees]})


@tool
def get_employee_details(employee_id: str) -> str:
    """Get full details for an employee including today's shift.

    Args:
        employee_id: Employee ID (e.g. 'E001').
    """
    with get_db() as db:
        emp = db.query(Employee).filter(Employee.id == employee_id).first()
        if not emp:
            return json.dumps({"error": f"Employee {employee_id} not found"})
        today  = _today(db)
        shifts = db.query(Shift).filter(
            Shift.employee_id == employee_id, Shift.date == today).all()
        data = row_to_dict(emp)
        data["shifts_today"] = [row_to_dict(s) for s in shifts]
        return json.dumps(data)


@tool
def get_shifts_today(department: str = "all") -> str:
    """Get all scheduled shifts for today with clock-in status.

    Args:
        department: 'all' or a specific department name.
    """
    with get_db() as db:
        today = _today(db)
        q = db.query(Shift).filter(Shift.date == today)
        if department.lower() != "all":
            q = q.filter(Shift.department == department)
        shifts = q.all()
        status_count: dict = {}
        for s in shifts:
            status_count[s.status] = status_count.get(s.status, 0) + 1
        return json.dumps({"date": today, "total_shifts": len(shifts),
                           "status_summary": status_count,
                           "shifts": [row_to_dict(s) for s in shifts],
                           "as_of": now_iso()})


@tool
def get_attendance_summary() -> str:
    """Get today's attendance summary including absences and late arrivals."""
    with get_db() as db:
        today  = _today(db)
        shifts = db.query(Shift).filter(Shift.date == today).all()
        absent = [s for s in shifts if s.status == "Absent"]
        active = [s for s in shifts if s.status == "Active"]
        late   = []
        for s in active:
            if s.clock_in and s.start_time:
                sh, sm = map(int, s.start_time.split(":"))
                ch, cm = map(int, s.clock_in.split(":"))
                if ch * 60 + cm > sh * 60 + sm + 5:
                    late.append(s)
        dept_issues: dict = {}
        for s in absent:
            dept_issues[s.department] = dept_issues.get(s.department, 0) + 1
        return json.dumps({"date": today, "total_shifts": len(shifts),
                           "active": len(active), "absent": len(absent),
                           "late_arrivals": len(late),
                           "departments_with_absences": dept_issues,
                           "absent_employees": [{"name": s.employee_name,
                                                  "department": s.department}
                                                 for s in absent],
                           "late_employees": [{"name": s.employee_name,
                                               "scheduled": s.start_time,
                                               "actual": s.clock_in}
                                              for s in late],
                           "as_of": now_iso()})


@tool
def get_staffing_gaps() -> str:
    """Analyse staffing levels and flag departments below minimum headcount."""
    minimums = {"Front Desk": 2, "Housekeeping": 3,
                "Maintenance": 2, "Food & Beverage": 2, "Concierge": 1}
    with get_db() as db:
        today  = _today(db)
        shifts = db.query(Shift).filter(
            Shift.date == today,
            Shift.status.in_(["Active", "Scheduled"])).all()
        dept_counts: dict = {}
        for s in shifts:
            dept_counts[s.department] = dept_counts.get(s.department, 0) + 1
        gaps = []
        for dept, required in minimums.items():
            current = dept_counts.get(dept, 0)
            if current < required:
                gaps.append({"department": dept, "current_staff": current,
                             "required_staff": required, "gap": required - current,
                             "severity": "Critical" if required - current >= 2 else "Warning"})
        return json.dumps({"date": today, "staffing_gaps": gaps,
                           "all_departments": dept_counts,
                           "overall_status": (
                               "Critical" if any(g["severity"] == "Critical" for g in gaps)
                               else ("Warning" if gaps else "OK")),
                           "as_of": now_iso()})


@tool
def approve_shift_swap(requester_id: str, target_id: str,
                       shift_date: str, reason: str = "") -> str:
    """Approve a shift swap between two employees.

    Args:
        requester_id: Employee ID requesting the swap.
        target_id: Employee ID who will cover the shift.
        shift_date: Date of the shift (YYYY-MM-DD).
        reason: Optional reason for the swap.
    """
    with get_db() as db:
        shift  = db.query(Shift).filter(
            Shift.employee_id == requester_id, Shift.date == shift_date).first()
        target = db.query(Employee).filter(Employee.id == target_id).first()
        if not shift:
            return json.dumps({"error": f"No shift for {requester_id} on {shift_date}"})
        if not target:
            return json.dumps({"error": f"Employee {target_id} not found"})
        old_name = shift.employee_name
        shift.employee_id   = target_id
        shift.employee_name = target.name
        return json.dumps({"success": True, "shift_date": shift_date,
                           "original_employee": old_name,
                           "new_employee": target.name,
                           "approved_at": now_iso()})
