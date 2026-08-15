"""
Email Booking Agent — polls Mailtrap sandbox, processes via LLM tool_use,
auto-confirms or holds for staff review, sends replies.
Supports Anthropic Claude and Ollama via llm_client.
"""
import json, random, re, smtplib, uuid
from datetime import datetime
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

import requests

import time_engine
import llm_client
from database import get_db
from models import (
    EmailThread, EmailMessage, ActivityLog,
    Reservation, Guest, Room, AppSetting, SimulationRun, Cancellation, row_to_dict,
    AddOn, OpsNotification, NoShow, RoomBlock, BlockAllocation,
)

MAILTRAP_API_BASE = "https://mailtrap.io/api/v1"
RESORT_EMAIL = "reservations@theresort.com"
RESORT_NAME  = "The Resort"

# ─── Config helpers ───────────────────────────────────────────────────────────

def _get_settings() -> dict:
    with get_db() as db:
        rows = db.query(AppSetting).all()
        return {r.key: r.value for r in rows}


def _detect_and_translate(text: str, cfg: dict) -> tuple[str | None, str | None]:
    """Return (english_translation, language_name) for non-English text, or (None, None) if English/undetectable."""
    if not text or not any(ord(c) > 127 for c in text):
        return None, None  # all-ASCII → assume English, no LLM call needed
    if not llm_client.is_configured(cfg):
        return None, None
    try:
        resp = llm_client.chat(
            messages=[{"role": "user", "content": f"Text:\n\n{text[:2000]}"}],
            system=(
                'Detect the language and translate to English if not already English.\n'
                'Reply with ONLY valid JSON, no markdown:\n'
                '{"language":"<name>","is_english":<true|false>,"translation":"<English text>"}'
            ),
            max_tokens=1024,
            settings=cfg,
        )
        raw = (resp.get("text") or "").strip()
        start, end = raw.find("{"), raw.rfind("}") + 1
        parsed = json.loads(raw[start:end])
        if parsed.get("is_english"):
            return None, None
        return parsed.get("translation") or None, parsed.get("language") or None
    except Exception:
        return None, None

def _log(db, *, reservation_id=None, thread_id=None, event_type,
         actor, actor_type, channel, summary, details=None):
    entry = ActivityLog(
        id=uuid.uuid4().hex[:16],
        reservation_id=reservation_id,
        thread_id=thread_id,
        timestamp=time_engine.now_iso(),
        event_type=event_type,
        actor=actor,
        actor_type=actor_type,
        channel=channel,
        summary=summary,
        details=json.dumps(details) if details else None,
    )
    db.add(entry)

# ─── Mailtrap API ──────────────────────────────────────────────────────────────

def _mt_headers(token: str) -> dict:
    return {"Api-Token": token}

def fetch_new_messages(api_token: str, inbox_id: str) -> list[dict]:
    """Fetch unread messages from Mailtrap inbox."""
    url = f"{MAILTRAP_API_BASE}/inboxes/{inbox_id}/messages"
    resp = requests.get(url, headers=_mt_headers(api_token), timeout=10)
    resp.raise_for_status()
    messages = resp.json()
    return [m for m in messages if not m.get("is_read", False)]

def get_message_body(api_token: str, inbox_id: str, message_id: int) -> str:
    """Fetch plain text body of a message."""
    url = f"{MAILTRAP_API_BASE}/inboxes/{inbox_id}/messages/{message_id}/body.txt"
    resp = requests.get(url, headers=_mt_headers(api_token), timeout=10)
    if resp.status_code == 200:
        return resp.text
    return ""

def mark_read(api_token: str, inbox_id: str, message_id: int):
    url = f"{MAILTRAP_API_BASE}/inboxes/{inbox_id}/messages/{message_id}"
    requests.patch(url, headers=_mt_headers(api_token), json={"message": {"is_read": True}}, timeout=10)

def send_reply(smtp_user: str, smtp_pass: str,
               to_address: str, subject: str, body: str,
               from_address: str = RESORT_EMAIL):
    """Send email via Mailtrap sandbox SMTP."""
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"]    = f"{RESORT_NAME} <{from_address}>"
    msg["To"]      = to_address
    msg.attach(MIMEText(body, "plain"))
    with smtplib.SMTP("sandbox.smtp.mailtrap.io", 587) as server:
        server.starttls()
        server.login(smtp_user, smtp_pass)
        server.send_message(msg)

# ─── Thread management ────────────────────────────────────────────────────────

def _find_or_create_thread(db, guest_email: str, subject: str,
                           reservation_id: str | None = None) -> EmailThread:
    thread = (db.query(EmailThread)
                .filter(EmailThread.guest_email == guest_email,
                        EmailThread.status.notin_(["closed", "cancelled"]))
                .order_by(EmailThread.created_at.desc())
                .first())
    if not thread:
        thread = EmailThread(
            thread_id=uuid.uuid4().hex[:16],
            guest_email=guest_email,
            subject=subject,
            status="open",
            created_at=time_engine.now_iso(),
            updated_at=time_engine.now_iso(),
            message_count=0,
            reservation_id=reservation_id,
        )
        db.add(thread)
        db.flush()
    return thread

def _get_thread_history(db, thread_id: str) -> list[dict]:
    msgs = (db.query(EmailMessage)
              .filter(EmailMessage.thread_id == thread_id)
              .order_by(EmailMessage.sent_at)
              .all())
    return [row_to_dict(m) for m in msgs]

# ─── Agent tools ──────────────────────────────────────────────────────────────

