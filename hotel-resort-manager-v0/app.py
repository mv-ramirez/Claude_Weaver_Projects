import asyncio, json, os, subprocess
from contextlib import asynccontextmanager
from datetime import date

from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import time_engine
from database import init_db, get_db
from models import (
    Room, Guest, Reservation, ServiceRequest, Complaint, Employee,
    Shift, HousekeepingTask, WorkOrder, ConciergeActivity,
    Sale, RevenueHistory, Channel, Folio, UpsellOffer, OccupancyForecast,
    ParityAlert, Cancellation, RatePlan, AppSetting, row_to_dict,
    EmailThread, EmailMessage, ActivityLog, SimulationRun,
    AddOn, OpsNotification, NoShow, RoomBlock, BlockAllocation,
)
import email_agent
import guest_simulator
import llm_client

load_dotenv()

try:
    from config import HOTEL_NAME
except ImportError:
    HOTEL_NAME = os.getenv("HOTEL_NAME", "Hotel Ops")

import hashlib, uuid as _uuid

_sessions: dict[str, str] = {}   # token → user_id

def _hash_pw(password: str) -> str:
    salt = _uuid.uuid4().hex
    h = hashlib.sha256(f"{salt}{password}".encode()).hexdigest()
    return f"{salt}:{h}"

def _verify_pw(password: str, stored: str) -> bool:
    try:
        salt, h = stored.split(":", 1)
        return hashlib.sha256(f"{salt}{password}".encode()).hexdigest() == h
    except Exception:
        return False

def _require_admin(authorization: str = None):
    from fastapi import Header
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Not authenticated")
    token = authorization[7:]
    user_id = _sessions.get(token)
    if not user_id:
        raise HTTPException(401, "Invalid or expired session")
    with get_db() as db:
        from models import AppUser
        user = db.query(AppUser).filter(AppUser.id == user_id, AppUser.is_active == True).first()
        if not user:
            raise HTTPException(401, "User not found")
        if user.role != "admin":
            raise HTTPException(403, "Admin access required")
        return {"id": user.id, "username": user.username, "role": user.role}


def _auto_assign(sr_type: str, db) -> str:
    _DEPT = {"Front Desk": ["E004","E005","E007","E016"],
             "Maintenance":  ["E008","E009","E017"],
             "Guest Services": ["E001","E002","E012"]}
    dept = ("Housekeeping" if any(k in sr_type.lower() for k in ["clean","housekeeping"])
            else "Maintenance" if any(k in sr_type.lower() for k in ["maint","fix","repair"])
            else "Guest Services")
    ids    = _DEPT.get(dept, _DEPT["Guest Services"])
    counts = {eid: db.query(ServiceRequest).filter(
        ServiceRequest.assigned_to == eid,
        ServiceRequest.status == "Open").count() for eid in ids}
    return min(counts, key=counts.get)


_orchestrator = None
_lock         = asyncio.Lock()
_init_done    = False

async def _get_orc():
    global _orchestrator, _init_done
    if _orchestrator:
        return _orchestrator
    async with _lock:
        if _orchestrator or _init_done:
            return _orchestrator
        _init_done = True
        try:
            from agentflow import WorkflowOrchestrator
            import tools as tools_module
            from tools import __all__ as all_tools
            tool_list     = [getattr(tools_module, n) for n in all_tools]
            _orchestrator = WorkflowOrchestrator.from_yaml("workflow.yaml", tools=tool_list)
            print("AgentFlow orchestrator ready.")
        except Exception as e:
            print(f"AgentFlow init failed: {e}")
    return _orchestrator


async def _email_poll_loop():
    while True:
        try:
            await asyncio.to_thread(email_agent.poll_once)
        except Exception as e:
            print(f"[poll_loop] {e}")
        await asyncio.sleep(30)


async def _resume_loop():
    """Check for unanswered threads every 5 minutes, in its own task so it never blocks the poll loop."""
    await asyncio.sleep(60)  # give server a moment to settle on startup
    while True:
        try:
            cfg = await asyncio.to_thread(email_agent._get_settings)
            if email_agent.llm_client.is_configured(cfg):
                smtp_user = cfg.get("mailtrap_smtp_user", "")
                smtp_pass = cfg.get("mailtrap_smtp_pass", "")
                await asyncio.to_thread(email_agent._resume_unanswered_threads, cfg, smtp_user, smtp_pass)
        except Exception as e:
            print(f"[resume_loop] {e}")
        await asyncio.sleep(300)  # 5 minutes


async def _sim_auto_loop():
    """Tick every 10 s; fire a simulation when auto-run is on and the interval has elapsed."""
    from datetime import datetime, timezone as _tz
    ZOMBIE_THRESHOLD_S = 300  # clear runs stuck > 5 minutes
    _rate_limit_backoff_until: datetime | None = None
    while True:
        await asyncio.sleep(10)

        # Back off after a rate-limit error — don't hammer the API
        if _rate_limit_backoff_until and datetime.now(_tz.utc) < _rate_limit_backoff_until:
            continue
        with get_db() as db:
            cfg = {r.key: r.value for r in db.query(AppSetting).all()}

        if cfg.get("sim_auto_enabled") != "true":
            guest_simulator.set_auto_run(False)
            continue

        guest_simulator.set_auto_run(True)
        interval = int(cfg.get("sim_auto_interval_seconds", "120"))

        # Clean up zombie "running" simulations older than 5 minutes
        with get_db() as db:
            running = db.query(SimulationRun).filter(SimulationRun.status == "running").all()
            now_str = time_engine.now_iso()
            for r in running:
                try:
                    age = (datetime.fromisoformat(now_str) - datetime.fromisoformat(r.started_at)).total_seconds()
                    if age > ZOMBIE_THRESHOLD_S:
                        r.status = "failed"
                        r.outcome = "error"
                        r.completed_at = now_str
                        r.notes = "Auto-cleared: zombie (timeout)"
                except Exception:
                    pass
            db.commit()
            still_running = db.query(SimulationRun).filter(SimulationRun.status == "running").count()
            if still_running > 0:
                continue  # don't overlap with genuinely active runs

            last = db.query(SimulationRun).order_by(SimulationRun.started_at.desc()).first()

        if last:
            try:
                last_dt = datetime.fromisoformat(last.started_at)
                now_dt  = datetime.now(last_dt.tzinfo or _tz.utc)
                if (now_dt - last_dt).total_seconds() < interval:
                    continue
            except Exception:
                pass

        try:
            await asyncio.to_thread(guest_simulator.run_simulation)
        except Exception as e:
            err = str(e)
            if "429" in err or "Rate limit" in err:
                _dt = __import__("datetime")
                if "per day" in err.lower() or "TPD" in err:
                    # Daily quota exhausted — back off 6 hours, not 10 min
                    backoff_mins = 360
                    print(f"[sim_auto_loop] Daily quota hit — backing off 6 hours: {err[:80]}")
                else:
                    # Per-minute TPM limit — back off 10 minutes
                    backoff_mins = 10
                    print(f"[sim_auto_loop] TPM rate limit — backing off 10 min: {err[:80]}")
                _rate_limit_backoff_until = datetime.now(_tz.utc).replace(
                    second=0, microsecond=0
                ) + _dt.timedelta(minutes=backoff_mins)
            else:
                print(f"[sim_auto_loop] {e}")


WALKIN_INTERVAL_SEC = 1800  # 30 real-min = ~6 hotel-hours between walk-ins


async def _walkin_auto_loop():
    """Fire a simulated walk-in every WALKIN_INTERVAL_SEC when auto-sim is on."""
    from datetime import datetime, timezone as _tz
    await asyncio.sleep(90)  # let server settle before first check
    while True:
        await asyncio.sleep(60)
        with get_db() as db:
            cfg = {r.key: r.value for r in db.query(AppSetting).all()}
        if cfg.get("sim_auto_enabled") != "true":
            continue

        # Find last walk-in check-in time
        with get_db() as db:
            last = db.query(ActivityLog).filter(
                ActivityLog.event_type == "checked_in",
                ActivityLog.channel   == "walk_in",
                ActivityLog.actor_type == "staff",
            ).order_by(ActivityLog.timestamp.desc()).first()

        if last:
            try:
                last_dt = datetime.fromisoformat(last.timestamp)
                now_dt  = datetime.now(last_dt.tzinfo or _tz.utc)
                if (now_dt - last_dt).total_seconds() < WALKIN_INTERVAL_SEC:
                    continue
            except Exception:
                pass

        try:
            result = await asyncio.to_thread(guest_simulator.simulate_walk_in)
            if result.get("status") == "ok":
                print(f"[walkin] {result['guest_name']} -> Room {result['room']} "
                      f"({result['room_type']}), {result['nights']}n @ ${result['rate']}")
            elif result.get("status") == "no_rooms":
                print("[walkin] No available rooms — skipping")
        except Exception as e:
            print(f"[walkin] {e}")