TOOLS = [
    {
        "name": "check_availability",
        "description": "Check room availability for given dates. Returns available rooms with type, view, and beds. Always call this before creating a reservation.",
        "input_schema": {
            "type": "object",
            "properties": {
                "check_in":    {"type": "string", "description": "ISO date YYYY-MM-DD"},
                "check_out":   {"type": "string", "description": "ISO date YYYY-MM-DD"},
                "preferences": {"type": "string", "description": "Optional free-text preferences e.g. 'ocean view', 'suite', 'pool view', 'deluxe'"},
                "adults":      {"type": "string", "description": "Number of guests as a number e.g. '2'"},
            },
            "required": ["check_in", "check_out"],
        },
    },
    {
        "name": "create_reservation",
        "description": "Create a confirmed reservation for the guest.",
        "input_schema": {
            "type": "object",
            "properties": {
                "guest_name":  {"type": "string"},
                "guest_email": {"type": "string"},
                "check_in":    {"type": "string"},
                "check_out":   {"type": "string"},
                "room_id":     {"type": "string", "description": "room.id from check_availability results"},
                "rate":        {"type": "string", "description": "Nightly rate as a number e.g. '219'"},
                "adults":      {"type": "string", "description": "Number of guests as a number e.g. '2'"},
                "notes":       {"type": "string", "description": "Special requests"},
            },
            "required": ["guest_name", "guest_email", "check_in", "check_out", "room_id", "rate"],
        },
    },
    {
        "name": "get_reservation",
        "description": "Look up an existing reservation by confirmation number or guest email.",
        "input_schema": {
            "type": "object",
            "properties": {
                "reservation_id": {"type": "string", "description": "Reservation ID / confirmation number"},
                "guest_email":    {"type": "string", "description": "Guest email address"},
            },
        },
    },
    {
        "name": "cancel_reservation",
        "description": (
            "Cancel a Confirmed reservation on behalf of the guest. "
            "Automatically applies the correct cancellation policy and computes the refund. "
            "Always call get_reservation first to confirm the booking exists before calling this."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "reservation_id": {"type": "string", "description": "Reservation ID to cancel"},
                "guest_email":    {"type": "string", "description": "Guest email — used as fallback if reservation_id is unknown"},
                "reason":         {"type": "string", "description": "Reason for cancellation as stated by the guest"},
            },
            "required": ["reason"],
        },
    },
    {
        "name": "modify_reservation",
        "description": (
            "Modify an existing Confirmed reservation: change dates, room, rate, or add add-on services. "
            "Always call get_reservation first to confirm the booking exists. "
            "Cascades notifications to Housekeeping and Front Desk for date/room changes, "
            "and to Concierge for add-on requests."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "reservation_id": {"type": "string", "description": "Reservation ID to modify"},
                "check_in":       {"type": "string", "description": "New check-in date YYYY-MM-DD (omit to keep current)"},
                "check_out":      {"type": "string", "description": "New check-out date YYYY-MM-DD (omit to keep current)"},
                "room_number":    {"type": "string", "description": "New room number if upgrading (omit to keep current)"},
                "rate":           {"type": "string", "description": "New nightly rate if changed"},
                "addons":         {
                    "type": "array",
                    "description": "Add-on services to attach (e.g. airport pickup, crib, late checkout)",
                    "items": {
                        "type": "object",
                        "properties": {
                            "type":        {"type": "string"},
                            "description": {"type": "string"},
                            "price":       {"type": "number"},
                        },
                    },
                },
            },
            "required": ["reservation_id"],
        },
    },
    {
        "name": "check_no_shows",
        "description": (
            "Nightly sweep: marks any Confirmed reservations past their check-in date as No-Show, "
            "applies full-stay penalty, releases the room, and notifies Housekeeping and Front Desk. "
            "Call once per night cycle."
        ),
        "input_schema": {"type": "object", "properties": {}},
    },
    {
        "name": "create_room_block",
        "description": (
            "Create a group/block reservation that holds multiple rooms for an event, wedding, or corporate group. "
            "Individual guests are allocated later via allocate_block_room."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "block_name":      {"type": "string", "description": "Short internal label e.g. 'Smith Wedding'"},
                "group_name":      {"type": "string", "description": "Full group name for guest communications"},
                "room_type":       {"type": "string", "description": "Room type being blocked (e.g. Deluxe, Suite)"},
                "total_rooms":     {"type": "string", "description": "Number of rooms to hold as a number e.g. '10'"},
                "check_in":        {"type": "string"},
                "check_out":       {"type": "string"},
                "contracted_rate": {"type": "string", "description": "Agreed nightly rate per room"},
                "contact_name":    {"type": "string"},
                "contact_email":   {"type": "string"},
                "notes":           {"type": "string"},
            },
            "required": ["block_name", "total_rooms", "check_in", "check_out"],
        },
    },
    {
        "name": "get_room_block",
        "description": "Look up a room block by block ID or group name, including current allocations.",
        "input_schema": {
            "type": "object",
            "properties": {
                "block_id":   {"type": "string", "description": "Block ID (BLKxxxxxx)"},
                "group_name": {"type": "string", "description": "Group name to search by"},
            },
        },
    },
    {
        "name": "allocate_block_room",
        "description": "Assign a specific room within a block to a guest (creates a held or confirmed allocation).",
        "input_schema": {
            "type": "object",
            "properties": {
                "block_id":       {"type": "string"},
                "guest_name":     {"type": "string"},
                "room_number":    {"type": "string", "description": "Specific room to assign"},
                "reservation_id": {"type": "string", "description": "Link to an existing reservation if already created"},
            },
            "required": ["block_id", "guest_name"],
        },
    },
]

def _run_tool(tool_name: str, tool_input: dict, db, thread_id: str) -> str:
    """Execute a tool call and return string result."""
    if tool_name == "check_availability":
        ci = tool_input.get("check_in")
        co = tool_input.get("check_out")
        today_str = time_engine.now_iso()[:10]
        if ci and ci < today_str:
            return json.dumps({"error": f"Check-in date {ci} is in the past. Hotel world today is {today_str}. Please ask the guest for future dates."})
        prefs = (tool_input.get("preferences") or tool_input.get("room_type") or "").lower()
        # All non-OOS rooms — don't filter by current status; a room occupied now may be free later
        all_rooms = db.query(Room).filter(
            Room.status.notin_(["Out of Order", "Maintenance", "Out of Service"])
        ).all()
        # Soft-match preferences against both type and view (aliases: sea/beach/seaside → ocean)
        if prefs:
            _ALIASES = {"sea": "ocean", "beach": "ocean", "seaside": "ocean",
                        "nature": "forest", "park": "garden", "panoramic": "ocean"}
            pkey = _ALIASES.get(prefs.split()[0], prefs) if prefs else prefs
            matched = [r for r in all_rooms
                       if pkey in (r.type or "").lower() or pkey in (r.view or "").lower()
                       or prefs in (r.type or "").lower() or prefs in (r.view or "").lower()]
            all_rooms = matched if matched else all_rooms  # fallback to all if no match
        # Filter by no conflicting confirmed/checked-in reservations on the requested dates
        available = []
        for room in all_rooms:
            conflicts = db.query(Reservation).filter(
                Reservation.room_id == room.id,
                Reservation.status.in_(["Confirmed", "Checked In"]),
                Reservation.check_in < co,
                Reservation.check_out > ci,
            ).count()
            if conflicts == 0:
                available.append({
                    "room_id": room.id,
                    "room_number": room.number,
                    "type": room.type,
                    "view": room.view,
                    "beds": room.beds,
                })
        random.shuffle(available)
        return json.dumps({"available_rooms": available[:8], "check_in": ci, "check_out": co,
                           "total_available": len(available)})

    elif tool_name == "create_reservation":
        inp = tool_input
        today_str = time_engine.now_iso()[:10]
        # Validate required date fields before touching them
        if not inp.get("check_in"):
            return json.dumps({"error": "check_in date is required. Ask the guest for their check-in date."})
        if not inp.get("check_out"):
            return json.dumps({"error": "check_out date is required. Ask the guest for their check-out date."})
        if inp["check_in"] < today_str:
            return json.dumps({"error": f"Cannot create reservation with past check-in date {inp['check_in']}. Hotel world today is {today_str}."})
        # Coerce numeric fields (models may pass them as strings)
        try:
            adults = int(str(inp.get("adults") or 1))
        except (ValueError, TypeError):
            adults = 1
        try:
            rate = float(str(inp.get("rate") or 0))
        except (ValueError, TypeError):
            rate = 0.0
        # Validate room_id exists
        room = db.query(Room).filter(Room.id == inp.get("room_id", "")).first()
        if not room:
            return json.dumps({"error": f"Room ID '{inp.get('room_id')}' not found. Use room_id from check_availability results."})
        # Upsert guest
        guest = db.query(Guest).filter(Guest.guest_email == inp["guest_email"]).first()
        if not guest:
            guest = Guest(
                guest_id=uuid.uuid4().hex[:12],
                guest_name=inp["guest_name"],
                guest_email=inp["guest_email"],
                guest_type="Email Booking",
                party_size=adults,
            )
            db.add(guest)
            db.flush()
        # Calc nights
        try:
            ci = datetime.fromisoformat(inp["check_in"])
            co = datetime.fromisoformat(inp["check_out"])
            nights = max(1, (co - ci).days)
        except Exception:
            nights = 1
        res = Reservation(
            id=f"RES{uuid.uuid4().hex[:5].upper()}",
            guest_id=guest.guest_id,
            room_id=room.id,
            room_number=room.number,
            check_in=inp["check_in"],
            check_out=inp["check_out"],
            status="Confirmed",
            source="Email",
            rate=rate,
            adults=adults,
            nights=nights,
            booking_type="email",
        )
        db.add(res)
        # Update thread
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if thread:
            thread.reservation_id = res.id
            thread.status = "confirmed"
        _log(db, reservation_id=res.id, thread_id=thread_id,
             event_type="reservation_created",
             actor="AI Agent", actor_type="agent", channel="email",
             summary=f"Reservation {res.id} created via email",
             details={"guest": inp["guest_name"], "check_in": inp["check_in"],
                      "check_out": inp["check_out"], "rate": rate})
        db.flush()
        return json.dumps({"reservation_id": res.id, "status": "Confirmed",
                           "check_in": res.check_in, "check_out": res.check_out,
                           "room_number": res.room_number})

    elif tool_name == "get_reservation":
        res_id = tool_input.get("reservation_id")
        email  = tool_input.get("guest_email")
        res = None
        if res_id:
            res = db.query(Reservation).filter(Reservation.id == res_id).first()
        elif email:
            guest = db.query(Guest).filter(Guest.guest_email == email).first()
            if guest:
                res = (db.query(Reservation)
                         .filter(Reservation.guest_id == guest.guest_id)
                         .order_by(Reservation.check_in.desc())
                         .first())
        if res:
            return json.dumps(row_to_dict(res))
        return json.dumps({"error": "No reservation found"})

    elif tool_name == "cancel_reservation":
        res_id = tool_input.get("reservation_id")
        email  = tool_input.get("guest_email")
        reason = tool_input.get("reason") or "Guest requested cancellation"

        # Locate the reservation
        res = None
        if res_id:
            res = db.query(Reservation).filter(Reservation.id == res_id).first()
        if not res and email:
            guest_lookup = db.query(Guest).filter(Guest.guest_email == email).first()
            if guest_lookup:
                res = (db.query(Reservation)
                         .filter(Reservation.guest_id == guest_lookup.guest_id,
                                 Reservation.status == "Confirmed")
                         .order_by(Reservation.check_in.desc())
                         .first())
        if not res:
            return json.dumps({"error": "No cancellable reservation found. Only Confirmed reservations can be cancelled via email."})
        if res.status == "Checked In":
            return json.dumps({"error": "Guest is currently checked in — cancellation must be handled at the front desk, not via email. Escalating to staff."})
        if res.status in ("Checked Out", "Cancelled"):
            return json.dumps({"error": f"Reservation {res.id} is already {res.status} and cannot be cancelled."})

        # Cancellation policy based on lead time (hotel-world days to check-in)
        today_str = time_engine.now_iso()[:10]
        try:
            lead_days = (datetime.fromisoformat(res.check_in) - datetime.fromisoformat(today_str)).days
        except Exception:
            lead_days = 0

        revenue_lost      = round(res.rate * res.nights, 2)
        down_paid         = res.down_payment_amount or 0.0

        # Rate plan on the reservation takes precedence over lead-time defaults
        rate_plan = (res.rate_plan or "").strip()
        if rate_plan == "Non-Refundable":
            policy      = "Non-Refundable"
            penalty_pct = 1.0
        elif rate_plan == "Flexible":
            policy      = "Flexible"
            penalty_pct = 0.0
        elif rate_plan == "Moderate":
            policy      = "Moderate"
            penalty_pct = 0.5
        elif rate_plan == "Strict":
            policy      = "Strict"
            penalty_pct = 1.0
        elif lead_days > 7:
            policy            = "Flexible"
            penalty_pct       = 0.0
        elif lead_days >= 3:
            policy            = "Moderate"
            penalty_pct       = 0.5
        else:
            policy            = "Strict"
            penalty_pct       = 1.0

        penalty_charged = round(down_paid * penalty_pct, 2)
        refund_amount   = round(down_paid - penalty_charged, 2)

        if penalty_pct == 0.0:
            refund_note = f"Full refund of ${refund_amount:.2f} will be processed within 5–7 business days."
        elif penalty_pct == 0.5:
            refund_note = f"50% refund of ${refund_amount:.2f} applies (${penalty_charged:.2f} cancellation fee retained)."
        elif policy == "Non-Refundable":
            refund_note = f"No refund — this reservation was booked under a Non-Refundable rate. ${penalty_charged:.2f} retained."
        else:
            refund_note = f"No refund — cancellation within 3 days of check-in. ${penalty_charged:.2f} non-refundable per Strict policy."

        # Resolve guest name and room type
        guest_obj  = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
        guest_name = guest_obj.guest_name if guest_obj else "Guest"
        room_obj   = db.query(Room).filter(Room.id == res.room_id).first()
        room_type  = room_obj.type if room_obj else None

        # Write Cancellation record
        canc = Cancellation(
            id=uuid.uuid4().hex[:16],
            reservation_id=res.id,
            guest_name=guest_name,
            room_type=room_type,
            channel=res.source,
            channel_name=res.source or "Direct",
            check_in_date=res.check_in,
            nights=res.nights,
            revenue_lost=revenue_lost,
            cancellation_date=today_str,
            lead_time_days=max(0, lead_days),
            reason=reason,
            policy_applied=policy,
            penalty_charged=penalty_charged,
            refund_amount=refund_amount,
        )
        db.add(canc)

        # Mark reservation cancelled
        res.status = "Cancelled"

        # Close the thread
        thread_obj = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if thread_obj:
            thread_obj.status = "closed"

        _log(db, reservation_id=res.id, thread_id=thread_id,
             event_type="cancelled",
             actor="AI Agent", actor_type="agent", channel="email",
             summary=f"Reservation {res.id} cancelled by guest via email ({policy} policy)",
             details={"reason": reason, "policy": policy, "lead_days": lead_days,
                      "revenue_lost": revenue_lost, "penalty": penalty_charged,
                      "refund": refund_amount})
        db.flush()
        return json.dumps({
            "reservation_id":  res.id,
            "status":          "Cancelled",
            "guest_name":      guest_name,
            "check_in":        res.check_in,
            "check_out":       res.check_out,
            "room_number":     res.room_number,
            "policy_applied":  policy,
            "lead_time_days":  max(0, lead_days),
            "revenue_lost":    revenue_lost,
            "penalty_charged": penalty_charged,
            "refund_amount":   refund_amount,
            "refund_note":     refund_note,
        })

    elif tool_name == "modify_reservation":
        res_id = tool_input.get("reservation_id")
        if not res_id:
            return json.dumps({"error": "reservation_id is required"})
        res = db.query(Reservation).filter(Reservation.id == res_id).first()
        if not res:
            return json.dumps({"error": f"Reservation {res_id} not found"})
        if res.status not in ("Confirmed", "Checked In"):
            return json.dumps({"error": f"Cannot modify reservation with status '{res.status}'"})

        changes = {}
        new_ci = tool_input.get("check_in") or ""
        new_co = tool_input.get("check_out") or ""
        new_room = tool_input.get("room_number") or ""

        if new_ci and new_co and new_ci != res.check_in:
            conflict = db.query(Reservation).filter(
                Reservation.room_number == (new_room or res.room_number),
                Reservation.id != res_id,
                Reservation.status.notin_(["Cancelled", "Checked Out", "No-Show"]),
                Reservation.check_in  < new_co,
                Reservation.check_out > new_ci,
            ).first()
            if conflict:
                return json.dumps({"error": f"Room {new_room or res.room_number} already booked {conflict.check_in}→{conflict.check_out}"})
            try:
                ci_d = datetime.fromisoformat(new_ci)
                co_d = datetime.fromisoformat(new_co)
                res.nights = max(1, (co_d - ci_d).days)
            except Exception:
                pass
            changes["check_in"]  = {"from": res.check_in,  "to": new_ci}
            changes["check_out"] = {"from": res.check_out, "to": new_co}
            res.check_in  = new_ci
            res.check_out = new_co

        if new_room and new_room != res.room_number:
            changes["room_number"] = {"from": res.room_number, "to": new_room}
            res.room_number = new_room

        try:
            new_rate = float(str(tool_input.get("rate") or 0))
            if new_rate and new_rate != res.rate:
                changes["rate"] = {"from": res.rate, "to": new_rate}
                res.rate = new_rate
        except Exception:
            pass

        addon_records = []
        for a in (tool_input.get("addons") or []):
            db.add(AddOn(
                id=uuid.uuid4().hex[:16],
                reservation_id=res_id,
                type=a.get("type", "other"),
                description=a.get("description", ""),
                price=float(a.get("price", 0)),
                status="requested",
                requested_at=time_engine.now_iso(),
            ))
            addon_records.append(a)

        if "check_in" in changes or "check_out" in changes or "room_number" in changes:
            msg = "Reservation {} modified: {}".format(
                res_id, "; ".join("{} {}→{}".format(k, v["from"], v["to"]) for k, v in changes.items()))
            notif_type = "room_change" if "room_number" in changes else "date_change"
            for team in ("housekeeping", "front_desk"):
                db.add(OpsNotification(
                    id=uuid.uuid4().hex[:16],
                    reservation_id=res_id,
                    type=notif_type,
                    target_team=team,
                    message=msg,
                    status="unread",
                    created_at=time_engine.now_iso(),
                ))

        for a in addon_records:
            db.add(OpsNotification(
                id=uuid.uuid4().hex[:16],
                reservation_id=res_id,
                type="addon_request",
                target_team="concierge",
                message="Add-on for {}: {} — {}".format(res_id, a.get("type", "other"), a.get("description", "")),
                status="unread",
                created_at=time_engine.now_iso(),
            ))

        _log(db, reservation_id=res_id, thread_id=thread_id,
             event_type="reservation_modified",
             actor="AI Agent", actor_type="agent", channel="email",
             summary="Reservation {} modified via email: {}".format(res_id, ", ".join(changes.keys()) or "add-ons"),
             details={"changes": changes, "addons": addon_records})
        db.flush()
        return json.dumps({
            "reservation_id": res_id,
            "status": "Modified",
            "changes": changes,
            "addons_added": len(addon_records),
            "check_in":  res.check_in,
            "check_out": res.check_out,
            "room_number": res.room_number,
        })

    elif tool_name == "check_no_shows":
        today_str = time_engine.now_iso()[:10]
        flagged = []
        overdue = db.query(Reservation).filter(
            Reservation.status == "Confirmed",
            Reservation.check_in < today_str,
        ).all()
        for res in overdue:
            guest_obj  = db.query(Guest).filter(Guest.guest_id == res.guest_id).first()
            guest_name = guest_obj.guest_name if guest_obj else "Guest"
            room_obj   = db.query(Room).filter(Room.id == res.room_id).first() if res.room_id else None
            room_type  = room_obj.type if room_obj else None
            revenue    = round(res.rate * res.nights, 2)
            db.add(NoShow(
                id=uuid.uuid4().hex[:16],
                reservation_id=res.id,
                guest_name=guest_name,
                room_number=res.room_number,
                room_type=room_type,
                check_in_date=res.check_in,
                nights=res.nights,
                revenue_lost=revenue,
                penalty_charged=revenue,
                no_show_date=today_str,
            ))
            res.status = "No-Show"
            for team in ("front_desk", "housekeeping"):
                msg = ("No-show: {}, room {}, was due {}. Room released.".format(
                    guest_name, res.room_number, res.check_in) if team == "front_desk"
                    else "Room {} released — no-show. Mark as vacant/clean.".format(res.room_number))
                db.add(OpsNotification(
                    id=uuid.uuid4().hex[:16],
                    reservation_id=res.id,
                    type="no_show",
                    target_team=team,
                    message=msg,
                    status="unread",
                    created_at=time_engine.now_iso(),
                ))
            _log(db, reservation_id=res.id, thread_id=thread_id,
                 event_type="cancelled",
                 actor="AI Agent", actor_type="agent", channel="internal",
                 summary="Reservation {} marked No-Show — {}".format(res.id, guest_name))
            flagged.append(res.id)
        db.flush()
        return json.dumps({"flagged": len(flagged), "reservation_ids": flagged,
                           "message": "No-show sweep complete for {}".format(today_str)})

    elif tool_name == "create_room_block":
        inp = tool_input
        try:
            total = int(str(inp.get("total_rooms") or 1))
        except Exception:
            total = 1
        try:
            rate = float(str(inp.get("contracted_rate") or 0))
        except Exception:
            rate = 0.0
        block = RoomBlock(
            id="BLK{}".format(uuid.uuid4().hex[:6].upper()),
            block_name=inp.get("block_name", "Group Block"),
            group_name=inp.get("group_name") or None,
            room_type=inp.get("room_type") or None,
            total_rooms=total,
            allocated_rooms=0,
            check_in=inp.get("check_in", ""),
            check_out=inp.get("check_out", ""),
            contracted_rate=rate,
            source="Email",
            status="active",
            contact_name=inp.get("contact_name") or None,
            contact_email=inp.get("contact_email") or None,
            notes=inp.get("notes") or None,
            created_at=time_engine.now_iso(),
        )
        db.add(block)
        _log(db, thread_id=thread_id,
             event_type="agent_action",
             actor="AI Agent", actor_type="agent", channel="email",
             summary="Room block {} created: {} rooms {} → {}".format(
                 block.id, total, block.check_in, block.check_out))
        db.flush()
        return json.dumps({"block_id": block.id, "block_name": block.block_name,
                           "total_rooms": total, "check_in": block.check_in,
                           "check_out": block.check_out, "status": "active"})

    elif tool_name == "get_room_block":
        block_id   = tool_input.get("block_id")
        group_name = tool_input.get("group_name")
        block = None
        if block_id:
            block = db.query(RoomBlock).filter(RoomBlock.id == block_id).first()
        elif group_name:
            block = db.query(RoomBlock).filter(
                RoomBlock.group_name.ilike(f"%{group_name}%"),
                RoomBlock.status == "active",
            ).first()
        if not block:
            return json.dumps({"error": "Room block not found"})
        allocs = db.query(BlockAllocation).filter(BlockAllocation.block_id == block.id).all()
        return json.dumps({
            **row_to_dict(block),
            "allocations": [row_to_dict(a) for a in allocs],
            "remaining": block.total_rooms - (block.allocated_rooms or 0),
        })

    elif tool_name == "allocate_block_room":
        block_id   = tool_input.get("block_id")
        guest_name = tool_input.get("guest_name", "Guest")
        room_num   = tool_input.get("room_number")
        res_id     = tool_input.get("reservation_id")
        if not block_id:
            return json.dumps({"error": "block_id is required"})
        block = db.query(RoomBlock).filter(RoomBlock.id == block_id).first()
        if not block:
            return json.dumps({"error": f"Block {block_id} not found"})
        if (block.allocated_rooms or 0) >= block.total_rooms:
            return json.dumps({"error": f"Block {block_id} is fully allocated ({block.total_rooms}/{block.total_rooms})"})
        alloc = BlockAllocation(
            id=uuid.uuid4().hex[:16],
            block_id=block_id,
            reservation_id=res_id,
            room_number=room_num,
            guest_name=guest_name,
            status="confirmed" if res_id else "held",
            allocated_at=time_engine.now_iso(),
        )
        db.add(alloc)
        block.allocated_rooms = (block.allocated_rooms or 0) + 1
        _log(db, thread_id=thread_id,
             event_type="agent_action",
             actor="AI Agent", actor_type="agent", channel="email",
             summary="Block {} allocated to {} (room {})".format(block_id, guest_name, room_num or "TBD"))
        db.flush()
        return json.dumps({
            "allocation_id": alloc.id,
            "block_id": block_id,
            "guest_name": guest_name,
            "room_number": room_num,
            "status": alloc.status,
            "allocated": block.allocated_rooms,
            "remaining": block.total_rooms - block.allocated_rooms,
        })

    return json.dumps({"error": f"Unknown tool: {tool_name}"})