async def _checkout_auto_loop():
    """Automatically check out guests whose check_out date has passed in hotel time."""
    await asyncio.sleep(120)
    while True:
        await asyncio.sleep(300)  # check every 5 real minutes
        try:
            today = time_engine.now_iso()[:10]
            with get_db() as db:
                expired = db.query(Reservation).filter(
                    Reservation.status == "Checked In",
                    Reservation.check_out <= today,
                ).all()
                for res in expired:
                    res.status = "Checked Out"
                    room = db.query(Room).filter(Room.id == res.room_id).first()
                    if room and room.status == "Occupied":
                        room.status = "Dirty"
                        room.current_guest = None
                    db.add(ActivityLog(
                        id=_uuid.uuid4().hex[:16],
                        reservation_id=res.id,
                        timestamp=time_engine.now_iso(),
                        event_type="checked_out",
                        actor="System", actor_type="system", channel="auto",
                        summary=f"Auto-checkout: {res.room_number} freed for {today}",
                    ))
                    print(f"[checkout] {res.id} room {res.room_number} checked out")
                if expired:
                    db.commit()

                # Roll shifts forward if today has none
                if not db.query(Shift).filter(Shift.date == today).count():
                    import random as _rnd_sh, uuid as _uuid_sh
                    tmpl_date = db.query(Shift.date).order_by(Shift.date.desc()).first()
                    if tmpl_date:
                        templates = db.query(Shift).filter(Shift.date == tmpl_date[0]).all()
                        hw = time_engine.now()
                        cur_mins = hw.hour * 60 + hw.minute
                        for t in templates:
                            try:
                                sh, sm = map(int, t.start_time.split(":"))
                                eh, em = map(int, t.end_time.split(":"))
                            except Exception:
                                continue
                            start_mins, end_mins = sh*60+sm, eh*60+em
                            is_overnight = end_mins < start_mins
                            if is_overnight:
                                if cur_mins >= start_mins or cur_mins < end_mins:
                                    status = "On Shift"
                                else:
                                    status = "On-Call"
                            else:
                                if cur_mins >= end_mins:    status = "Out of Shift"
                                elif cur_mins >= start_mins: status = "On Shift"
                                else:                        status = "Scheduled"
                            clock_in = clock_out = None
                            if status in ("On Shift", "Out of Shift"):
                                off = _rnd_sh.randint(6,12) if _rnd_sh.random()<0.2 else _rnd_sh.randint(-2,3)
                                ci = start_mins + off
                                clock_in = f"{ci//60:02d}:{ci%60:02d}"
                            if status == "Out of Shift":
                                co = end_mins + _rnd_sh.randint(-5,10)
                                clock_out = f"{co//60:02d}:{co%60:02d}"
                            db.add(Shift(
                                id=_uuid_sh.uuid4().hex[:12],
                                employee_id=t.employee_id, employee_name=t.employee_name,
                                department=t.department, date=today,
                                start_time=t.start_time, end_time=t.end_time,
                                status=status, clock_in=clock_in, clock_out=clock_out,
                            ))
                        db.commit()
                        print(f"[checkout] auto-rolled {len(templates)} shifts to {today}")
        except Exception as e:
            print(f"[checkout] {e}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    with get_db() as db:
        if db.query(Room).count() == 0:
            print("Database empty -- auto-seeding ...")
            subprocess.run(["python", "seed.py"], check=False)
        # Clear any simulations left in "running" state from a previous server run
        stuck = db.query(SimulationRun).filter(SimulationRun.status == "running").all()
        for s in stuck:
            s.status = "failed"
            s.completed_at = time_engine.now_iso()
            s.outcome = "error"
            s.notes = "Server restarted while simulation was running"
        if stuck:
            db.commit()
        cfg = {r.key: r.value for r in db.query(AppSetting).all()}
        if cfg.get("sim_auto_enabled") == "true":
            guest_simulator.set_auto_run(True)

        # Roll shifts forward to today's hotel date if none exist
        today_str = time_engine.now_iso()[:10]
        if not db.query(Shift).filter(Shift.date == today_str).count():
            template_date = db.query(Shift.date).order_by(Shift.date.desc()).first()
            if template_date:
                templates = db.query(Shift).filter(Shift.date == template_date[0]).all()
                hw = time_engine.now()
                import random as _rnd
                cur_mins = hw.hour * 60 + hw.minute
                for t in templates:
                    try:
                        sh, sm = map(int, t.start_time.split(":"))
                        eh, em = map(int, t.end_time.split(":"))
                    except Exception:
                        continue
                    start_mins = sh * 60 + sm
                    end_mins   = eh * 60 + em
                    is_overnight = end_mins < start_mins
                    if is_overnight:
                        if cur_mins >= start_mins or cur_mins < end_mins:
                            status = "On Shift"
                        else:
                            status = "On-Call"
                    else:
                        if cur_mins >= end_mins:
                            status = "Out of Shift"
                        elif cur_mins >= start_mins:
                            status = "On Shift"
                        else:
                            status = "Scheduled"
                    clock_in = clock_out = None
                    if status in ("On Shift", "Out of Shift"):
                        offset = _rnd.randint(6, 12) if _rnd.random() < 0.2 else _rnd.randint(-2, 3)
                        ci_total = start_mins + offset
                        clock_in = f"{ci_total // 60:02d}:{ci_total % 60:02d}"
                    if status == "Out of Shift":
                        co_total = end_mins + _rnd.randint(-5, 10)
                        clock_out = f"{co_total // 60:02d}:{co_total % 60:02d}"
                    db.add(Shift(
                        id=_uuid.uuid4().hex[:12],
                        employee_id=t.employee_id, employee_name=t.employee_name,
                        department=t.department, date=today_str,
                        start_time=t.start_time, end_time=t.end_time,
                        status=status, clock_in=clock_in, clock_out=clock_out,
                    ))
                db.commit()
                print(f"[startup] Rolled {len(templates)} shifts to {today_str}")

        # Generate today's housekeeping tasks if none exist yet
        import json as _json_hk, random as _rnd_hk
        _today_hk = db.query(HousekeepingTask).filter(
            HousekeepingTask.shift_date == today_str,
            HousekeepingTask.status != "Completed",
        ).count()
        if _today_hk == 0:
            # Promote up to 3 Scheduled WOs to Open and mark their rooms Maintenance
            _sched_wos = db.query(WorkOrder).filter(WorkOrder.status == "Scheduled").limit(3).all()
            _maint_nums: set[str] = set()
            for _wo in _sched_wos:
                _wo.status = "Open"
                if _wo.room_number:
                    _maint_nums.add(_wo.room_number)
            for _rnum in _maint_nums:
                _mr = db.query(Room).filter(Room.number == _rnum).first()
                if _mr:
                    _mr.status = "Maintenance"
            db.commit()
            # Create stayover/deep-clean tasks for occupied rooms
            _occ = db.query(Room).filter(Room.status == "Occupied").all()
            _hk_list = [
                ("E004","Andre Dupont"), ("E005","Priya Patel"),
                ("E006","Carlos Reyes"), ("E025","Fatou Diallo"),
                ("E026","Hiroshi Yamamoto"),
            ]
            _sup = ("E007","Fatima Al-Rashid")
            _premium = {"Penthouse","Honeymoon Suite","Seaside Suite","Moonlight Suite","Nature View Suite"}
            _hk_i = 0
            for _ri, _rm in enumerate(_occ):
                if _rm.type in _premium:
                    _pri, _tt, _hkid, _hkn = "High", "Deep Clean", *_sup
                    _cl = {"linens_changed":False,"bathroom_deep_cleaned":False,"trash_emptied":False,
                           "amenities_restocked":False,"minibar_checked":False,"vacuumed":False,"windows_cleaned":False}
                elif _rm.type == "Suite":
                    _pri, _tt = "High", "Stayover"
                    _hkid, _hkn = _hk_list[_hk_i % len(_hk_list)]; _hk_i += 1
                    _cl = {"linens_refreshed":False,"bathroom_cleaned":False,"trash_emptied":False,
                           "amenities_restocked":False,"vacuumed":False}
                elif _rm.type == "Deluxe":
                    _pri, _tt = "Medium", "Stayover"
                    _hkid, _hkn = _hk_list[_hk_i % len(_hk_list)]; _hk_i += 1
                    _cl = {"linens_refreshed":False,"bathroom_cleaned":False,"trash_emptied":False,
                           "amenities_restocked":False,"vacuumed":False}
                else:
                    _pri, _tt = "Low", "Stayover"
                    _hkid, _hkn = _hk_list[_hk_i % len(_hk_list)]; _hk_i += 1
                    _cl = {"linens_refreshed":False,"bathroom_cleaned":False,"trash_emptied":False,
                           "amenities_restocked":False,"vacuumed":False}
                _stat = "In Progress" if _rnd_hk.random() < 0.25 else "Pending"
                _sat = None
                if _stat == "In Progress":
                    for _k in list(_cl)[:_rnd_hk.randint(1, max(1, len(_cl)-1))]:
                        _cl[_k] = True
                    _n = time_engine.now()
                    _sat = _n.replace(hour=max(8, _n.hour-1), minute=_rnd_hk.randint(0, 59),
                                      second=0, microsecond=0).isoformat()
                db.add(HousekeepingTask(
                    id=f"HKT-{today_str.replace('-','')}-{_ri+1:03d}",
                    room_id=_rm.id, room_number=_rm.number,
                    assigned_to=_hkid, housekeeper_name=_hkn,
                    shift_date=today_str, priority=_pri, type=_tt,
                    status=_stat, checklist=_json_hk.dumps(_cl),
                    started_at=_sat, completed_at=None, notes=None,
                ))
            db.commit()
            print(f"[startup] Generated {len(_occ)} housekeeping tasks for {today_str}")
    await _get_orc()
    asyncio.create_task(_email_poll_loop())
    asyncio.create_task(_resume_loop())
    asyncio.create_task(_sim_auto_loop())
    asyncio.create_task(_walkin_auto_loop())
    asyncio.create_task(_checkout_auto_loop())
    yield


app = FastAPI(title=f"{HOTEL_NAME} -- Operations Assistant", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"],
                   allow_methods=["*"], allow_headers=["*"])
app.mount("/static", StaticFiles(directory="static", html=True), name="static")


@app.get("/")
async def root():
    return RedirectResponse(url="/static/index.html")


@app.get("/api/health")
async def health():
    return {"status": "ok", "hotel": HOTEL_NAME, "time": time_engine.status()}


# ── Time engine endpoints ──────────────────────────────────────────────────────

@app.get("/api/time/status")
async def time_status():
    """Return both clocks and the active mode."""
    return time_engine.status()


@app.post("/api/time/toggle")
async def time_toggle():
    """Flip between hotel world time and real world time. Persists across restarts."""
    return time_engine.toggle()


class SetModeBody(BaseModel):
    mode: str   # 'hotel' or 'real'

@app.post("/api/time/set")
async def time_set(body: SetModeBody):
    """Explicitly set time mode to 'hotel' or 'real'."""
    try:
        return time_engine.set_mode(body.mode)
    except ValueError as e:
        raise HTTPException(422, str(e))


# Legacy endpoint kept for v2 frontend compatibility
@app.get("/api/world-time")
async def world_time():
    status = time_engine.status()
    hw = time_engine.now()
    _months = ["January","February","March","April","May","June",
               "July","August","September","October","November","December"]
    status["hotel_month_year"] = f"{_months[hw.month - 1]} {hw.year}"
    return status

@app.get("/api/simulation/log")
async def simulation_log():
    return {"log": [], "events": []}


@app.get("/api/overview")
async def overview():
    """Aggregate endpoint: summary + running revenue + world-time + daily history in one round-trip."""
    from datetime import timedelta
    from sqlalchemy import desc as _desc

    with get_db() as db:
        rooms      = db.query(Room).all()
        total      = len(rooms)
        occupied   = sum(1 for r in rooms if r.status == "Occupied")
        clean      = sum(1 for r in rooms if r.status in ("Available", "Clean"))
        dirty      = sum(1 for r in rooms if r.status in ("Dirty", "Needs Cleaning"))
        in_prog    = sum(1 for r in rooms if r.status in ("In Progress", "Being Cleaned"))
        oos        = sum(1 for r in rooms if r.status in ("Maintenance", "Out of Order", "Out of Service"))
        checked_in_res = db.query(Reservation).filter(Reservation.status == "Checked In").all()
        checked_in = len(checked_in_res)

        srs      = db.query(ServiceRequest).filter(ServiceRequest.status != "Completed").all()
        open_sr  = sum(1 for s in srs if s.status == "Open")
        hi_sr    = sum(1 for s in srs if s.priority in ("High", "Urgent") and s.status == "Open")

        cmps     = db.query(Complaint).filter(Complaint.status.notin_(("Resolved", "Closed"))).all()
        open_cmp = sum(1 for c in cmps if c.status in ("Open", "In Progress"))
        crit_cmp = sum(1 for c in cmps if c.priority == "Critical")
        esc_cmp  = sum(1 for c in cmps if c.status == "Escalated")

        today_str = time_engine.now_iso()[:10]
        shifts    = db.query(Shift).filter(Shift.date == today_str).all()
        if not shifts:
            latest_shift = db.query(Shift).order_by(_desc(Shift.date)).first()
            if latest_shift:
                shifts = db.query(Shift).filter(Shift.date == latest_shift.date).all()
        sched        = len(shifts)
        active_sh    = sum(1 for s in shifts if s.status in ("Active", "On Shift", "On-Call"))
        absent_sh    = sum(1 for s in shifts if s.status == "Absent")
        completed_sh = sum(1 for s in shifts if s.status in ("Completed", "Clocked Out"))

        wos     = db.query(WorkOrder).filter(WorkOrder.status.notin_(("Resolved","Cancelled"))).all()
        pend_hk = db.query(HousekeepingTask).filter(HousekeepingTask.status == "Pending").count()
        open_wo = sum(1 for w in wos if w.status in ("Open","In Progress","Scheduled"))
        crit_wo = sum(1 for w in wos if w.priority == "Critical" and w.status in ("Open","In Progress"))

        alerts = []
        for c in cmps:
            if c.priority == "Critical" and c.status in ("Open","Escalated"):
                alerts.append({"type": "complaints", "severity": "critical",
                               "title": f"CRITICAL complaint – Room {c.room_number}: {c.category}",
                               "details": c.description[:120]})
        if absent_sh:
            absent_names = [s.employee_name for s in shifts if s.status == "Absent"][:5]
            alerts.append({"type": "staffing", "severity": "warning",
                           "title": f"{absent_sh} staff member(s) absent today",
                           "details": ", ".join(absent_names)})
        for w in wos:
            if w.priority == "Critical" and w.status in ("Open","In Progress"):
                alerts.append({"type": "maintenance", "severity": "critical",
                               "title": f"CRITICAL work order – Room {w.room_number}: {w.category}",
                               "details": (w.description or "")[:120]})

        summary_obj = {
            "alerts": alerts,
            "occupancy":        {"occupied_rooms": occupied, "total_rooms": total,
                                 "occupancy_pct": round(occupied / total * 100, 1) if total else 0},
            "service_requests": {"open": open_sr, "high_priority": hi_sr},
            "complaints":       {"open": open_cmp, "critical": crit_cmp, "escalated": esc_cmp},
            "staffing":         {"scheduled_today": sched, "active": active_sh, "absent": absent_sh, "completed": completed_sh},
            "housekeeping":     {"pending_tasks": pend_hk, "open_work_orders": open_wo,
                                 "critical_work_orders": crit_wo},
            "as_of": time_engine.now_iso(),
        }
        hw         = time_engine.now()
        today      = hw.date()
        yesterday  = (today - timedelta(days=1)).isoformat()

        # Yesterday's occupancy: reservations whose stay spanned yesterday
        yesterday_count = db.query(Reservation).filter(
            Reservation.check_in  <= yesterday,
            Reservation.check_out >  yesterday,
            Reservation.status.in_(["Checked In", "Checked Out"]),
        ).count()
        yesterday_occ_pct = round(yesterday_count / total * 100, 1) if total else 0

        metrics_obj = {
            "total_rooms": total, "occupied": occupied,
            "clean_available": clean, "dirty_pending_cleaning": dirty,
            "in_progress": in_prog, "out_of_service": oos,
            "occupancy_rate_pct": round(occupied / total * 100, 1) if total else 0,
            "yesterday_occupancy_pct": yesterday_occ_pct,
            "active_reservations": checked_in,
            "daily_revenue_estimate": int(sum(r.rate or 0 for r in checked_in_res)),
            "avg_daily_rate": round(sum(r.rate or 0 for r in checked_in_res) / len(checked_in_res), 0) if checked_in_res else 0,
        }

        week_start = today - timedelta(days=today.weekday())

        # Revenue from checked-out reservations (rate * nights, keyed by check_out date)
        co_res = db.query(Reservation).filter(
            Reservation.status == "Checked Out",
            Reservation.check_out != None,
        ).all()

        def _res_rev(res_list):
            return {
                "revenue":   round(sum((r.rate or 0) * (r.nights or 1) for r in res_list)),
                "checkouts": len(res_list),
            }

        months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
        running_obj = {
            "today":      today.isoformat(),
            "week_start": week_start.isoformat(),
            "month":      f"{months[today.month-1]} {today.year}",
            "daily":   _res_rev([r for r in co_res if (r.check_out or "")[:10] == today.isoformat()]),
            "weekly":  _res_rev([r for r in co_res if (r.check_out or "")[:10] >= week_start.isoformat()]),
            "monthly": _res_rev([r for r in co_res if (r.check_out or "")[:7] == today.isoformat()[:7]]),
        }

        days_map: dict = {}
        for r in co_res:
            if r.check_out:
                ds = r.check_out[:10]
                days_map[ds] = days_map.get(ds, 0) + (r.rate or 0) * (r.nights or 1)
        history_days = []
        for i in range(20, -1, -1):
            d  = today - timedelta(days=i)
            ds = d.isoformat()
            history_days.append({"date": ds, "label": d.strftime("%b %d"),
                                  "revenue": round(days_map.get(ds, 0)),
                                  "synthetic": ds not in days_map})

    _months = ["January","February","March","April","May","June",
               "July","August","September","October","November","December"]
    wt = time_engine.status()
    wt["hotel_month_year"] = f"{_months[hw.month - 1]} {hw.year}"

    return {
        "summary":       {"summary": summary_obj, "metrics": metrics_obj},
        "running":       running_obj,
        "world_time":    wt,
        "daily_history": {"days": history_days},
    }


# ── Summary ────────────────────────────────────────────────────────────────────
@app.get("/api/summary")
async def summary():
    with get_db() as db:
        rooms      = db.query(Room).all()
        total      = len(rooms)
        occupied   = sum(1 for r in rooms if r.status == "Occupied")
        clean      = sum(1 for r in rooms if r.status in ("Available", "Clean"))
        dirty      = sum(1 for r in rooms if r.status in ("Dirty", "Needs Cleaning"))
        in_prog    = sum(1 for r in rooms if r.status in ("In Progress", "Being Cleaned"))
        oos        = sum(1 for r in rooms if r.status in ("Maintenance", "Out of Order", "Out of Service"))
        checked_in_res = db.query(Reservation).filter(Reservation.status == "Checked In").all()
        checked_in = len(checked_in_res)

        srs        = db.query(ServiceRequest).filter(ServiceRequest.status != "Completed").all()
        open_sr    = sum(1 for s in srs if s.status == "Open")
        hi_sr      = sum(1 for s in srs if s.priority in ("High", "Urgent") and s.status == "Open")

        cmps       = db.query(Complaint).filter(Complaint.status.notin_(("Resolved", "Closed"))).all()
        open_cmp   = sum(1 for c in cmps if c.status in ("Open", "In Progress"))
        crit_cmp   = sum(1 for c in cmps if c.priority == "Critical")
        esc_cmp    = sum(1 for c in cmps if c.status == "Escalated")

        today_str  = time_engine.now_iso()[:10]
        shifts     = db.query(Shift).filter(Shift.date == today_str).all()
        # Fall back to the most recent shift date if today has no shifts (world-time drift)
        if not shifts:
            from sqlalchemy import desc as _desc
            latest_shift = db.query(Shift).order_by(_desc(Shift.date)).first()
            if latest_shift:
                shifts = db.query(Shift).filter(Shift.date == latest_shift.date).all()
        sched        = len(shifts)
        active_sh    = sum(1 for s in shifts if s.status == "Active")
        absent_sh    = sum(1 for s in shifts if s.status == "Absent")
        completed_sh = sum(1 for s in shifts if s.status == "Completed")

        wos        = db.query(WorkOrder).filter(WorkOrder.status.notin_(("Resolved","Cancelled"))).all()
        pend_hk    = db.query(HousekeepingTask).filter(HousekeepingTask.status == "Pending").count()
        open_wo    = sum(1 for w in wos if w.status in ("Open","In Progress","Scheduled"))
        crit_wo    = sum(1 for w in wos if w.priority == "Critical" and w.status in ("Open","In Progress"))

        # Build operational alerts
        alerts = []
        for c in cmps:
            if c.priority == "Critical" and c.status in ("Open","Escalated"):
                alerts.append({"type": "complaints", "severity": "critical",
                               "title": f"CRITICAL complaint – Room {c.room_number}: {c.category}",
                               "details": c.description[:120]})
        if absent_sh:
            absent_names = [s.employee_name for s in shifts if s.status == "Absent"][:5]
            alerts.append({"type": "staffing", "severity": "warning",
                           "title": f"{absent_sh} staff member(s) absent today",
                           "details": ", ".join(absent_names)})
        for w in wos:
            if w.priority == "Critical" and w.status in ("Open","In Progress"):
                alerts.append({"type": "maintenance", "severity": "critical",
                               "title": f"CRITICAL work order – Room {w.room_number}: {w.category}",
                               "details": (w.description or "")[:120]})

        summary_obj = {
            "alerts": alerts,
            "occupancy":        {"occupied_rooms": occupied, "total_rooms": total,
                                 "occupancy_pct": round(occupied / total * 100, 1) if total else 0},
            "service_requests": {"open": open_sr, "high_priority": hi_sr},
            "complaints":       {"open": open_cmp, "critical": crit_cmp, "escalated": esc_cmp},
            "staffing":         {"scheduled_today": sched, "active": active_sh, "absent": absent_sh, "completed": completed_sh},
            "housekeeping":     {"pending_tasks": pend_hk, "open_work_orders": open_wo,
                                 "critical_work_orders": crit_wo},
            "as_of": time_engine.now_iso(),
        }
        metrics_obj = {
            "total_rooms": total, "occupied": occupied,
            "clean_available": clean, "dirty_pending_cleaning": dirty,
            "in_progress": in_prog, "out_of_service": oos,
            "occupancy_rate_pct": round(occupied / total * 100, 1) if total else 0,
            "active_reservations": checked_in,
            "daily_revenue_estimate": int(sum(r.rate or 0 for r in checked_in_res)),
            "avg_daily_rate": round(sum(r.rate or 0 for r in checked_in_res) / len(checked_in_res), 0) if checked_in_res else 0,
        }
        return {"summary": summary_obj, "metrics": metrics_obj}


# ── Rooms ──────────────────────────────────────────────────────────────────────
@app.get("/api/rooms")
async def get_rooms(check_in: str = None, check_out: str = None):
    with get_db() as db:
        rooms = db.query(Room).order_by(Room.number).all()

        if check_in and check_out:
            # Find all room numbers with a non-cancelled reservation that overlaps [check_in, check_out)
            conflicting = set()
            overlapping = (
                db.query(Reservation.room_number)
                .filter(
                    Reservation.status.notin_(["Cancelled", "Checked Out"]),
                    Reservation.check_in  < check_out,
                    Reservation.check_out > check_in,
                )
                .all()
            )
            conflicting.update(r[0] for r in overlapping if r[0])

            # Also exclude rooms already allocated to another active block in the same window
            block_conflicts = (
                db.query(BlockAllocation.room_number)
                .join(RoomBlock, RoomBlock.id == BlockAllocation.block_id)
                .filter(
                    BlockAllocation.room_number.isnot(None),
                    BlockAllocation.status != "cancelled",
                    RoomBlock.status == "active",
                    RoomBlock.check_in  < check_out,
                    RoomBlock.check_out > check_in,
                )
                .all()
            )
            conflicting.update(r[0] for r in block_conflicts if r[0])

            rooms = [r for r in rooms if r.number not in conflicting]

        return {"rooms": [row_to_dict(r) for r in rooms]}

class RoomStatusUpdate(BaseModel):
    room_number: str
    status: str

@app.post("/api/mark-clean")
async def mark_clean(body: RoomStatusUpdate):
    with get_db() as db:
        room = db.query(Room).filter(Room.number == body.room_number).first()
        if not room:
            raise HTTPException(404, "Room not found")
        room.status       = "Available"
        room.last_cleaned = time_engine.now_iso()
        return {"success": True, "timestamp": time_engine.now_iso()}

@app.post("/api/mark-in-progress")
async def mark_in_progress(body: RoomStatusUpdate):
    with get_db() as db:
        room = db.query(Room).filter(Room.number == body.room_number).first()
        if not room:
            raise HTTPException(404, "Room not found")
        room.status = "Dirty"
        return {"success": True, "timestamp": time_engine.now_iso()}


# ── Reservations ───────────────────────────────────────────────────────────────
@app.get("/api/reservations")
async def get_reservations(status: str = "all"):
    with get_db() as db:
        q = db.query(Reservation)
        if status != "all":
            q = q.filter(Reservation.status == status)
        reservations = q.all()
        # Join guest names in one query
        guest_ids = list({r.guest_id for r in reservations})
        guests = {g.guest_id: g for g in db.query(Guest).filter(Guest.guest_id.in_(guest_ids)).all()}
        result = []
        for r in reservations:
            d = row_to_dict(r)
            g = guests.get(r.guest_id)
            d["guest_name"]  = g.guest_name  if g else ""
            d["guest_email"] = (g.guest_email or "") if g else ""
            d["rate"] = d.get("rate") or 0  # null-safe: toFixed(0) crashes on null
            result.append(d)
        return {"reservations": result}

class ReservationCreate(BaseModel):
    first_name:  str = ""
    last_name:   str = ""
    guest_name:  str = ""   # accepted directly if provided
    email:       str = ""
    guest_email: str = ""
    room_number: str
    check_in:    str
    check_out:   str
    adults:      int = 1
    rate:        float = 0
    source:      str = "Direct"
    loyalty_tier: str = ""
    rate_plan:   str = "Flexible"
    notes:       str = ""

@app.post("/api/reservations")
async def create_reservation(body: ReservationCreate):
    name = body.guest_name or f"{body.first_name} {body.last_name}".strip() or "Guest"
    email = body.guest_email or body.email or ""
    with get_db() as db:
        g_nums = []
        for (gid,) in db.query(Guest.guest_id).all():
            try: g_nums.append(int(gid.replace("G", "")))
            except: pass
        guest_id = f"G{str(max(g_nums, default=0)+1).zfill(3)}"

        r_nums = []
        for (rid,) in db.query(Reservation.id).all():
            try: r_nums.append(int(rid.replace("RES", "")))
            except: pass
        res_id = f"RES{str(max(r_nums, default=0)+1).zfill(3)}"

        ci = date.fromisoformat(body.check_in)
        co = date.fromisoformat(body.check_out)
        conflict = db.query(Reservation).filter(
            Reservation.room_number == body.room_number,
            Reservation.status != "Checked Out",
            Reservation.check_in  < body.check_out,
            Reservation.check_out > body.check_in,
        ).first()
        if conflict:
            raise HTTPException(409, f"Room {body.room_number} is already booked {conflict.check_in} → {conflict.check_out} (reservation {conflict.id})")
        db.add(Guest(guest_id=guest_id, guest_name=name,
                     guest_email=email, guest_type="Booked",
                     party_size=body.adults))
        db.add(Reservation(id=res_id, guest_id=guest_id,
                           room_number=body.room_number,
                           check_in=body.check_in, check_out=body.check_out,
                           status="Confirmed", source=body.source,
                           rate=body.rate, adults=body.adults,
                           loyalty_tier=body.loyalty_tier or None,
                           nights=(co - ci).days,
                           rate_plan=body.rate_plan or "Flexible"))
        try:
            db.add(ActivityLog(
                id=_uuid.uuid4().hex[:16],
                reservation_id=res_id,
                timestamp=time_engine.now_iso(),
                event_type="reservation_created",
                actor="Staff", actor_type="staff", channel="online",
                summary=f"Reservation {res_id} created for {name}, room {body.room_number}",
            ))
        except Exception:
            pass
        return {"success": True, "reservation_id": res_id, "guest_id": guest_id}


# ── Reservation Modification ───────────────────────────────────────────────────
class ReservationModify(BaseModel):
    check_in:    str = ""
    check_out:   str = ""
    room_number: str = ""
    rate:        float = 0
    adults:      int = 0
    rate_plan:   str = ""
    notes:       str = ""
    addons:      list = []

@app.put("/api/reservations/{reservation_id}")
async def modify_reservation(reservation_id: str, body: ReservationModify):
    with get_db() as db:
        res = db.query(Reservation).filter(Reservation.id == reservation_id).first()
        if not res:
            raise HTTPException(404, f"Reservation {reservation_id} not found")
        if res.status not in ("Confirmed", "Checked In"):
            raise HTTPException(400, f"Cannot modify reservation with status '{res.status}'")

        changes = {}

        if body.check_in and body.check_out and body.check_in != res.check_in:
            new_room = body.room_number or res.room_number
            conflict = db.query(Reservation).filter(
                Reservation.room_number == new_room,
                Reservation.id != reservation_id,
                Reservation.status.notin_(["Cancelled", "Checked Out", "No-Show"]),
                Reservation.check_in  < body.check_out,
                Reservation.check_out > body.check_in,
            ).first()
            if conflict:
                raise HTTPException(409, f"Room {new_room} already booked {conflict.check_in}→{conflict.check_out}")
            ci = date.fromisoformat(body.check_in)
            co = date.fromisoformat(body.check_out)
            changes["check_in"]  = (res.check_in, body.check_in)
            changes["check_out"] = (res.check_out, body.check_out)
            res.check_in  = body.check_in
            res.check_out = body.check_out
            res.nights    = (co - ci).days

        if body.room_number and body.room_number != res.room_number:
            changes["room_number"] = (res.room_number, body.room_number)
            res.room_number = body.room_number

        if body.rate and body.rate != res.rate:
            changes["rate"] = (res.rate, body.rate)
            res.rate = body.rate

        if body.adults and body.adults != res.adults:
            changes["adults"] = (res.adults, body.adults)
            res.adults = body.adults

        if body.rate_plan and body.rate_plan != res.rate_plan:
            changes["rate_plan"] = (res.rate_plan, body.rate_plan)
            res.rate_plan = body.rate_plan

        addon_records = []
        for a in (body.addons or []):
            db.add(AddOn(
                id=_uuid.uuid4().hex[:16],
                reservation_id=reservation_id,
                type=a.get("type", "other"),
                description=a.get("description", ""),
                price=float(a.get("price", 0)),
                status="requested",
                requested_at=time_engine.now_iso(),
            ))
            addon_records.append(a)

        if "check_in" in changes or "check_out" in changes or "room_number" in changes:
            msg = "Reservation {} modified: {}".format(
                reservation_id,
                "; ".join("{} {}→{}".format(k, v[0], v[1]) for k, v in changes.items()
                          if k in ("check_in", "check_out", "room_number"))
            )
            notif_type = "room_change" if "room_number" in changes else "date_change"
            for team in ("housekeeping", "front_desk"):
                db.add(OpsNotification(
                    id=_uuid.uuid4().hex[:16],
                    reservation_id=reservation_id,
                    type=notif_type,
                    target_team=team,
                    message=msg,
                    status="unread",
                    created_at=time_engine.now_iso(),
                ))

        for a in addon_records:
            db.add(OpsNotification(
                id=_uuid.uuid4().hex[:16],
                reservation_id=reservation_id,
                type="addon_request",
                target_team="concierge",
                message="Add-on requested for {}: {} — {}".format(
                    reservation_id, a.get("type", "other"), a.get("description", "")),
                status="unread",
                created_at=time_engine.now_iso(),
            ))

        db.add(ActivityLog(
            id=_uuid.uuid4().hex[:16],
            reservation_id=reservation_id,
            timestamp=time_engine.now_iso(),
            event_type="reservation_modified",
            actor="Staff", actor_type="staff", channel="online",
            summary="Reservation {} modified: {}".format(
                reservation_id, ", ".join(changes.keys()) or "add-ons"),
            details=json.dumps({
                "changes": {k: {"from": v[0], "to": v[1]} for k, v in changes.items()},
                "addons": addon_records,
            }),
        ))
        return {"success": True, "reservation_id": reservation_id,
                "changes": list(changes.keys()), "addons_added": len(addon_records)}


# ── Add-ons ────────────────────────────────────────────────────────────────────
@app.get("/api/addons")
async def get_addons(reservation_id: str = None):
    with get_db() as db:
        q = db.query(AddOn)
        if reservation_id:
            q = q.filter(AddOn.reservation_id == reservation_id)
        return {"addons": [row_to_dict(a) for a in q.order_by(AddOn.requested_at.desc()).all()]}


# ── Ops Notifications ──────────────────────────────────────────────────────────
@app.get("/api/ops-notifications")
async def get_ops_notifications(team: str = None, status: str = None):
    with get_db() as db:
        q = db.query(OpsNotification)
        if team:
            q = q.filter(OpsNotification.target_team == team)
        if status:
            q = q.filter(OpsNotification.status == status)
        return {"notifications": [row_to_dict(n) for n in q.order_by(OpsNotification.created_at.desc()).all()]}

@app.put("/api/ops-notifications/{notif_id}")
async def update_ops_notification(notif_id: str, body: dict):
    with get_db() as db:
        n = db.query(OpsNotification).filter(OpsNotification.id == notif_id).first()
        if not n:
            raise HTTPException(404, "Notification not found")
        if "status" in body:
            n.status = body["status"]
        if body.get("status") == "actioned":
            n.resolved_at = time_engine.now_iso()
        return {"success": True}


# ── No-Shows ───────────────────────────────────────────────────────────────────
@app.get("/api/no-shows")
async def get_no_shows():
    with get_db() as db:
        return {"no_shows": [row_to_dict(n) for n in
                db.query(NoShow).order_by(NoShow.no_show_date.desc()).all()]}

@app.post("/api/reservations/check-no-shows")
async def check_no_shows_endpoint():
    today = time_engine.now_iso()[:10]
    flagged = []
    with get_db() as db:
        overdue = db.query(Reservation).filter(
            Reservation.status == "Confirmed",
            Reservation.check_in < today,
        ).all()
        for res in overdue:
            guest = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
            guest_name = guest.guest_name if guest else "Guest"
            room_obj = db.query(Room).filter(Room.id == res.room_id).first() if res.room_id else None
            room_type = room_obj.type if room_obj else None
            revenue = round(res.rate * res.nights, 2)
            db.add(NoShow(
                id=_uuid.uuid4().hex[:16],
                reservation_id=res.id,
                guest_name=guest_name,
                room_number=res.room_number,
                room_type=room_type,
                check_in_date=res.check_in,
                nights=res.nights,
                revenue_lost=revenue,
                penalty_charged=revenue,
                no_show_date=today,
            ))
            res.status = "No-Show"
            for team in ("front_desk", "housekeeping"):
                msg = ("No-show: {}, room {}, was due {}. Room released.".format(
                    guest_name, res.room_number, res.check_in) if team == "front_desk"
                    else "Room {} released — no-show. Mark as vacant/clean.".format(res.room_number))
                db.add(OpsNotification(
                    id=_uuid.uuid4().hex[:16],
                    reservation_id=res.id,
                    type="no_show",
                    target_team=team,
                    message=msg,
                    status="unread",
                    created_at=time_engine.now_iso(),
                ))
            db.add(ActivityLog(
                id=_uuid.uuid4().hex[:16],
                reservation_id=res.id,
                timestamp=time_engine.now_iso(),
                event_type="cancelled",
                actor="System", actor_type="system", channel="internal",
                summary="Reservation {} marked No-Show ({}, room {})".format(
                    res.id, guest_name, res.room_number),
            ))
            flagged.append(res.id)
    return {"flagged": len(flagged), "reservation_ids": flagged}


# ── Room Blocks ────────────────────────────────────────────────────────────────
class RoomBlockCreate(BaseModel):
    block_name:      str
    group_name:      str = ""
    room_type:       str = ""
    total_rooms:     int = 1
    check_in:        str
    check_out:       str
    contracted_rate: float = 0
    source:          str = "Direct"
    contact_name:    str = ""
    contact_email:   str = ""
    notes:           str = ""

@app.get("/api/room-blocks")
async def get_room_blocks(status: str = "all"):
    with get_db() as db:
        q = db.query(RoomBlock)
        if status != "all":
            q = q.filter(RoomBlock.status == status)
        return {"blocks": [row_to_dict(b) for b in q.order_by(RoomBlock.check_in).all()]}

@app.post("/api/room-blocks")
async def create_room_block(body: RoomBlockCreate):
    with get_db() as db:
        block = RoomBlock(
            id="BLK{}".format(_uuid.uuid4().hex[:6].upper()),
            block_name=body.block_name,
            group_name=body.group_name or None,
            room_type=body.room_type or None,
            total_rooms=body.total_rooms,
            allocated_rooms=0,
            check_in=body.check_in,
            check_out=body.check_out,
            contracted_rate=body.contracted_rate,
            source=body.source,
            status="active",
            contact_name=body.contact_name or None,
            contact_email=body.contact_email or None,
            notes=body.notes or None,
            created_at=time_engine.now_iso(),
        )
        db.add(block)
        db.flush()
        return {"success": True, "block_id": block.id}

@app.get("/api/room-blocks/{block_id}")
async def get_room_block(block_id: str):
    with get_db() as db:
        b = db.query(RoomBlock).filter(RoomBlock.id == block_id).first()
        if not b:
            raise HTTPException(404, "Block not found")
        allocations = db.query(BlockAllocation).filter(BlockAllocation.block_id == block_id).all()
        return {**row_to_dict(b), "allocations": [row_to_dict(a) for a in allocations]}

@app.post("/api/room-blocks/{block_id}/allocate")
async def allocate_block_room(block_id: str, body: dict):
    with get_db() as db:
        block = db.query(RoomBlock).filter(RoomBlock.id == block_id).first()
        if not block:
            raise HTTPException(404, "Block not found")
        if (block.allocated_rooms or 0) >= block.total_rooms:
            raise HTTPException(400, "Block {} is fully allocated ({}/{})".format(
                block_id, block.total_rooms, block.total_rooms))

        guest_name    = body.get("guest_name")
        room_number   = body.get("room_number")
        reservation_id = body.get("reservation_id")
        now           = time_engine.now_iso()

        alloc = BlockAllocation(
            id=_uuid.uuid4().hex[:16],
            block_id=block_id,
            reservation_id=reservation_id,
            room_number=room_number,
            guest_name=guest_name,
            status="confirmed" if reservation_id else "held",
            allocated_at=now,
        )
        db.add(alloc)
        block.allocated_rooms = (block.allocated_rooms or 0) + 1

        # 1. Mark the physical room as Occupied if a room number was supplied
        if room_number:
            room = db.query(Room).filter(Room.number == room_number).first()
            if room:
                room.status        = "Occupied"
                room.current_guest = guest_name

        # 2. Link back to reservation if one was provided
        if reservation_id:
            res = db.query(Reservation).filter(Reservation.id == reservation_id).first()
            if res and not res.room_number and room_number:
                res.room_number = room_number

        # 3. Log the allocation to the activity feed
        db.add(ActivityLog(
            id=_uuid.uuid4().hex[:16],
            reservation_id=reservation_id,
            timestamp=now,
            event_type="agent_action",
            actor="Staff",
            actor_type="staff",
            channel="internal",
            summary="Room {} allocated to {} under block '{}'{}".format(
                room_number or "TBD",
                guest_name or "Guest",
                block.block_name,
                " (linked to {})".format(reservation_id) if reservation_id else "",
            ),
            details=json.dumps({
                "block_id": block_id,
                "allocation_id": alloc.id,
                "room_number": room_number,
                "guest_name": guest_name,
                "reservation_id": reservation_id,
                "alloc_status": alloc.status,
            }),
        ))

        db.flush()
        return {"success": True, "allocation_id": alloc.id,
                "allocated": block.allocated_rooms,
                "remaining": block.total_rooms - block.allocated_rooms}

@app.put("/api/room-blocks/{block_id}")
async def update_room_block(block_id: str, body: dict):
    with get_db() as db:
        b = db.query(RoomBlock).filter(RoomBlock.id == block_id).first()
        if not b:
            raise HTTPException(404, "Block not found")
        for field in ("status", "notes", "contact_name", "contact_email",
                      "total_rooms", "contracted_rate"):
            if field in body:
                setattr(b, field, body[field])
        return {"success": True}


# ── Guests ─────────────────────────────────────────────────────────────────────
@app.get("/api/guests")
async def get_guests():
    with get_db() as db:
        return {"guests": [row_to_dict(g) for g in db.query(Guest).all()]}


# ── Check-in / Check-out ───────────────────────────────────────────────────────
class CheckInOut(BaseModel):
    reservation_id: str = ""
    room_number: str = ""
    # Walk-in fields (all optional)
    first_name: str = ""
    last_name: str = ""
    email: str = ""
    check_in: str = ""
    check_out: str = ""
    nights: int = 1
    party_size: int = 1
    booking_type: str = "walk_in"
    rate: float = 0.0
    notes: str = ""

@app.post("/api/checkin")
async def checkin(body: CheckInOut):
    with get_db() as db:
        # ── Walk-in path: no existing reservation ──
        if not body.reservation_id:
            name = f"{body.first_name} {body.last_name}".strip() or "Guest"
            email_addr = body.email or ""
            g_nums = []
            for (gid,) in db.query(Guest.guest_id).all():
                try: g_nums.append(int(str(gid).replace("G", "")))
                except: pass
            guest_id = f"G{str(max(g_nums, default=0) + 1).zfill(3)}"
            r_nums = []
            for (rid,) in db.query(Reservation.id).all():
                try: r_nums.append(int(str(rid).replace("RES", "")))
                except: pass
            res_id = f"RES{str(max(r_nums, default=0) + 1).zfill(3)}"
            ci = body.check_in or time_engine.now().date().isoformat()
            co = body.check_out or ci
            try:
                from datetime import date as _d2
                n = (_d2.fromisoformat(co) - _d2.fromisoformat(ci)).days
                nights_val = n if n > 0 else body.nights
            except Exception:
                nights_val = body.nights
            conflict = db.query(Reservation).filter(
                Reservation.room_number == body.room_number,
                Reservation.status != "Checked Out",
                Reservation.check_in  < co,
                Reservation.check_out > ci,
            ).first()
            if conflict:
                raise HTTPException(409, f"Room {body.room_number} is already booked {conflict.check_in} → {conflict.check_out} (reservation {conflict.id})")
            db.add(Guest(guest_id=guest_id, guest_name=name,
                         guest_email=email_addr, guest_type="Walk-In",
                         party_size=body.party_size))
            db.add(Reservation(id=res_id, guest_id=guest_id,
                               room_id=f"R{body.room_number}",
                               room_number=body.room_number,
                               check_in=ci, check_out=co,
                               status="Checked In", source="Walk-In",
                               rate=body.rate, adults=body.party_size,
                               nights=nights_val, booking_type="walk_in"))
            room = db.query(Room).filter(Room.number == body.room_number).first()
            if room:
                room.status = "Occupied"
                room.current_guest = name
            try:
                db.add(ActivityLog(
                    id=_uuid.uuid4().hex[:16],
                    reservation_id=res_id,
                    timestamp=time_engine.now_iso(),
                    event_type="checked_in",
                    actor="Staff", actor_type="staff", channel="walk_in",
                    summary=f"Walk-in guest {name} checked in to room {body.room_number}",
                ))
            except Exception:
                pass
            return {
                "success": True,
                "timestamp": time_engine.now_iso(),
                "reservation": {
                    "id": res_id, "guest_name": name, "guest_email": email_addr,
                    "room_number": body.room_number, "check_in": ci, "check_out": co,
                    "nights": nights_val, "rate": body.rate, "booking_type": "walk_in",
                },
            }
        # ── Existing reservation path ──
        res = db.query(Reservation).filter(Reservation.id == body.reservation_id).first()
        if not res:
            raise HTTPException(404, "Reservation not found")
        res.status = "Checked In"
        if body.room_number:
            res.room_number = body.room_number
        room = db.query(Room).filter(Room.number == res.room_number).first()
        if room:
            room.status = "Occupied"
            room.current_guest = res.guest_id
        guest = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
        guest_name = guest.guest_name if guest else ""
        try:
            db.add(ActivityLog(
                id=_uuid.uuid4().hex[:16],
                reservation_id=res.id,
                timestamp=time_engine.now_iso(),
                event_type="checked_in",
                actor="Staff", actor_type="staff", channel="walk_in",
                summary=f"Guest {guest_name} checked in to room {res.room_number}",
            ))
        except Exception:
            pass
        return {
            "success": True,
            "timestamp": time_engine.now_iso(),
            "reservation": {
                "id": res.id, "guest_name": guest_name,
                "room_number": res.room_number, "check_in": res.check_in,
                "check_out": res.check_out, "rate": res.rate or 0,
                "booking_type": res.booking_type or "booked",
            },
        }

@app.post("/api/checkout")
async def checkout(body: CheckInOut):
    with get_db() as db:
        res = db.query(Reservation).filter(Reservation.id == body.reservation_id).first()
        if not res:
            raise HTTPException(404, "Reservation not found")
        res.status = "Checked Out"
        room = db.query(Room).filter(Room.number == res.room_number).first()
        if room:
            room.status = "Dirty"
            room.current_guest = None
        try:
            guest = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
            gname = guest.guest_name if guest else res.guest_id
            db.add(ActivityLog(
                id=_uuid.uuid4().hex[:16],
                reservation_id=res.id,
                timestamp=time_engine.now_iso(),
                event_type="checked_out",
                actor="Staff", actor_type="staff", channel="walk_in",
                summary=f"Guest {gname} checked out from room {res.room_number}",
            ))
        except Exception:
            pass
        return {"success": True, "timestamp": time_engine.now_iso()}


# ── Service Requests ───────────────────────────────────────────────────────────
@app.get("/api/service-requests")
async def get_service_requests(status: str = "all", limit: int = 200, offset: int = 0):
    with get_db() as db:
        q = db.query(ServiceRequest)
        if status != "all":
            q = q.filter(ServiceRequest.status == status)
        q = q.order_by(ServiceRequest.created_at.desc())
        srs = [row_to_dict(r) for r in q.offset(offset).limit(limit).all()]
        return {"service_requests": srs, "requests": srs, "limit": limit, "offset": offset}

class SRCreate(BaseModel):
    room_number: str
    guest_name: str
    type: str
    description: str
    priority: str = "Medium"

@app.post("/api/service-requests")
async def create_service_request(body: SRCreate):
    with get_db() as db:
        nums = []
        for (r,) in db.query(ServiceRequest.id).all():
            try: nums.append(int(str(r).replace("SR", "")))
            except: pass
        sr_id    = f"SR{str(max(nums, default=0)+1).zfill(3)}"
        assigned = _auto_assign(body.type, db)
        db.add(ServiceRequest(
            id=sr_id, room_number=body.room_number, guest_name=body.guest_name,
            type=body.type, description=body.description, priority=body.priority,
            status="Open", assigned_to=assigned,
            created_at=time_engine.now_iso(), sla_minutes=30,
        ))
        return {"success": True, "id": sr_id,
                "created_at": time_engine.now_iso()}

class SRPatch(BaseModel):
    status: str

@app.patch("/api/service-requests/{sr_id}")
async def update_service_request(sr_id: str, body: SRPatch):
    with get_db() as db:
        sr = db.query(ServiceRequest).filter(ServiceRequest.id == sr_id).first()
        if not sr:
            raise HTTPException(404, "Not found")
        sr.status = body.status
        if body.status == "Completed":
            sr.resolved_at = time_engine.now_iso()
        return {"success": True, "timestamp": time_engine.now_iso()}


# ── Complaints ────────────────────────────────────────────────────────────────
@app.get("/api/complaints")
async def get_complaints():
    with get_db() as db:
        cmps = db.query(Complaint).order_by(Complaint.created_at.desc()).all()
        return {"complaints": [row_to_dict(c) for c in cmps]}

class ComplaintPatch(BaseModel):
    status: str
    note: str | None = None

@app.patch("/api/complaints/{complaint_id}")
async def update_complaint(complaint_id: str, body: ComplaintPatch):
    with get_db() as db:
        c = db.query(Complaint).filter(Complaint.id == complaint_id).first()
        if not c:
            raise HTTPException(404, "Not found")
        c.status = body.status
        if body.status in ("Resolved", "Closed") and not c.resolved_at:
            c.resolved_at = time_engine.now_iso()
        db.commit()
        return {"success": True, "complaint": row_to_dict(c)}


# ── Employees & Shifts ─────────────────────────────────────────────────────────
@app.get("/api/employees")
async def get_employees():
    from fastapi.responses import JSONResponse as _JR
    with get_db() as db:
        data = {"employees": [row_to_dict(e) for e in db.query(Employee).all()]}
    return _JR(data, headers={"Cache-Control": "public, max-age=300"})

@app.get("/api/shifts")
async def get_shifts():
    from fastapi.responses import JSONResponse as _JR
    hw = time_engine.now()
    with get_db() as db:
        raw = db.query(Shift).order_by(Shift.date.desc(), Shift.start_time).all()
        shifts = []
        for s in raw:
            d = row_to_dict(s)
            # Compute clock_in_status from clock_in vs start_time
            if d.get("clock_in") and d.get("start_time"):
                try:
                    ci_h, ci_m = map(int, d["clock_in"].split(":"))
                    st_h, st_m = map(int, d["start_time"].split(":"))
                    ci_mins = ci_h * 60 + ci_m
                    st_mins = st_h * 60 + st_m
                    d["clock_in_status"] = "Late" if ci_mins > st_mins + 5 else "On Time"
                except Exception:
                    d["clock_in_status"] = None
            else:
                d["clock_in_status"] = None
            shifts.append(d)
        data = {
            "shifts": shifts,
            "date": hw.date().isoformat(),
            "hotel_time": hw.strftime("%H:%M"),
        }
    return _JR(data, headers={"Cache-Control": "public, max-age=60"})


# ── Housekeeping ───────────────────────────────────────────────────────────────
@app.get("/api/housekeeping")
async def get_housekeeping():
    with get_db() as db:
        tasks_list = [row_to_dict(t) for t in db.query(HousekeepingTask).all()]
        wos = db.query(WorkOrder).all()
        emp_map = {e.id: e.name for e in db.query(Employee).all()}
        wo_list = []
        for wo in wos:
            d = row_to_dict(wo)
            d["reported_by_name"] = emp_map.get(wo.reported_by, wo.reported_by)
            d["approver_name"] = emp_map.get(wo.approved_by, wo.approved_by)
            wo_list.append(d)
        # tasks is nested as {"tasks": [...]} so that both FrontDeskPage
        # (hkData.tasks?.tasks ?? hkData.tasks ?? []) and HousekeepingPage
        # (hkData.tasks?.tasks ?? []) can access the inner array correctly.
        return {"tasks": {"tasks": tasks_list}, "work_orders": wo_list}


# ── Work Orders ────────────────────────────────────────────────────────────────
from typing import Optional as _Opt

class UpdateWorkOrderRequest(BaseModel):
    action: str                        # "complete" | "cancel" | "set_schedule" | "submit_approval" | "schedule_and_approve"
    work_done: _Opt[str] = None
    cancellation_reason: _Opt[str] = None
    reschedule: bool = False
    scheduled_for: _Opt[str] = None        # ISO date; required for set_schedule; 14-21 days for cancel+reschedule
    estimated_duration_days: _Opt[int] = None  # 1-3 days; used for calendar block length
    approved_by: _Opt[str] = None      # employee ID; required for schedule_and_approve


class WorkOrderCreate(BaseModel):
    room_number: str
    category: str   # HVAC | Plumbing | Electrical | Furniture | General
    description: str
    priority: str = "Medium"   # Low | Medium | High | Critical
    reported_by: str = ""
    scheduled_for: _Opt[str] = None          # ISO date; if set → status=Scheduled, approval_status=Pending
    estimated_duration_days: _Opt[int] = None  # auto-computed from priority if omitted

class ApproveWorkOrderRequest(BaseModel):
    action: str        # "approve" | "reject"
    approved_by: str   # employee ID (Facilities Manager = E027)
    notes: _Opt[str] = None

@app.get("/api/work-orders")
async def list_work_orders(status: str = ""):
    with get_db() as db:
        q = db.query(WorkOrder)
        if status:
            # Accept comma-separated values, e.g. "Scheduled,In Progress"
            allowed = {s.strip() for s in status.split(",")}
            q = q.filter(WorkOrder.status.in_(allowed))
        wos = q.order_by(WorkOrder.created_at.desc()).all()
        employees = {e.id: e.name for e in db.query(Employee).all()}
        result = []
        for wo in wos:
            d = row_to_dict(wo)
            d["reported_by_name"] = employees.get(wo.reported_by, wo.reported_by)
            d["approver_name"]    = employees.get(wo.approved_by, wo.approved_by)
            result.append(d)
        return {"work_orders": result}

@app.post("/api/work-orders")
async def create_work_order_endpoint(body: WorkOrderCreate):
    hw = time_engine.now()
    with get_db() as db:
        nums = []
        for (r,) in db.query(WorkOrder.id).all():
            try: nums.append(int(str(r).replace("WO", "")))
            except: pass
        wo_id = f"WO{str(max(nums, default=0)+1).zfill(3)}"

        is_scheduled = bool(body.scheduled_for)
        # Auto-compute duration from priority: Low=1d, Medium=2d, High/Critical=3d
        if body.estimated_duration_days is not None:
            duration = max(1, min(3, body.estimated_duration_days))
        elif body.priority == "Low":
            duration = 1
        elif body.priority in ("High", "Critical"):
            duration = 3
        else:
            duration = 2
        end_date     = None
        if body.scheduled_for:
            from datetime import date as _d, timedelta
            try:
                end_date = (_d.fromisoformat(body.scheduled_for[:10]) + timedelta(days=duration)).isoformat()
            except ValueError:
                pass

        db.add(WorkOrder(
            id=wo_id, room_number=body.room_number, room_id=f"R{body.room_number}",
            category=body.category, description=body.description,
            priority=body.priority, status="Scheduled" if is_scheduled else "Open",
            reported_by=body.reported_by or None,
            approval_status="Pending" if is_scheduled else None,
            scheduled_for=body.scheduled_for,
            estimated_duration_days=duration,
            estimated_end_date=end_date,
            created_at=hw.isoformat(),
            photos=json.dumps([]), parts_used=json.dumps([]),
        ))
        return {"ok": True, "id": wo_id, "status": "Scheduled" if is_scheduled else "Open"}


@app.patch("/api/work-orders/{wo_id}")
async def update_work_order_endpoint(wo_id: str, body: UpdateWorkOrderRequest):
    hw = time_engine.now()
    with get_db() as db:
        wo = db.query(WorkOrder).filter(WorkOrder.id == wo_id).first()
        if not wo:
            raise HTTPException(404, "Work order not found")

        if body.action == "complete":
            wo.status     = "Resolved"
            wo.resolved_at = hw.isoformat()
            if body.work_done:
                wo.work_done = body.work_done
            # Cascade: clear room + close linked Maintenance SRs
            if wo.room_number:
                room = db.query(Room).filter(Room.number == wo.room_number).first()
                if room and room.status == "Maintenance":
                    room.status = "Dirty"
                for sr in db.query(ServiceRequest).filter(
                    ServiceRequest.room_number == wo.room_number,
                    ServiceRequest.type == "Maintenance",
                    ServiceRequest.status.notin_(("Completed","Cancelled")),
                ).all():
                    sr.status = "Completed"
                    sr.resolved_at = hw.isoformat()
            return {"ok": True, "id": wo_id, "status": "Resolved"}

        elif body.action == "cancel":
            wo.status       = "Cancelled"
            wo.cancelled_at = hw.isoformat()
            if body.cancellation_reason:
                wo.cancellation_reason = body.cancellation_reason
            # Cascade: clear room + cancel linked Maintenance SRs
            if wo.room_number:
                room = db.query(Room).filter(Room.number == wo.room_number).first()
                if room and room.status == "Maintenance":
                    room.status = "Dirty"
                for sr in db.query(ServiceRequest).filter(
                    ServiceRequest.room_number == wo.room_number,
                    ServiceRequest.type == "Maintenance",
                    ServiceRequest.status.notin_(("Completed","Cancelled")),
                ).all():
                    sr.status = "Cancelled"
                    sr.resolved_at = hw.isoformat()

            # Optional reschedule -- must be 14-21 hotel-world days from now
            new_wo_id = None
            if body.reschedule and body.scheduled_for:
                from datetime import datetime, timezone, timedelta
                scheduled_dt = datetime.fromisoformat(body.scheduled_for.replace("Z","+00:00"))
                if scheduled_dt.tzinfo is None:
                    scheduled_dt = scheduled_dt.replace(tzinfo=timezone.utc)
                min_dt = hw + timedelta(days=14)
                max_dt = hw + timedelta(days=21)
                if not (min_dt <= scheduled_dt <= max_dt):
                    raise HTTPException(400, "Scheduled date must be 2-3 hotel-world weeks from today.")
                nums = []
                for (r,) in db.query(WorkOrder.id).all():
                    try: nums.append(int(str(r).replace("WO","")))
                    except: pass
                new_wo_id = f"WO{str(max(nums, default=0)+1).zfill(3)}"
                db.add(WorkOrder(
                    id=new_wo_id, room_id=wo.room_id, room_number=wo.room_number,
                    reported_by=wo.reported_by, category=wo.category,
                    description=wo.description, priority=wo.priority,
                    status="Scheduled", approval_status="Pending",
                    scheduled_for=scheduled_dt.isoformat(),
                    rescheduled_from=wo_id, created_at=hw.isoformat(),
                    photos=json.dumps([]), parts_used=json.dumps([]),
                ))
            return {"ok": True, "id": wo_id, "status": "Cancelled",
                    **({"rescheduled_as": new_wo_id} if new_wo_id else {})}

        elif body.action == "set_schedule":
            # Set a maintenance date without yet submitting for approval.
            # Room stays in its current status; flip happens when scheduled date arrives.
            if not body.scheduled_for:
                raise HTTPException(400, "scheduled_for is required for set_schedule action")
            duration = body.estimated_duration_days or wo.estimated_duration_days or 2
            wo.scheduled_for           = body.scheduled_for
            wo.estimated_duration_days = duration
            if body.scheduled_for:
                from datetime import date as _d, timedelta
                try:
                    wo.estimated_end_date = (
                        _d.fromisoformat(body.scheduled_for[:10]) + timedelta(days=duration)
                    ).isoformat()
                except ValueError:
                    pass
            return {"ok": True, "id": wo_id, "action": "set_schedule",
                    "scheduled_for": body.scheduled_for}

        elif body.action == "submit_approval":
            # Promote to Scheduled + Pending approval. scheduled_for must already be set.
            if not (wo.scheduled_for or body.scheduled_for):
                raise HTTPException(400, "Work order must have a scheduled date before submitting for approval")
            if body.scheduled_for:
                wo.scheduled_for = body.scheduled_for
            wo.status          = "Scheduled"
            wo.approval_status = "Pending"
            return {"ok": True, "id": wo_id, "action": "submit_approval", "status": "Scheduled"}

        elif body.action == "schedule_and_approve":
            # Front Desk: set schedule date + approve in one step.
            if not body.scheduled_for:
                raise HTTPException(400, "scheduled_for is required")
            if not body.approved_by:
                raise HTTPException(400, "approved_by (employee ID) is required")
            from datetime import date as _d, timedelta
            scheduled_date = body.scheduled_for[:10]
            # Auto-compute duration from priority if not provided
            if body.estimated_duration_days is not None:
                duration = max(1, min(3, body.estimated_duration_days))
            elif (wo.priority or "Medium") == "Low":
                duration = 1
            elif (wo.priority or "Medium") in ("High", "Critical"):
                duration = 3
            else:
                duration = 2
            end_date = (_d.fromisoformat(scheduled_date) + timedelta(days=duration)).isoformat()
            wo.scheduled_for           = scheduled_date
            wo.estimated_duration_days = duration
            wo.estimated_end_date      = end_date
            wo.status                  = "Scheduled"
            wo.approval_status         = "Approved"
            wo.approved_by             = body.approved_by
            wo.approved_at             = hw.isoformat()
            # Immediately set room to Maintenance if scheduled for today or earlier
            today_str = hw.date().isoformat()
            conflict = None
            if wo.room_number:
                room = db.query(Room).filter(Room.number == wo.room_number).first()
                if scheduled_date <= today_str:
                    if room:
                        room.status = "Maintenance"
                else:
                    # Conflict check: active reservation on scheduled date
                    res = db.query(Reservation).filter(
                        Reservation.room_id == (room.id if room else f"R{wo.room_number}"),
                        Reservation.check_in  <= scheduled_date,
                        Reservation.check_out >  scheduled_date,
                        Reservation.status.in_(["Confirmed", "Checked In"]),
                    ).first()
                    if res:
                        guest = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
                        conflict = {
                            "has_conflict": True,
                            "guest_name": guest.guest_name if guest else res.guest_id,
                            "check_in": res.check_in,
                            "check_out": res.check_out,
                        }
            db.commit()
            employees_map = {e.id: e.name for e in db.query(Employee).all()}
            return {
                "ok": True, "id": wo_id, "status": "Scheduled",
                "approval_status": "Approved",
                "scheduled_for": scheduled_date,
                "estimated_end_date": end_date,
                "duration_days": duration,
                "approver": employees_map.get(body.approved_by, body.approved_by),
                "conflict": conflict,
            }

        raise HTTPException(400, f"Unknown action: {body.action}")

@app.post("/api/work-orders/{wo_id}/approval")
async def approve_work_order(wo_id: str, body: ApproveWorkOrderRequest):
    hw = time_engine.now()
    with get_db() as db:
        wo = db.query(WorkOrder).filter(WorkOrder.id == wo_id).first()
        if not wo:
            raise HTTPException(404, "Work order not found")
        if wo.status != "Scheduled":
            raise HTTPException(400, "Approval only applies to Scheduled work orders.")
        if body.action == "approve":
            wo.approval_status = "Approved"
        elif body.action == "reject":
            wo.approval_status = "Rejected"
        else:
            raise HTTPException(400, f"Unknown action: {body.action}")
        wo.approved_by = body.approved_by
        wo.approved_at = hw.isoformat()
        employees = {e.id: e.name for e in db.query(Employee).all()}
        return {"ok": True, "id": wo_id, "approval_status": wo.approval_status,
                "approver": employees.get(body.approved_by, body.approved_by)}


# ── Concierge activities ───────────────────────────────────────────────────────
@app.get("/api/concierge-activities")
async def get_concierge():
    with get_db() as db:
        acts = db.query(ConciergeActivity).order_by(ConciergeActivity.date.desc()).all()
        return {"activities": [row_to_dict(a) for a in acts]}

class ActivityCreate(BaseModel):
    room_number: str
    guest_name: str
    activity_type: str
    date: str
    time: str = ""
    details: str = ""
    activity_price: float = 0
    payment_method: str = "charge_to_bill"

@app.post("/api/concierge-activities")
async def create_activity(body: ActivityCreate):
    with get_db() as db:
        nums = []
        for (r,) in db.query(ConciergeActivity.id).all():
            try: nums.append(int(str(r).replace("CA", "")))
            except: pass
        ca_id = f"CA{str(max(nums, default=0)+1).zfill(3)}"
        db.add(ConciergeActivity(id=ca_id, **body.model_dump(), status="Requested"))
        return {"success": True, "id": ca_id, "created_at": time_engine.now_iso()}

class ActivityUpdate(BaseModel):
    status: str
    notes: str = ""

@app.put("/api/concierge-activities/{activity_id}")
async def update_activity(activity_id: str, body: ActivityUpdate):
    with get_db() as db:
        act = db.query(ConciergeActivity).filter(
            ConciergeActivity.id == activity_id).first()
        if not act:
            raise HTTPException(404, "Not found")
        act.status = body.status
        if body.notes:
            act.notes = body.notes
        return {"success": True, "timestamp": time_engine.now_iso()}


# ── Revenue ────────────────────────────────────────────────────────────────────
@app.get("/api/revenue/rates")
async def revenue_rates():
    with get_db() as db:
        from models import RatePlan
        return {"rate_plans": [row_to_dict(r) for r in db.query(RatePlan).all()]}

@app.get("/api/revenue/summary")
async def revenue_summary():
    with get_db() as db:
        channels = db.query(Channel).all()
        monthly_revenue = sum(c.monthly_revenue for c in channels)
        # Compute live occupancy metrics from rooms
        rooms = db.query(Room).all()
        total_rooms = len(rooms)
        occupied_rooms = [r for r in rooms if r.status == "Occupied"]
        occupancy_pct = round(len(occupied_rooms) / total_rooms * 100, 1) if total_rooms else 0
        # Compute ADR from active reservations with a rate
        today_iso = time_engine.now().date().isoformat()
        active_res = db.query(Reservation).filter(
            Reservation.status == "Checked In",
            Reservation.rate > 0
        ).all()
        today_adr = round(sum(r.rate for r in active_res) / len(active_res), 2) if active_res else 0
        today_revpar = round(today_adr * (occupancy_pct / 100), 2)
        # Open parity alerts
        open_alerts = db.query(ParityAlert).filter(ParityAlert.status == "open").count()
        # Cancellation revenue lost
        cancel_lost = db.query(Cancellation).all()
        total_cancel_lost = sum(c.revenue_lost for c in cancel_lost)
        # Monthly upsell revenue
        upsell_offers = db.query(UpsellOffer).all()
        monthly_upsell = sum(u.monthly_revenue for u in upsell_offers)
        return {
            "monthly_revenue": monthly_revenue,
            "monthly_bookings": sum(c.monthly_bookings for c in channels),
            "channel_count": len(channels),
            "as_of": time_engine.now_iso(),
            "today_revpar": today_revpar,
            "today_adr": today_adr,
            "today_occupancy_pct": occupancy_pct,
            "open_parity_alerts": open_alerts,
            "cancellation_revenue_lost": round(total_cancel_lost, 2),
            "monthly_upsell_revenue": round(monthly_upsell, 2),
        }

@app.get("/api/revenue/rates")
async def revenue_rates():
    with get_db() as db:
        return {"rate_plans": [row_to_dict(r) for r in db.query(RatePlan).all()]}

@app.get("/api/revenue/channels")
async def revenue_channels():
    with get_db() as db:
        return {"channels": [row_to_dict(c) for c in db.query(Channel).all()]}

@app.get("/api/revenue/parity-alerts")
async def parity_alerts():
    with get_db() as db:
        return {"alerts": [row_to_dict(a) for a in db.query(ParityAlert).all()]}

@app.get("/api/revenue/forecast")
async def forecast():
    with get_db() as db:
        today_str = time_engine.now_iso()[:10]
        fc = db.query(OccupancyForecast).filter(
            OccupancyForecast.date >= today_str
        ).order_by(OccupancyForecast.date).limit(30).all()
        rows = [row_to_dict(f) for f in fc]
        if rows:
            avg_occ = round(sum(r.get("predicted_occupancy_pct", 0) for r in rows) / len(rows), 1)
            avg_revpar = round(sum(r.get("predicted_revpar", 0) for r in rows) / len(rows), 2)
            high_demand = sum(1 for r in rows if (r.get("predicted_occupancy_pct") or 0) >= 85)
            low_demand = sum(1 for r in rows if (r.get("predicted_occupancy_pct") or 0) < 60)
            seven_day = sum(r.get("forecasted_total_revenue", 0) for r in rows[:7])
            thirty_day = sum(r.get("forecasted_total_revenue", 0) for r in rows)
            thirty_act = sum(r.get("forecasted_activity_revenue", 0) for r in rows)
            thirty_ups = sum(r.get("forecasted_upsell_revenue", 0) for r in rows)
            act_share = round(thirty_act / thirty_day * 100, 1) if thirty_day else 0
            best = max(rows, key=lambda r: r.get("forecasted_total_revenue", 0))
        else:
            avg_occ = avg_revpar = high_demand = low_demand = 0
            seven_day = thirty_day = thirty_act = thirty_ups = act_share = 0
            best = {}
        return {
            "forecast": rows,
            "avg_occupancy_pct": avg_occ,
            "avg_revpar": avg_revpar,
            "high_demand_dates": high_demand,
            "low_demand_dates": low_demand,
            "seven_day_total_revenue": round(seven_day, 2),
            "thirty_day_total_revenue": round(thirty_day, 2),
            "thirty_day_activity_revenue": round(thirty_act, 2),
            "thirty_day_upsell_revenue": round(thirty_ups, 2),
            "activity_revenue_share_pct": act_share,
            "best_day_date": best.get("date", ""),
            "best_day_total": round(best.get("forecasted_total_revenue", 0), 2),
        }

@app.get("/api/revenue/cancellations")
async def cancellations():
    with get_db() as db:
        cxls = db.query(Cancellation).all()
        rows = [row_to_dict(r) for r in cxls]
        total_lost = sum(c.revenue_lost for c in cxls)
        total_penalties = sum(c.penalty_charged for c in cxls)
        return {
            "cancellations": rows,
            "total_revenue_lost": round(total_lost, 2),
            "total_penalties_collected": round(total_penalties, 2),
        }

@app.get("/api/revenue/folios")
async def folios():
    with get_db() as db:
        fol_list = db.query(Folio).filter(Folio.status == "open").all()
        rows = [row_to_dict(f) for f in fol_list]
        total_balance = sum(f.balance_due for f in fol_list)
        open_disputes = sum(1 for r in rows if r.get("disputes"))
        return {
            "folios": rows,
            "total_balance_due": round(total_balance, 2),
            "open_disputes": open_disputes,
        }

@app.get("/api/revenue/history")
async def revenue_history():
    with get_db() as db:
        hist = db.query(RevenueHistory).order_by(RevenueHistory.month_iso).all()
        rows = [row_to_dict(r) for r in hist]
        total_6mo = sum(r.get("total_revenue", 0) for r in rows[-6:]) if rows else 0
        best_month = max(rows, key=lambda r: r.get("total_revenue", 0)).get("month", "") if rows else ""
        if len(rows) >= 2:
            prev = rows[-2].get("total_revenue") or 0
            curr = rows[-1].get("total_revenue") or 0
            mom_growth = round((curr - prev) / prev * 100, 1) if prev else 0
        else:
            mom_growth = 0
        return {
            "history": rows,
            "total_6_months": round(total_6mo, 2),
            "best_month": best_month,
            "mom_growth_pct": mom_growth,
        }

@app.get("/api/revenue/upsell")
async def upsell():
    with get_db() as db:
        offers = db.query(UpsellOffer).all()
        rows = [row_to_dict(r) for r in offers]
        total_monthly = sum(o.monthly_revenue for o in offers)
        # Weighted average acceptance rate
        total_sent = sum(o.total_sent_this_month for o in offers)
        total_accepted = sum(o.total_accepted_this_month for o in offers)
        overall_acceptance = round(total_accepted / total_sent * 100, 1) if total_sent else 0
        return {
            "offers": rows,
            "total_monthly_revenue": round(total_monthly, 2),
            "overall_acceptance_rate_pct": overall_acceptance,
        }

@app.get("/api/sales")
async def sales():
    with get_db() as db:
        sale_objs = db.query(Sale).order_by(Sale.sale_date.desc()).all()
        rows = [row_to_dict(r) for r in sale_objs]
        total_revenue = sum(s.total_charges for s in sale_objs)
        total_collected = sum(s.balance_collected or 0 for s in sale_objs)
        # Activity revenue: sum amounts from activity_charges JSON lists
        total_activity = 0
        for s in sale_objs:
            try:
                acts = json.loads(s.activity_charges) if s.activity_charges else []
                if isinstance(acts, list):
                    total_activity += sum(item.get("amount", 0) for item in acts if isinstance(item, dict))
            except Exception:
                pass
        count = len(sale_objs)
        avg_sale = round(total_revenue / count, 2) if count else 0
        return {
            "sales": rows,
            "total_revenue": round(total_revenue, 2),
            "total_collected": round(total_collected, 2),
            "total_activity_revenue": round(total_activity, 2),
            "avg_sale_value": avg_sale,
        }

@app.get("/api/revenue/running")
async def running_revenue():
    from datetime import timedelta
    hw       = time_engine.now()
    today    = hw.date()
    week_start = today - timedelta(days=today.weekday())
    with get_db() as db:
        sales = db.query(Sale).all()
        def _rev(sales_list):
            return {"revenue": round(sum(s.total_charges for s in sales_list)),
                    "checkouts": len(sales_list)}
        daily_sales   = [s for s in sales if s.sale_date and s.sale_date[:10] == today.isoformat()]
        weekly_sales  = [s for s in sales if s.sale_date and s.sale_date[:10] >= week_start.isoformat()]
        monthly_sales = [s for s in sales if s.sale_date and s.sale_date[:7] == today.isoformat()[:7]]
        months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
        return {
            "today":      today.isoformat(),
            "week_start": week_start.isoformat(),
            "month":      f"{months[today.month-1]} {today.year}",
            "daily":      _rev(daily_sales),
            "weekly":     _rev(weekly_sales),
            "monthly":    _rev(monthly_sales),
        }

@app.get("/api/revenue/daily-history")
async def daily_history():
    from datetime import timedelta
    hw    = time_engine.now()
    today = hw.date()
    with get_db() as db:
        sales = db.query(Sale).all()
        days_map: dict = {}
        for s in sales:
            if s.sale_date:
                d = s.sale_date[:10]
                days_map[d] = days_map.get(d, 0) + s.total_charges
        days = []
        for i in range(20, -1, -1):
            d = (today - timedelta(days=i))
            ds = d.isoformat()
            days.append({"date": ds, "label": d.strftime("%b %d"),
                         "revenue": round(days_map.get(ds, 0)),
                         "synthetic": ds not in days_map})
        return {"days": days}


# ── Auth ───────────────────────────────────────────────────────────────────────
from fastapi import Header as _Header

class LoginBody(BaseModel):
    username: str
    password: str

@app.post("/api/auth/login")
async def login(body: LoginBody):
    with get_db() as db:
        from models import AppUser
        user = db.query(AppUser).filter(AppUser.username == body.username, AppUser.is_active == True).first()
        if not user or not _verify_pw(body.password, user.password_hash):
            raise HTTPException(401, "Invalid username or password")
        token = _uuid.uuid4().hex
        _sessions[token] = user.id
        user.last_login = time_engine.now_iso()
        ents = json.loads(user.entitlements) if user.entitlements else None
        return {"token": token, "user": {"id": user.id, "username": user.username,
                "email": user.email, "role": user.role, "entitlements": ents}}

@app.post("/api/auth/logout")
async def logout(authorization: _Opt[str] = _Header(None)):
    if authorization and authorization.startswith("Bearer "):
        _sessions.pop(authorization[7:], None)
    return {"ok": True}

@app.get("/api/auth/me")
async def me(authorization: _Opt[str] = _Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Not authenticated")
    token = authorization[7:]
    user_id = _sessions.get(token)
    if not user_id:
        raise HTTPException(401, "Invalid session")
    with get_db() as db:
        from models import AppUser
        user = db.query(AppUser).filter(AppUser.id == user_id).first()
        if not user:
            raise HTTPException(401, "User not found")
        ents = json.loads(user.entitlements) if user.entitlements else None
        return {"id": user.id, "username": user.username, "email": user.email,
                "role": user.role, "entitlements": ents, "is_active": user.is_active}


# ── Admin: User Management ─────────────────────────────────────────────────────
class AppUserCreate(BaseModel):
    username: str
    password: str
    email: str = ""
    role: str = "viewer"          # admin | manager | viewer
    entitlements: _Opt[list] = None   # null = all pages; list of page IDs to restrict

class AppUserUpdate(BaseModel):
    email: _Opt[str] = None
    role: _Opt[str] = None
    entitlements: _Opt[list] = None
    is_active: _Opt[bool] = None
    password: _Opt[str] = None

def _admin_token(authorization: _Opt[str] = _Header(None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Not authenticated")
    token = authorization[7:]
    user_id = _sessions.get(token)
    if not user_id:
        raise HTTPException(401, "Invalid or expired session")
    return user_id

@app.get("/api/admin/users")
async def list_app_users(authorization: _Opt[str] = _Header(None)):
    user_id = _admin_token(authorization)
    with get_db() as db:
        from models import AppUser
        caller = db.query(AppUser).filter(AppUser.id == user_id).first()
        if not caller or caller.role != "admin":
            raise HTTPException(403, "Admin only")
        users = db.query(AppUser).order_by(AppUser.created_at).all()
        result = []
        for u in users:
            d = {"id": u.id, "username": u.username, "email": u.email,
                 "role": u.role, "is_active": u.is_active,
                 "entitlements": json.loads(u.entitlements) if u.entitlements else None,
                 "created_at": u.created_at, "last_login": u.last_login}
            result.append(d)
        return {"users": result}

@app.post("/api/admin/users")
async def create_app_user(body: AppUserCreate, authorization: _Opt[str] = _Header(None)):
    user_id = _admin_token(authorization)
    with get_db() as db:
        from models import AppUser
        caller = db.query(AppUser).filter(AppUser.id == user_id).first()
        if not caller or caller.role != "admin":
            raise HTTPException(403, "Admin only")
        existing = db.query(AppUser).filter(AppUser.username == body.username).first()
        if existing:
            raise HTTPException(400, f"Username '{body.username}' already exists")
        new_id = _uuid.uuid4().hex[:12]
        ents = json.dumps(body.entitlements) if body.entitlements is not None else None
        db.add(AppUser(
            id=new_id, username=body.username, email=body.email or None,
            password_hash=_hash_pw(body.password), role=body.role,
            entitlements=ents, is_active=True,
            created_at=time_engine.now_iso(),
        ))
        return {"ok": True, "id": new_id}

@app.patch("/api/admin/users/{target_id}")
async def update_app_user(target_id: str, body: AppUserUpdate, authorization: _Opt[str] = _Header(None)):
    user_id = _admin_token(authorization)
    with get_db() as db:
        from models import AppUser
        caller = db.query(AppUser).filter(AppUser.id == user_id).first()
        if not caller or caller.role != "admin":
            raise HTTPException(403, "Admin only")
        target = db.query(AppUser).filter(AppUser.id == target_id).first()
        if not target:
            raise HTTPException(404, "User not found")
        if body.email is not None:
            target.email = body.email
        if body.role is not None:
            target.role = body.role
        if body.entitlements is not None:
            target.entitlements = json.dumps(body.entitlements)
        if body.is_active is not None:
            target.is_active = body.is_active
        if body.password:
            target.password_hash = _hash_pw(body.password)
        return {"ok": True}

@app.delete("/api/admin/users/{target_id}")
async def delete_app_user(target_id: str, authorization: _Opt[str] = _Header(None)):
    user_id = _admin_token(authorization)
    with get_db() as db:
        from models import AppUser
        caller = db.query(AppUser).filter(AppUser.id == user_id).first()
        if not caller or caller.role != "admin":
            raise HTTPException(403, "Admin only")
        if target_id == user_id:
            raise HTTPException(400, "Cannot delete your own account")
        target = db.query(AppUser).filter(AppUser.id == target_id).first()
        if not target:
            raise HTTPException(404, "User not found")
        db.delete(target)
        return {"ok": True}


# ── Admin: App Settings ────────────────────────────────────────────────────────
from models import AppSetting as _AppSetting

_SETTING_KEYS = {
    "claude_api_key", "claude_model", "claude_system_prompt", "claude_max_tokens",
    "llm_provider", "ollama_base_url", "ollama_model",
    "groq_api_key", "groq_model",
    "mailtrap_api_token", "mailtrap_inbox_id", "mailtrap_smtp_user", "mailtrap_smtp_pass",
    "email_agent_enabled", "email_auto_approve_limit",
}

@app.get("/api/admin/settings")
async def get_settings(authorization: _Opt[str] = _Header(None)):
    _admin_token(authorization)
    with get_db() as db:
        rows = db.query(_AppSetting).all()
        d = {r.key: r.value for r in rows}
        # Mask sensitive API keys
        def _mask(k: str) -> str:
            return k[:8] + "••••••••" + k[-4:] if len(k) > 12 else "••••••••••••"
        if d.get("claude_api_key"):
            d["claude_api_key_masked"] = _mask(d["claude_api_key"])
            d["claude_api_key_set"] = True
        else:
            d["claude_api_key_set"] = False
        if d.get("groq_api_key"):
            d["groq_api_key_masked"] = _mask(d["groq_api_key"])
            d["groq_api_key_set"] = True
        else:
            d["groq_api_key_set"] = False
        d.setdefault("claude_model", "claude-sonnet-5")
        d.setdefault("claude_max_tokens", "1024")
        d.setdefault("claude_system_prompt", "")
        d.setdefault("groq_model", "llama-3.3-70b-versatile")
        # Never send raw keys to the frontend
        d.pop("claude_api_key", None)
        d.pop("groq_api_key", None)
        return d

class SettingsUpdate(BaseModel):
    claude_api_key: _Opt[str] = None
    claude_model: _Opt[str] = None
    claude_system_prompt: _Opt[str] = None
    claude_max_tokens: _Opt[str] = None
    llm_provider: _Opt[str] = None
    ollama_base_url: _Opt[str] = None
    ollama_model: _Opt[str] = None
    groq_api_key: _Opt[str] = None
    groq_model: _Opt[str] = None
    mailtrap_api_token: _Opt[str] = None
    mailtrap_inbox_id: _Opt[str] = None
    mailtrap_smtp_user: _Opt[str] = None
    mailtrap_smtp_pass: _Opt[str] = None
    email_agent_enabled: _Opt[str] = None
    email_auto_approve_limit: _Opt[str] = None

@app.patch("/api/admin/settings")
async def update_settings(body: SettingsUpdate, authorization: _Opt[str] = _Header(None)):
    _admin_token(authorization)
    with get_db() as db:
        now = time_engine.now_iso()
        updates = body.model_dump(exclude_none=True)
        for key, value in updates.items():
            if key not in _SETTING_KEYS:
                continue
            existing = db.query(_AppSetting).filter(_AppSetting.key == key).first()
            if existing:
                existing.value = value
                existing.updated_at = now
            else:
                db.add(_AppSetting(key=key, value=value, updated_at=now))
    return {"ok": True}

@app.post("/api/admin/settings/test")
async def test_claude_connection(authorization: _Opt[str] = _Header(None)):
    """Test the saved Claude API key by sending a minimal request."""
    _admin_token(authorization)
    with get_db() as db:
        key_row   = db.query(_AppSetting).filter(_AppSetting.key == "claude_api_key").first()
        model_row = db.query(_AppSetting).filter(_AppSetting.key == "claude_model").first()
    if not key_row or not key_row.value:
        raise HTTPException(400, "No API key configured")
    api_key = key_row.value
    model   = model_row.value if model_row else "claude-sonnet-5"
    try:
        import httpx
        headers = {"x-api-key": api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"}
        payload = {"model": model, "max_tokens": 32, "messages": [{"role": "user", "content": "Reply with just: ok"}]}
        r = httpx.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload, timeout=15)
        if r.status_code == 200:
            return {"ok": True, "model": model}
        else:
            d = r.json()
            raise HTTPException(400, d.get("error", {}).get("message", f"API returned {r.status_code}"))
    except httpx.TimeoutException:
        raise HTTPException(504, "Request timed out — check your network")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, str(e))


# ── Admin: Claude Chat ─────────────────────────────────────────────────────────
class ChatMessage(BaseModel):
    role: str
    content: str

class ChatBody(BaseModel):
    messages: list[ChatMessage]
    inject_context: bool = True

@app.post("/api/admin/chat")
async def admin_chat(body: ChatBody, authorization: _Opt[str] = _Header(None)):
    _admin_token(authorization)
    with get_db() as db:
        key_row    = db.query(_AppSetting).filter(_AppSetting.key == "claude_api_key").first()
        model_row  = db.query(_AppSetting).filter(_AppSetting.key == "claude_model").first()
        prompt_row = db.query(_AppSetting).filter(_AppSetting.key == "claude_system_prompt").first()
        tokens_row = db.query(_AppSetting).filter(_AppSetting.key == "claude_max_tokens").first()
    if not key_row or not key_row.value:
        raise HTTPException(400, "Claude API key not configured. Set it in Claude Settings first.")
    api_key    = key_row.value
    model      = model_row.value if model_row else "claude-sonnet-5"
    max_tokens = int(tokens_row.value) if tokens_row and tokens_row.value else 1024
    custom_sys = prompt_row.value if prompt_row and prompt_row.value else ""

    # Build system prompt with optional live context
    sys_parts = [
        "You are an AI assistant embedded in the admin panel of a hotel operations management system called 'Hotel Operations Assistant'.",
        "You help hotel administrators manage users, configure the system, and answer operational questions.",
        "Be concise and helpful. Use markdown for code blocks and lists when appropriate.",
    ]
    if custom_sys:
        sys_parts.append(custom_sys)

    if body.inject_context:
        try:
            with get_db() as db:
                from models import Room, Reservation, ServiceRequest, WorkOrder, Employee
                total_rooms = db.query(Room).count()
                occupied    = db.query(Room).filter(Room.status == "Occupied").count()
                open_srs    = db.query(ServiceRequest).filter(ServiceRequest.status == "Open").count()
                open_wos    = db.query(WorkOrder).filter(WorkOrder.status.in_(["Open","In Progress"])).count()
                checked_in  = db.query(Reservation).filter(Reservation.status == "Checked In").count()
                emp_count   = db.query(Employee).count()
                from models import AppUser as _AppUser
                user_count  = db.query(_AppUser).count()
            sys_parts.append(
                f"\n[Live system context — {time_engine.now_iso()[:16]} hotel time]\n"
                f"- Rooms: {occupied}/{total_rooms} occupied\n"
                f"- Guests currently checked in: {checked_in}\n"
                f"- Open service requests: {open_srs}\n"
                f"- Open/in-progress work orders: {open_wos}\n"
                f"- Employees on record: {emp_count}\n"
                f"- App users: {user_count}"
            )
        except Exception:
            pass

    system_prompt = "\n\n".join(sys_parts)

    try:
        import httpx
        headers = {"x-api-key": api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"}
        messages = [{"role": m.role, "content": m.content} for m in body.messages]
        payload  = {"model": model, "max_tokens": max_tokens, "system": system_prompt, "messages": messages}
        r = httpx.post("https://api.anthropic.com/v1/messages", headers=headers, json=payload, timeout=60)
        if r.status_code != 200:
            d = r.json()
            raise HTTPException(r.status_code, d.get("error", {}).get("message", "Claude API error"))
        d = r.json()
        return {
            "content": d["content"][0]["text"],
            "model":   d["model"],
            "usage":   d.get("usage", {}),
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(500, f"Chat error: {e}")


# ── WebSocket -- AI assistant ──────────────────────────────────────────────────
@app.websocket("/ws/{session_id}")
async def websocket_endpoint(ws: WebSocket, session_id: str):
    await ws.accept()
    orc = await _get_orc()
    try:
        while True:
            data    = await ws.receive_json()
            message = data.get("message", "")
            if not message:
                continue
            if orc is None:
                await ws.send_json({"type": "error",
                                    "content": "AI assistant not available."})
                continue
            try:
                async for event in orc.astream({"input": message},
                                               session_id=session_id):
                    await ws.send_json(event)
            except Exception as e:
                await ws.send_json({"type": "error", "content": str(e)})
    except WebSocketDisconnect:
        pass


# ── Activity Log ──────────────────────────────────────────────────────────────

@app.get("/api/activity")
async def get_activity(reservation_id: str = None, thread_id: str = None,
                       limit: int = 50, offset: int = 0):
    with get_db() as db:
        q = db.query(ActivityLog)
        if reservation_id:
            q = q.filter(ActivityLog.reservation_id == reservation_id)
        if thread_id:
            q = q.filter(ActivityLog.thread_id == thread_id)
        q = q.order_by(ActivityLog.timestamp.desc())
        total = q.count()
        items = q.offset(offset).limit(limit).all()
        result = []
        for item in items:
            d = row_to_dict(item)
            if d.get("details") and isinstance(d["details"], str):
                try:
                    d["details"] = json.loads(d["details"])
                except Exception:
                    pass
            result.append(d)
        return {"total": total, "items": result}


@app.post("/api/activity")
async def create_activity(body: dict):
    with get_db() as db:
        entry = ActivityLog(
            id=str(_uuid.uuid4().hex[:16]),
            reservation_id=body.get("reservation_id"),
            thread_id=body.get("thread_id"),
            timestamp=time_engine.now_iso(),
            event_type=body.get("event_type", "staff_note"),
            actor=body.get("actor", "Staff"),
            actor_type=body.get("actor_type", "staff"),
            channel=body.get("channel", "internal"),
            summary=body.get("summary", ""),
            details=json.dumps(body.get("details")) if body.get("details") else None,
        )
        db.add(entry)
        db.commit()
        return row_to_dict(entry)


# ── Email Threads ─────────────────────────────────────────────────────────────

@app.get("/api/email/threads")
async def get_email_threads(status: str = None, page: int = 1, per_page: int = 50, search: str = None):
    with get_db() as db:
        q = db.query(EmailThread)
        if status:
            q = q.filter(EmailThread.status == status)
        if search:
            like = f"%{search}%"
            q = q.filter(
                (EmailThread.guest_email.ilike(like)) |
                (EmailThread.subject.ilike(like)) |
                (EmailThread.guest_name.ilike(like))
            )
        q = q.order_by(EmailThread.last_message_at.desc())
        total = q.count()
        offset = (max(1, page) - 1) * per_page
        threads = q.offset(offset).limit(per_page).all()
        return {"threads": [row_to_dict(t) for t in threads], "total": total, "page": page, "per_page": per_page}


@app.get("/api/email/threads/{thread_id}")
async def get_email_thread(thread_id: str):
    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if not thread:
            raise HTTPException(404, "Thread not found")
        msgs = (db.query(EmailMessage)
                  .filter(EmailMessage.thread_id == thread_id)
                  .order_by(EmailMessage.sent_at)
                  .all())
        activity = (db.query(ActivityLog)
                      .filter(ActivityLog.thread_id == thread_id)
                      .order_by(ActivityLog.timestamp)
                      .all())
        return {
            "thread": row_to_dict(thread),
            "messages": [row_to_dict(m) for m in msgs],
            "activity": [row_to_dict(a) for a in activity],
        }


@app.patch("/api/email/threads/{thread_id}")
async def update_thread_status(thread_id: str, body: dict):
    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if not thread:
            raise HTTPException(404, "Thread not found")
        if "status" in body:
            thread.status = body["status"]
        if "reservation_id" in body:
            thread.reservation_id = body["reservation_id"]
        if "staff_owned" in body:
            thread.staff_owned = bool(body["staff_owned"])
        thread.updated_at = time_engine.now_iso()
        db.commit()
        return row_to_dict(thread)


@app.post("/api/email/threads/{thread_id}/reply")
async def staff_reply(thread_id: str, body: dict):
    """Staff sends a manual reply on a thread."""
    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if not thread:
            raise HTTPException(404, "Thread not found")
        cfg = {r.key: r.value for r in db.query(AppSetting).all()}
        smtp_user = cfg.get("mailtrap_smtp_user", "")
        smtp_pass = cfg.get("mailtrap_smtp_pass", "")
        reply_body = body.get("body", "")
        subject = body.get("subject", f"Re: {thread.subject or 'Your Inquiry'}")
        actor   = body.get("actor", "Staff")

        smtp_skipped = not (smtp_user and smtp_pass)
        sent_ok = smtp_skipped  # default true when no SMTP configured
        if not smtp_skipped:
            try:
                email_agent.send_reply(smtp_user, smtp_pass, thread.guest_email, subject, reply_body)
                sent_ok = True
            except Exception as e:
                sent_ok = False
                print(f"SMTP error: {e}")

        msg = EmailMessage(
            message_id=_uuid.uuid4().hex[:16],
            thread_id=thread_id,
            direction="outbound",
            from_address=email_agent.RESORT_EMAIL,
            to_address=thread.guest_email,
            subject=subject,
            body_text=reply_body,
            sent_at=time_engine.now_iso(),
            is_read=True,
        )
        db.add(msg)
        thread.message_count = (thread.message_count or 0) + 1
        thread.last_message_at = time_engine.now_iso()
        email_agent._log(db, thread_id=thread_id,
                         reservation_id=thread.reservation_id,
                         event_type="email_sent",
                         actor=actor, actor_type="staff", channel="email",
                         summary=f"Staff reply sent to {thread.guest_email}",
                         details={"sent_ok": sent_ok, "body_preview": reply_body[:200]})
        db.commit()
        return {"sent": sent_ok, "smtp_skipped": smtp_skipped}


@app.post("/api/email/threads/{thread_id}/handback")
async def thread_handback(thread_id: str):
    """Return thread to AI agent control."""
    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if not thread:
            raise HTTPException(404, "Thread not found")
        thread.staff_owned = False
        thread.updated_at = time_engine.now_iso()
        email_agent._log(db, thread_id=thread_id,
                         event_type="agent_action",
                         actor="Staff", actor_type="staff", channel="email",
                         summary="Thread returned to AI agent")
        db.commit()
    return {"status": "handed_back"}


@app.post("/api/email/threads/{thread_id}/simulate-reply")
async def simulate_guest_reply(thread_id: str):
    """Generate a guest follow-up message using the LLM for simulated threads."""
    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if not thread:
            raise HTTPException(404, "Thread not found")
        cfg = {r.key: r.value for r in db.query(AppSetting).all()}

    if not llm_client.is_configured(cfg):
        raise HTTPException(400, "LLM not configured")

    try:
        guest_text = await asyncio.to_thread(email_agent.generate_guest_followup, thread_id, cfg)
    except Exception as e:
        raise HTTPException(500, str(e))

    if not guest_text:
        raise HTTPException(500, "Guest LLM returned empty response")

    with get_db() as db:
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        subject = f"Re: {thread.subject or 'Your Inquiry'}"
        msg = EmailMessage(
            message_id=_uuid.uuid4().hex[:16],
            thread_id=thread_id,
            mailtrap_id=f"sim_guest_{_uuid.uuid4().hex[:10]}",
            direction="inbound",
            from_address=thread.guest_email,
            to_address=email_agent.RESORT_EMAIL,
            subject=subject,
            body_text=guest_text,
            sent_at=time_engine.now_iso(),
            is_read=False,
        )
        db.add(msg)
        thread.message_count = (thread.message_count or 0) + 1
        thread.last_message_at = time_engine.now_iso()
        thread.updated_at = time_engine.now_iso()
        email_agent._log(db, thread_id=thread_id,
                         event_type="email_received",
                         actor=thread.guest_email, actor_type="guest", channel="email",
                         summary="[SIM] Guest follow-up generated",
                         details={"body_preview": guest_text[:200]})
        db.commit()

    return {"status": "ok", "body_preview": guest_text[:200]}


@app.post("/api/email/simulate")
async def simulate_inbound(body: dict):
    """Dev endpoint: inject a fake inbound email for testing without real Mailtrap."""
    from email_agent import (
        _find_or_create_thread, _get_thread_history, _run_tool, _log,
        send_reply, TOOLS, SYSTEM_PROMPT, RESORT_EMAIL
    )

    fake_msg = {
        "id": f"sim_{_uuid.uuid4().hex[:8]}",
        "from_email": body.get("from_email", "guest@example.com"),
        "subject": body.get("subject", "Room Inquiry"),
        "created_at": time_engine.now_iso(),
        "is_read": False,
    }

    with get_db() as db:
        cfg_rows = db.query(AppSetting).all()
        cfg = {r.key: r.value for r in cfg_rows}

    api_token  = cfg.get("mailtrap_api_token", "sim")
    inbox_id   = cfg.get("mailtrap_inbox_id", "0")
    smtp_user  = cfg.get("mailtrap_smtp_user", "")
    smtp_pass  = cfg.get("mailtrap_smtp_pass", "")
    claude_key = cfg.get("claude_api_key", "")
    model      = cfg.get("claude_model", "claude-sonnet-4-5")

    body_text = body.get("body", "I would like to make a reservation.")

    with get_db() as db:
        mt_id = fake_msg["id"]
        from_addr = fake_msg["from_email"]
        subject = fake_msg["subject"]

        if db.query(EmailMessage).filter(EmailMessage.mailtrap_id == mt_id).first():
            return {"status": "already_processed"}

        thread = _find_or_create_thread(db, from_addr, subject)
        thread_id = thread.thread_id

        inbound = EmailMessage(
            message_id=_uuid.uuid4().hex[:16],
            thread_id=thread_id,
            mailtrap_id=mt_id,
            direction="inbound",
            from_address=from_addr,
            to_address=RESORT_EMAIL,
            subject=subject,
            body_text=body_text,
            sent_at=time_engine.now_iso(),
            is_read=False,
        )
        db.add(inbound)
        thread.message_count = (thread.message_count or 0) + 1
        thread.last_message_at = time_engine.now_iso()
        thread.updated_at = time_engine.now_iso()
        _log(db, thread_id=thread_id, event_type="email_received",
             actor=from_addr, actor_type="guest", channel="email",
             summary=f"Simulated email: {subject}",
             details={"from": from_addr, "subject": subject, "body_preview": body_text[:300]})
        db.commit()

        if not claude_key:
            return {"status": "saved", "thread_id": thread_id,
                    "note": "No Claude API key configured — email logged but not processed by agent"}

        history = _get_thread_history(db, thread_id)
        messages = []
        for m in history:
            role = "user" if m["direction"] == "inbound" else "assistant"
            messages.append({"role": role, "content": m["body_text"] or ""})
        if not messages or messages[-1]["role"] != "user":
            messages.append({"role": "user", "content": body_text})

    import anthropic as _anthropic
    client = _anthropic.Anthropic(api_key=claude_key)
    today  = time_engine.now_iso()[:10]
    system = SYSTEM_PROMPT.format(today=today)
    reply_text = None
    agent_actions = []

    for _ in range(5):
        response = client.messages.create(
            model=model, max_tokens=1024, system=system,
            tools=TOOLS, messages=messages,
        )
        text_parts = [b.text for b in response.content if b.type == "text"]
        tool_calls = [b for b in response.content if b.type == "tool_use"]
        if response.stop_reason == "end_turn" or not tool_calls:
            reply_text = " ".join(text_parts).strip()
            break
        messages.append({"role": "assistant", "content": response.content})
        tool_results = []
        with get_db() as db2:
            for tc in tool_calls:
                result = _run_tool(tc.name, tc.input, db2, thread_id)
                agent_actions.append({"tool": tc.name, "input": tc.input})
                tool_results.append({"type": "tool_result", "tool_use_id": tc.id, "content": result})
            db2.commit()
        messages.append({"role": "user", "content": tool_results})

    if not reply_text:
        reply_text = "Thank you for your message. Our team will be in touch shortly."

    with get_db() as db:
        _log(db, thread_id=thread_id, event_type="agent_action",
             actor="AI Agent", actor_type="agent", channel="email",
             summary="Agent processed simulated email",
             details={"actions": agent_actions, "reply_preview": reply_text[:200]})
        outbound = EmailMessage(
            message_id=_uuid.uuid4().hex[:16],
            thread_id=thread_id, direction="outbound",
            from_address=RESORT_EMAIL, to_address=from_addr,
            subject=f"Re: {subject}", body_text=reply_text,
            sent_at=time_engine.now_iso(), is_read=True,
        )
        db.add(outbound)
        thread2 = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if thread2:
            thread2.message_count = (thread2.message_count or 0) + 1
            thread2.status = "confirmed" if any(a.get("tool") == "create_reservation" for a in agent_actions) else thread2.status
        _log(db, thread_id=thread_id, event_type="email_sent",
             actor="AI Agent", actor_type="agent", channel="email",
             summary=f"Agent reply generated for {from_addr}",
             details={"reply_preview": reply_text[:200]})
        db.commit()

    return {"status": "processed", "thread_id": thread_id,
            "agent_actions": agent_actions, "reply_preview": reply_text[:300]}


# ── Email translation ─────────────────────────────────────────────────────────

@app.post("/api/email/translate")
async def translate_email(request: Request):
    """Detect language and translate email text to English using the configured LLM."""
    import json as _json_mod
    body = await request.json()
    text = (body.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "No text provided")

    with get_db() as db:
        cfg = {r.key: r.value for r in db.query(AppSetting).all()}

    if not llm_client.is_configured(cfg):
        raise HTTPException(400, "LLM not configured — set up Anthropic or Ollama in Admin → AI Settings")

    resp = llm_client.chat(
        messages=[{"role": "user", "content": f"Text to analyse:\n\n{text}"}],
        system="""Detect the language of the given text and translate it to English if it is not already in English.
Respond ONLY with a valid JSON object — no markdown, no explanation, nothing else:
{"language": "<detected language name in English>", "is_english": <true or false>, "translation": "<English translation, or original text if already English>"}""",
        max_tokens=1024,
        settings=cfg,
    )

    raw = (resp.get("text") or "").strip()
    try:
        start = raw.find("{")
        end   = raw.rfind("}") + 1
        parsed = _json_mod.loads(raw[start:end])
        return {
            "language":    parsed.get("language", "Unknown"),
            "is_english":  bool(parsed.get("is_english", True)),
            "translation": parsed.get("translation") or text,
        }
    except Exception:
        return {"language": "Unknown", "is_english": True, "translation": text}


# ── Simulator ──────────────────────────────────────────────────────────────────

@app.post("/api/simulator/run")
async def simulator_run(request: Request):
    """Trigger a single simulation run asynchronously."""
    try:
        body = await request.json()
    except Exception:
        body = {}
    # Fail fast — check LLM config before spawning background task
    with get_db() as db:
        cfg_check = {r.key: r.value for r in db.query(AppSetting).all()}
    if not llm_client.is_configured(cfg_check):
        provider = cfg_check.get("llm_provider", "anthropic")
        if provider == "ollama":
            raise HTTPException(400, "Ollama not reachable. Make sure Ollama is running at the configured URL.")
        if provider == "groq":
            raise HTTPException(400, "Groq API key not set. Go to Admin → AI Settings and add your Groq key.")
        raise HTTPException(400, "No LLM configured. Go to Admin → AI Settings and set up an API key.")
    archetype = (body.get("persona") or {}).get("archetype") if body.get("persona") else None
    async def _run():
        try:
            await asyncio.to_thread(guest_simulator.run_simulation, archetype)
        except Exception as e:
            print(f"[simulator_run] {e}")
    asyncio.create_task(_run())
    return {"status": "started", "message": "Simulation running in background"}


@app.get("/api/simulator/runs")
async def simulator_runs(limit: int = 20):
    with get_db() as db:
        runs = (db.query(SimulationRun)
                  .order_by(SimulationRun.started_at.desc())
                  .limit(limit).all())
        return {"runs": [row_to_dict(r) for r in runs]}


@app.get("/api/simulator/status")
async def simulator_status():
    cfg = {}
    with get_db() as db:
        for row in db.query(AppSetting).all():
            cfg[row.key] = row.value
        total = db.query(SimulationRun).count()
        running = db.query(SimulationRun).filter(SimulationRun.status == "running").count()
        completed = db.query(SimulationRun).filter(SimulationRun.status == "completed").count()
        outcomes = {}
        for run in db.query(SimulationRun).filter(SimulationRun.status == "completed").all():
            outcomes[run.outcome] = outcomes.get(run.outcome, 0) + 1
    return {
        "auto_run_active": guest_simulator.is_auto_run_active(),
        "auto_interval_seconds": int(cfg.get("sim_auto_interval_seconds", "120")),
        "total_runs": total,
        "running": running,
        "completed": completed,
        "outcomes": outcomes,
    }


@app.post("/api/simulator/auto")
async def simulator_auto(body: dict):
    """Enable/disable auto-run mode. Persists state to DB so it survives restarts."""
    enabled  = bool(body.get("enabled", False))
    interval = int(body.get("interval_seconds", 120))
    guest_simulator.set_auto_run(enabled)
    with get_db() as db:
        def _upsert(key: str, val: str):
            row = db.query(AppSetting).filter(AppSetting.key == key).first()
            if row:
                row.value = val
            else:
                db.add(AppSetting(key=key, value=val, updated_at=time_engine.now_iso()))
        _upsert("sim_auto_enabled", "true" if enabled else "false")
        _upsert("sim_auto_interval_seconds", str(interval))
        db.commit()
    return {"auto_run_active": enabled, "interval_seconds": interval}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app:app", host="0.0.0.0", port=8000, reload=True)