# ─── Claude agent ─────────────────────────────────────────────────────────────

SYSTEM_PROMPT = """You are Kulas, the AI reservations agent for The Resort. Handle every inbound email using the rules below.

━━ NEW BOOKING FLOW ━━

STEP 1 — Guest inquires (first email):
- Call check_availability with their dates (assume 2 adults if not stated)
- Pick the single best available room matching their request
- Reply with ONLY that one room: type, view, nightly rate, total, and dates
- End with: "Please reply to confirm and I will secure this reservation for you immediately."
- Do NOT create the reservation yet

STEP 2 — Guest confirms (replies yes / confirmed / book it / sounds good):
- Call create_reservation FIRST — before writing any reply
- Use the Reservation ID from the tool in your reply — NEVER invent an ID
- Reply with full confirmation: Reservation ID, guest name, room type, dates, rate, total, warm welcome

━━ CANCELLATION FLOW ━━

When a guest wants to cancel a reservation:
1. Call get_reservation first (by reservation_id or guest_email) to confirm the booking exists
2. Call cancel_reservation with the reservation_id and the reason the guest gave
3. The tool automatically applies the correct policy — do NOT calculate refunds yourself
4. Reply with a warm, empathetic message including:
   - Confirmation that the reservation is cancelled
   - The policy applied and exact refund amount from the tool result
   - Refund timeline (5–7 business days for eligible refunds)
   - An invitation to rebook in the future

Cancellation policies (for reference only — the tool enforces these):
- Rate plan "Non-Refundable" → no refund regardless of lead time
- Rate plan "Flexible" → full refund regardless of lead time
- Rate plan "Moderate" → 50% refund regardless of lead time
- Rate plan "Strict" → no refund regardless of lead time
- No rate plan set: fall back to lead-time rules →
  - More than 7 days before check-in → Flexible: full refund
  - 3–7 days before check-in → Moderate: 50% refund
  - Less than 3 days before check-in → Strict: no refund
- Guest already checked in → Cannot cancel via email; reply that they must visit the front desk

━━ MODIFICATION FLOW ━━

When a guest wants to change dates, room type, or add services:
1. Call get_reservation to fetch the current booking
2. If dates are changing, call check_availability to confirm the new dates are open
3. Call modify_reservation with the changes (check_in, check_out, room_number, addons)
4. Reply confirming exactly what changed: old dates → new dates, new room if upgraded, any add-ons queued
5. Tell the guest that Housekeeping and Front Desk have been notified automatically

━━ GROUP / BLOCK FLOW ━━

When a guest inquires about a group booking (wedding, corporate event, etc.):
1. If checking an existing block: call get_room_block
2. If creating a new block: call create_room_block with block_name, total_rooms, check_in, check_out, contracted_rate
3. To assign rooms to individual guests: call allocate_block_room
4. Reply confirming the block ID, rooms held, and dates; provide the block ID as their group reference

━━ OTHER CASES ━━

- Missing dates: ask only for the missing information; assume 2 adults
- Past dates: politely ask for future dates (today is {today})
- Complaints: acknowledge warmly, offer resolution, then follow new booking flow
- No-show sweep (nightly): call check_no_shows — do NOT call this in response to a guest email

Today's hotel date: {today}
Hotel: The Resort | Email: reservations@theresort.com
Room types: Standard, Deluxe, Suite, Penthouse, Honeymoon Suite, Seaside Suite, Moonlight Suite, Nature View Suite
Views: Ocean, Ocean Panoramic, Garden, Pool, City, Direct Seaside, Sky & Ocean, Forest & Garden
Nightly rates: Standard 189, Deluxe 249, Suite 349, Penthouse 599, specialty suites 399–499

IMPORTANT: Your reply must be ONLY the email body — no JSON, no tool-call syntax, no internal reasoning.
"""

def _run_agent_loop(thread_id: str, body_text: str, cfg: dict) -> tuple[str, list]:
    """
    Run the agentic tool-use loop for a thread.
    Returns (reply_text, agent_actions).
    Uses llm_client which supports both Anthropic and Ollama.
    """
    with get_db() as db:
        history = _get_thread_history(db, thread_id)

    # Build OpenAI-format message history from thread
    messages = []
    for m in history:
        role = "user" if m["direction"] == "inbound" else "assistant"
        messages.append({"role": role, "content": m["body_text"] or ""})
    if not messages or messages[-1]["role"] != "user":
        messages.append({"role": "user", "content": body_text})

    today  = time_engine.now_iso()[:10]
    system = SYSTEM_PROMPT.format(today=today)

    reply_text         = None
    agent_actions      = []
    used_tools         = False
    reservation_failed = False   # set True if create_reservation returns an error

    for _ in range(3):
        resp = llm_client.chat(messages, system, TOOLS, 512, cfg)

        if resp["stop_reason"] == "end_turn" or not resp["tool_calls"]:
            candidate = resp["text"] or ""
            _c_low = candidate.strip().lower()
            # Detect if the model leaked raw tool-call JSON or internal reasoning
            looks_like_tool_output = (
                candidate.strip().startswith("{") or
                '"parameters"' in candidate[:120] or
                '"arguments"' in candidate[:120] or
                "check_availability" in candidate[:120] or
                "create_reservation" in candidate[:120] or
                candidate.strip().startswith("function=") or
                _c_low.startswith("i will ") or
                _c_low.startswith("it seems") or
                _c_low.startswith("the correct") or
                _c_low.startswith("to answer") or
                _c_low.startswith("based on the") or
                "upon calling" in candidate[:300].lower() or
                "after calling" in candidate[:300].lower() or
                "calling check_availability" in candidate.lower() or
                "calling create_reservation" in candidate.lower()
            )
            if looks_like_tool_output:
                # Strip any leading reasoning text before the actual email
                lines = candidate.strip().splitlines()
                # Find first line that looks like an email opener
                email_start = 0
                for idx, line in enumerate(lines):
                    if any(line.strip().lower().startswith(w) for w in
                           ("dear", "hello", "hi ", "greetings", "thank", "bonjour",
                            "hola", "caro", "sehr", "cher", "こんにちは", "مرحبا")):
                        email_start = idx
                        break
                cleaned = "\n".join(lines[email_start:]).strip() if email_start > 0 else ""
                # If no clean email found OR it still looks like tool output, force a re-ask
                if not cleaned or looks_like_tool_output and email_start == 0:
                    messages.append({"role": "assistant", "content": candidate})
                    messages.append({"role": "user", "content":
                        "Please write a professional email reply to the guest based on the above. "
                        "Include reservation details if a reservation was created. "
                        "Write ONLY the email body — no JSON, no tool calls, no reasoning."})
                    clean = llm_client.chat(messages, system, tools=None, max_tokens=400, settings=cfg)
                    reply_text = clean["text"] or candidate
                else:
                    reply_text = cleaned
            else:
                reply_text = candidate
            break

        # Append assistant tool-call message + results (OpenAI format)
        messages.append(llm_client.make_tool_call_message(resp["text"], resp["tool_calls"]))
        used_tools = True

        results = []
        with get_db() as db2:
            for tc in resp["tool_calls"]:
                result = _run_tool(tc["name"], tc["input"], db2, thread_id)
                agent_actions.append({"tool": tc["name"], "input": tc["input"]})
                results.append(result)
                if tc["name"] == "create_reservation":
                    try:
                        r_data = json.loads(result)
                        if "error" in r_data:
                            reservation_failed = True
                    except Exception:
                        reservation_failed = True
            db2.commit()

        messages += llm_client.make_tool_result_messages(resp["tool_calls"], results)

        # If create_reservation just failed, inject a hard directive before the LLM writes its reply
        if reservation_failed:
            messages.append({"role": "user", "content":
                "IMPORTANT SYSTEM NOTICE: The create_reservation call above FAILED (see error). "
                "The guest's booking has NOT been created. You MUST NOT claim the booking was confirmed "
                "and you MUST NOT invent a reservation ID. "
                "Write a short, polite email apologising that you were unable to complete the reservation "
                "at this time and that a reservations team member will contact them directly to resolve it."
            })

    reply_text = reply_text or "Thank you for your email. A member of our reservations team will be in touch shortly."

    # Safety net: if the reply mentions a reservation ID, verify it actually exists.
    # A hallucinated ID means the agent failed to create the booking — block the send and escalate.
    mentioned_ids = re.findall(r'\bRES[A-Z0-9]{3,8}\b', reply_text)
    if mentioned_ids:
        with get_db() as db_verify:
            existing_ids = {r.id for r in db_verify.query(Reservation).filter(
                Reservation.id.in_(mentioned_ids)).all()}
        fake_ids = [rid for rid in mentioned_ids if rid not in existing_ids]
        if fake_ids:
            print(f"[agent] Blocked hallucinated reservation ID(s) {fake_ids} — escalating thread {thread_id} to pending_review")
            with get_db() as db_flag:
                t = db_flag.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
                if t and t.status not in ("confirmed",):
                    t.status = "pending_review"
                    _log(db_flag, thread_id=thread_id,
                         event_type="agent_action", actor="System", actor_type="system", channel="email",
                         summary=f"Blocked hallucinated reservation ID(s) {fake_ids}. Thread escalated to pending_review.")
                db_flag.commit()
            reply_text = (
                "Thank you for your interest in staying with us at The Resort.\n\n"
                "Unfortunately, we were unable to complete your reservation at this time due to a "
                "technical issue on our end. We sincerely apologise for the inconvenience.\n\n"
                "To get your booking processed, please send us a new email with your reservation "
                "details (preferred room type, check-in date, check-out date, and number of guests) "
                "and we will take care of it right away.\n\n"
                "We look forward to welcoming you soon.\n\n"
                "Warm regards,\nReservations Team\nreservations@theresort.com"
            )

    return reply_text, agent_actions


def process_inbound_email(mailtrap_msg: dict, api_token: str, inbox_id: str,
                           smtp_user: str, smtp_pass: str, cfg: dict):
    """Full pipeline: ingest → agent → reply → log."""
    mt_id     = str(mailtrap_msg["id"])
    from_addr = mailtrap_msg.get("from_email", "")
    subject   = mailtrap_msg.get("subject", "(no subject)")
    sent_at   = mailtrap_msg.get("created_at", time_engine.now_iso())

    body_text = get_message_body(api_token, inbox_id, mailtrap_msg["id"])

    with get_db() as db:
        if db.query(EmailMessage).filter(EmailMessage.mailtrap_id == mt_id).first():
            return

        thread    = _find_or_create_thread(db, from_addr, subject)
        thread_id = thread.thread_id

        if thread.staff_owned:
            # Save inbound message but skip agent — staff is handling this thread
            _en, _lang = _detect_and_translate(body_text, cfg)
            inbound_so = EmailMessage(
                message_id=uuid.uuid4().hex[:16],
                thread_id=thread_id,
                mailtrap_id=mt_id,
                direction="inbound",
                from_address=from_addr,
                to_address=RESORT_EMAIL,
                subject=subject,
                body_text=body_text,
                body_text_en=_en,
                lang=_lang,
                sent_at=sent_at,
                is_read=False,
            )
            db.add(inbound_so)
            thread.message_count = (thread.message_count or 0) + 1
            thread.last_message_at = time_engine.now_iso()
            thread.updated_at = time_engine.now_iso()
            _log(db, thread_id=thread_id,
                 event_type="email_received",
                 actor=from_addr, actor_type="guest", channel="email",
                 summary=f"Email received (staff-owned thread): {subject}",
                 details={"from": from_addr, "subject": subject, "body_preview": body_text[:300]})
            db.commit()
            try:
                mark_read(api_token, inbox_id, mailtrap_msg["id"])
            except Exception:
                pass
            return

        _en, _lang = _detect_and_translate(body_text, cfg)
        inbound = EmailMessage(
            message_id=uuid.uuid4().hex[:16],
            thread_id=thread_id,
            mailtrap_id=mt_id,
            direction="inbound",
            from_address=from_addr,
            to_address=RESORT_EMAIL,
            subject=subject,
            body_text=body_text,
            body_text_en=_en,
            lang=_lang,
            sent_at=sent_at,
            is_read=False,
        )
        db.add(inbound)
        thread.message_count = (thread.message_count or 0) + 1
        thread.last_message_at = time_engine.now_iso()
        thread.updated_at      = time_engine.now_iso()
        _log(db, thread_id=thread_id,
             event_type="email_received",
             actor=from_addr, actor_type="guest", channel="email",
             summary=f"Email received: {subject}",
             details={"from": from_addr, "subject": subject, "body_preview": body_text[:300]})
        db.commit()

    reply_text, agent_actions = _run_agent_loop(thread_id, body_text, cfg)

    with get_db() as db:
        _log(db, thread_id=thread_id,
             event_type="agent_action",
             actor="AI Agent", actor_type="agent", channel="email",
             summary="Agent processed email and generated reply",
             details={"actions": agent_actions, "reply_preview": reply_text[:200]})

        reply_subject = f"Re: {subject}" if not subject.startswith("Re:") else subject
        try:
            send_reply(smtp_user, smtp_pass, from_addr, reply_subject, reply_text)
            sent_ok = True
        except Exception as e:
            sent_ok = False
            print(f"[email_agent] SMTP error: {e}")

        outbound = EmailMessage(
            message_id=uuid.uuid4().hex[:16],
            thread_id=thread_id,
            direction="outbound",
            from_address=RESORT_EMAIL,
            to_address=from_addr,
            subject=reply_subject,
            body_text=reply_text,
            sent_at=time_engine.now_iso(),
            is_read=True,
        )
        db.add(outbound)
        thread2 = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
        if thread2:
            thread2.message_count = (thread2.message_count or 0) + 1
            thread2.last_message_at = time_engine.now_iso()
        _log(db, thread_id=thread_id,
             event_type="email_sent",
             actor="AI Agent", actor_type="agent", channel="email",
             summary=f"Reply sent to {from_addr}",
             details={"to": from_addr, "subject": reply_subject,
                      "sent_ok": sent_ok, "body_preview": reply_text[:200]})
        db.commit()

    try:
        mark_read(api_token, inbox_id, mailtrap_msg["id"])
    except Exception:
        pass

# ─── Guest followup generator ─────────────────────────────────────────────────

def generate_guest_followup(thread_id: str, cfg: dict) -> str:
    """
    Generate a realistic guest follow-up reply for a thread using the LLM.
    Reads thread history and SimulationRun persona context (if available).
    Returns generated email body text.
    """
    with get_db() as db:
        messages = (db.query(EmailMessage)
                      .filter(EmailMessage.thread_id == thread_id)
                      .order_by(EmailMessage.sent_at)
                      .all())
        sim_run = (db.query(SimulationRun)
                     .filter(SimulationRun.thread_id == thread_id)
                     .order_by(SimulationRun.started_at.desc())
                     .first())
        thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()

        if not messages:
            return ""

        # Find latest outbound message (what staff/agent just said)
        latest_outbound = None
        for m in reversed(messages):
            if m.direction == "outbound":
                latest_outbound = m.body_text or ""
                break

        if not latest_outbound:
            latest_outbound = "(no previous reply found)"

        # Build conversation history as readable turns
        history_lines = []
        for m in messages:
            role = "Guest" if m.direction == "inbound" else "Hotel"
            body_preview = (m.body_text or "").strip()[:600]
            history_lines.append(f"{role}: {body_preview}")
        history_text = "\n\n".join(history_lines)

        # Build persona context
        if sim_run:
            persona_name = sim_run.persona_name
            persona_desc = sim_run.persona_type or "a hotel guest"
            persona_style = "natural and realistic"
            persona_lang = sim_run.language or "English"
        else:
            guest_email = thread.guest_email if thread else "guest"
            persona_name = (thread.guest_name or guest_email) if thread else "Guest"
            persona_desc = "a hotel guest following up on their reservation inquiry"
            persona_style = "polite and direct"
            persona_lang = "English"

    system_prompt = (
        f"You are roleplaying as {persona_name}, a hotel guest.\n"
        f"Persona: {persona_desc}\n"
        f"Style: {persona_style}\n"
        f"Language: {persona_lang}\n\n"
        f"Here is the conversation so far:\n{history_text}\n\n"
        f"The hotel just replied: \"{latest_outbound}\"\n\n"
        f"Write your next email reply as the guest. Be realistic — you may confirm, "
        f"ask a follow-up question, or politely decline. Write only the email body. "
        f"Write in {persona_lang}."
    )

    resp = llm_client.chat(
        messages=[{"role": "user", "content": "Write your reply."}],
        system=system_prompt,
        max_tokens=400,
        settings=cfg,
    )
    return (resp.get("text") or "").strip()


# ─── Polling loop ─────────────────────────────────────────────────────────────

_last_poll: dict = {}


def _resume_unanswered_threads(cfg: dict, smtp_user: str, smtp_pass: str):
    """Run the agent on open threads whose last message is an unanswered inbound.

    Covers sim threads interrupted by a server restart and real Mailtrap threads
    that were never replied to (e.g. SMTP failure). Processes at most 2 per poll
    cycle to avoid burning API quota.
    """
    with get_db() as db:
        open_threads = (db.query(EmailThread)
                          .filter(EmailThread.status == "open",
                                  EmailThread.staff_owned == False)
                          .all())
        to_resume = []
        for thread in open_threads:
            last_msg = (db.query(EmailMessage)
                          .filter(EmailMessage.thread_id == thread.thread_id)
                          .order_by(EmailMessage.sent_at.desc())
                          .first())
            if last_msg and last_msg.direction == "inbound":
                to_resume.append((thread.thread_id, last_msg, thread.guest_email or ""))

    for thread_id, last_inbound, guest_email in to_resume[:2]:
        try:
            body_text  = last_inbound.body_text or ""
            subject    = last_inbound.subject or "Reservation Inquiry"
            is_sim     = (last_inbound.mailtrap_id or "").startswith("sim_")

            reply_text, agent_actions = _run_agent_loop(thread_id, body_text, cfg)

            with get_db() as db:
                _log(db, thread_id=thread_id,
                     event_type="agent_action",
                     actor="AI Agent", actor_type="agent", channel="email",
                     summary="[AUTO-RESUME] Agent replied on unanswered thread",
                     details={"actions": agent_actions, "reply_preview": reply_text[:200]})

                reply_subject = f"Re: {subject}" if not subject.startswith("Re:") else subject
                sent_ok = True
                if not is_sim and smtp_user and smtp_pass:
                    try:
                        send_reply(smtp_user, smtp_pass, guest_email, reply_subject, reply_text)
                    except Exception as smtp_err:
                        sent_ok = False
                        print(f"[email_agent] SMTP error on resume for {thread_id}: {smtp_err}")

                db.add(EmailMessage(
                    message_id=uuid.uuid4().hex[:16],
                    thread_id=thread_id,
                    direction="outbound",
                    from_address=RESORT_EMAIL,
                    to_address=guest_email,
                    subject=reply_subject,
                    body_text=reply_text,
                    sent_at=time_engine.now_iso(),
                    is_read=True,
                ))
                t = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
                if t:
                    t.message_count    = (t.message_count or 0) + 1
                    t.last_message_at  = time_engine.now_iso()
                _log(db, thread_id=thread_id,
                     event_type="email_sent",
                     actor="AI Agent", actor_type="agent", channel="email",
                     summary=f"[AUTO-RESUME] Reply sent to {guest_email}",
                     details={"sent_ok": sent_ok if not is_sim else "skipped_sim",
                              "reply_preview": reply_text[:200]})
                db.commit()
            print(f"[email_agent] Resumed thread {thread_id} for {guest_email}")
        except Exception as e:
            print(f"[email_agent] Resume error for thread {thread_id}: {e}")


def poll_once():
    """Called by background task every 30s. Reads settings, fetches new mail."""
    cfg       = _get_settings()
    api_token = cfg.get("mailtrap_api_token", "")
    inbox_id  = cfg.get("mailtrap_inbox_id", "")
    smtp_user = cfg.get("mailtrap_smtp_user", "")
    smtp_pass = cfg.get("mailtrap_smtp_pass", "")

    if not llm_client.is_configured(cfg):
        return  # LLM not configured yet
    if not api_token or not inbox_id:
        return  # Mailtrap not configured — skip real inbox polling

    try:
        messages = fetch_new_messages(api_token, inbox_id)
    except Exception as e:
        print(f"[email_agent] poll error: {e}")
        return

    for msg in messages:
        try:
            process_inbound_email(msg, api_token, inbox_id, smtp_user, smtp_pass, cfg)
        except Exception as e:
            print(f"[email_agent] process error for msg {msg.get('id')}: {e}")
