"""
Guest Simulator — uses Claude to play hotel guests in realistic multi-turn
email conversations with the booking agent.
"""
import json, random, uuid
from datetime import timedelta

import time_engine
import llm_client
from database import get_db
from models import (
    EmailThread, EmailMessage, ActivityLog, AppSetting, SimulationRun, row_to_dict,
)
import email_agent

# ── Persona archetypes ────────────────────────────────────────────────────────

ARCHETYPES = [
    {
        "type": "anniversary_couple",
        "description": "A couple celebrating their wedding anniversary, romantic and detail-oriented",
        "party_size": 2,
        "budget": "high",
        "style": "warm and specific — mentions the occasion, asks about romantic extras",
        "languages": ["English", "French", "Italian"],
        "quirks": ["asks about champagne on arrival", "wants a specific floor or view", "flexible dates"],
    },
    {
        "type": "family_vacation",
        "description": "A family with 2-3 young children planning a vacation",
        "party_size_range": [3, 6],
        "budget": "medium",
        "style": "practical and thorough — asks about kids menu, pool hours, connecting rooms",
        "languages": ["English", "Spanish", "German"],
        "quirks": ["asks about cribs or rollaway beds", "wants to know about activities for kids", "sometimes incomplete dates"],
    },
    {
        "type": "business_traveler",
        "description": "A corporate executive on a business trip",
        "party_size": 1,
        "budget": "high",
        "style": "brief, efficient, and direct — just the facts",
        "languages": ["English"],
        "quirks": ["needs early check-in or late checkout", "asks about meeting rooms", "wants to know about airport transfer"],
    },
    {
        "type": "budget_traveler",
        "description": "A budget-conscious solo traveler or backpacker looking for the best deal",
        "party_size": 1,
        "budget": "low",
        "style": "friendly but price-focused — asks about discounts, off-season rates, meal plans",
        "languages": ["English", "Spanish", "Portuguese"],
        "quirks": ["asks if there are any promotions", "negotiates the rate", "sometimes very vague with dates"],
    },
    {
        "type": "luxury_guest",
        "description": "A high-net-worth guest with very specific luxury expectations",
        "party_size": 2,
        "budget": "very_high",
        "style": "formal and exacting — expects premium service, names specific suites or amenities",
        "languages": ["English", "French"],
        "quirks": ["requests butler service", "asks about private dining", "wants the best available room"],
    },
    {
        "type": "group_booking",
        "description": "An event organiser booking rooms for a group (wedding, corporate retreat, reunion)",
        "party_size_range": [8, 20],
        "budget": "medium",
        "style": "organised but with lots of questions — needs multiple room types, group rates",
        "languages": ["English"],
        "quirks": ["needs group rate negotiation", "asks about meeting or event spaces", "will be flagged for staff review"],
    },
    {
        "type": "vague_guest",
        "description": "A guest who writes short, incomplete emails and provides information gradually",
        "party_size_range": [1, 3],
        "budget": "medium",
        "style": "casual and brief — often missing key details, needs prompting",
        "languages": ["English", "Spanish"],
        "quirks": ["forgets to include dates", "doesn't mention party size", "answers one question at a time"],
    },
    {
        "type": "last_minute",
        "description": "A guest urgently looking for a room for tonight or tomorrow",
        "party_size_range": [1, 2],
        "budget": "medium",
        "style": "urgent and brief — needs quick confirmation",
        "languages": ["English"],
        "quirks": ["same-day or next-day request", "very short messages", "might not care about room type"],
    },
    {
        "type": "complaint_guest",
        "description": "A past guest who had a bad experience and is writing to complain before potentially rebook",
        "party_size": 2,
        "budget": "medium",
        "style": "initially upset — references a past stay, wants acknowledgement before rebooking",
        "languages": ["English"],
        "quirks": ["mentions specific issue from previous stay", "asks for compensation or discount", "should be flagged for review"],
    },
    {
        "type": "international_traveler",
        "description": "A tourist from a non-English-speaking country",
        "party_size_range": [2, 4],
        "budget": "medium",
        "style": "polite but may have translation issues — emails in their native language",
        "languages": ["Japanese", "Korean", "Arabic", "Portuguese", "German", "French", "Spanish"],
        "quirks": ["writes in their native language", "may have slightly awkward phrasing", "sometimes uses Google Translate style"],
    },
    {
        "type": "direct_booking",
        "description": "A decisive guest who has already researched the hotel and is ready to book immediately",
        "party_size_range": [1, 3],
        "budget": "medium",
        "style": "concise and decisive — includes dates, party size, and room preference in the first email, expects quick confirmation",
        "languages": ["English"],
        "quirks": ["always includes travel dates", "states party size upfront", "confirms quickly if rate is reasonable"],
    },
    {
        "type": "returning_guest",
        "description": "A loyal past guest who loved their previous stay and wants to book again quickly",
        "party_size_range": [2, 4],
        "budget": "high",
        "style": "warm and familiar — references past stay, ready to book without much deliberation",
        "languages": ["English", "Spanish", "French"],
        "quirks": ["mentions enjoying previous stay", "trusts hotel recommendations", "books quickly"],
    },
]

FIRST_NAMES = ["Maria", "James", "Yuki", "Carlos", "Sophie", "Ahmed", "Emma", "Hiroshi",
               "Priya", "Marco", "Aisha", "David", "Mei", "Rafael", "Elena", "Kevin",
               "Fatima", "Thomas", "Amara", "Lucas"]
LAST_NAMES  = ["Chen", "Okonkwo", "Martinez", "Tanaka", "Smith", "Hassan", "Müller",
               "Rossi", "Patel", "Silva", "Kim", "Anderson", "Nakamura", "López", "Brown"]
EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com"]


def _build_persona(archetype: dict) -> dict:
    name  = f"{random.choice(FIRST_NAMES)} {random.choice(LAST_NAMES)}"
    safe  = name.lower().replace(' ', '.').replace('ü','u').replace('ó','o').replace('ñ','n')
    email = f"{safe}{random.randint(1,99)}@{random.choice(EMAIL_DOMAINS)}"
    language = random.choice(archetype.get("languages", ["English"]))

    today = time_engine.now()
    days_ahead = random.randint(14, 90)
    nights = random.choice([3, 4, 5, 7, 7, 10, 14])
    ci = (today + timedelta(days=days_ahead)).date().isoformat()
    co = (today + timedelta(days=days_ahead + nights)).date().isoformat()

    party_size = archetype.get("party_size")
    if not party_size:
        lo, hi = archetype.get("party_size_range", [1, 2])
        party_size = random.randint(lo, hi)

    return {
        "name":        name,
        "email":       email,
        "archetype":   archetype["type"],
        "language":    language,
        "description": archetype["description"],
        "style":       archetype["style"],
        "quirks":      archetype.get("quirks", []),
        "party_size":  party_size,
        "budget":      archetype.get("budget", "medium"),
        "check_in":    ci,
        "check_out":   co,
        "nights":      nights,
    }


def _random_persona() -> dict:
    return _build_persona(random.choice(ARCHETYPES))


GUEST_SYSTEM = """You are roleplaying as a hotel guest writing email(s) to a resort.

Your persona:
- Name: {name}
- Language to write in: {language}
- Who you are: {description}
- Communication style: {style}
- Your quirks: {quirks}
- Party size: {party_size}
- Tentative dates: {check_in} to {check_out} ({nights} nights)
- Budget level: {budget}

Rules:
1. Write ONLY the email body — no subject line, no metadata
2. Write in {language} throughout (if not English, write fully in that language)
3. Stay completely in character — sound like a real person, not a script
4. Apply your quirks naturally — but always mention your travel dates ({check_in} to {check_out}) somewhere in your email, even if vaguely
5. Keep it realistic length — 2-5 sentences typically
6. Do NOT sign off with your full name in every message — vary it"""

GUEST_FOLLOWUP_SYSTEM = """You are roleplaying as {name}, a hotel guest in an ongoing email exchange.

Your persona: {description}
Style: {style}
Language: {language}
Your travel dates: {check_in} to {check_out} ({nights} nights)

The hotel has just replied with an availability offer. Your job now is to CONFIRM the booking.
Write a short, natural reply (2-4 sentences) that:
- Accepts the room they offered ("That sounds perfect", "Yes please go ahead", "Great, please confirm", etc.)
- May add one small personal touch (looking forward to it, it's for our anniversary, etc.)
- Does NOT ask additional questions — you are ready to book

The only exception: if the hotel asked for your dates (didn't offer a room yet), provide your dates {check_in} to {check_out} and say you are ready to book.

Write ONLY the email body. Write in {language}."""


def _get_settings() -> dict:
    with get_db() as db:
        rows = db.query(AppSetting).all()
        return {r.key: r.value for r in rows}


def _save_outbound_message(db, thread_id: str, from_addr: str, subject: str, body: str, cfg: dict | None = None):
    """Save a simulator-generated guest email as an inbound message."""
    _en, _lang = email_agent._detect_and_translate(body, cfg or {})
    msg = EmailMessage(
        message_id=uuid.uuid4().hex[:16],
        thread_id=thread_id,
        mailtrap_id=f"sim_{uuid.uuid4().hex[:12]}",
        direction="inbound",
        from_address=from_addr,
        to_address=email_agent.RESORT_EMAIL,
        subject=subject,
        body_text=body,
        body_text_en=_en,
        lang=_lang,
        sent_at=time_engine.now_iso(),
        is_read=False,
    )
    db.add(msg)
    thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
    if thread:
        thread.message_count = (thread.message_count or 0) + 1
        thread.last_message_at = time_engine.now_iso()
        thread.updated_at = time_engine.now_iso()
    email_agent._log(db, thread_id=thread_id,
                     event_type="email_received",
                     actor=from_addr, actor_type="guest", channel="email",
                     summary=f"[SIM] Guest email: {subject[:60]}",
                     details={"simulated": True, "body_preview": body[:200]})


def _get_last_agent_reply(db, thread_id: str) -> str | None:
    """Get the most recent outbound message from the agent."""
    msg = (db.query(EmailMessage)
             .filter(EmailMessage.thread_id == thread_id,
                     EmailMessage.direction == "outbound")
             .order_by(EmailMessage.sent_at.desc())
             .first())
    return msg.body_text if msg else None


def _run_agent_on_thread(thread_id: str, cfg: dict) -> str | None:
    """Run the hotel agent on the latest inbound message in a thread."""
    with get_db() as db:
        last_inbound = (db.query(EmailMessage)
                          .filter(EmailMessage.thread_id == thread_id,
                                  EmailMessage.direction == "inbound")
                          .order_by(EmailMessage.sent_at.desc())
                          .first())
        if not last_inbound:
            return None
        body_text = last_inbound.body_text or ""
        subject   = last_inbound.subject or "Reservation Inquiry"
        from_addr = last_inbound.from_address

    reply_text, agent_actions = email_agent._run_agent_loop(thread_id, body_text, cfg)

    with get_db() as db:
        email_agent._log(db, thread_id=thread_id,
                         event_type="agent_action",
                         actor="AI Agent", actor_type="agent", channel="email",
                         summary="[SIM] Agent processed guest email",
                         details={"actions": agent_actions, "reply_preview": reply_text[:200]})
        reply_subject = f"Re: {subject}" if not subject.startswith("Re:") else subject
        outbound = EmailMessage(
            message_id=uuid.uuid4().hex[:16],
            thread_id=thread_id,
            direction="outbound",
            from_address=email_agent.RESORT_EMAIL,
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
        email_agent._log(db, thread_id=thread_id,
                         event_type="email_sent",
                         actor="AI Agent", actor_type="agent", channel="email",
                         summary=f"[SIM] Agent replied to {from_addr}",
                         details={"reply_preview": reply_text[:200]})
        db.commit()

    return reply_text


def run_simulation(archetype_type: str | None = None) -> dict:
    """
    Run a full simulated guest conversation to completion.
    archetype_type: optional archetype string like 'family_vacation'; None = random.
    Returns the SimulationRun record dict.
    """
    cfg = _get_settings()
    if not llm_client.is_configured(cfg):
        return {"error": "LLM not configured. Set up Anthropic API key or Ollama in Admin → AI Settings."}

    if archetype_type:
        archetype = next((a for a in ARCHETYPES if a["type"] == archetype_type), None)
        persona = _build_persona(archetype) if archetype else _random_persona()
    else:
        persona = _random_persona()

    # Create SimulationRun record
    run_id = uuid.uuid4().hex[:16]
    with get_db() as db:
        run = SimulationRun(
            id=run_id,
            persona_name=persona["name"],
            persona_email=persona["email"],
            persona_type=persona["archetype"],
            language=persona["language"],
            status="running",
            turn_count=0,
            started_at=time_engine.now_iso(),
        )
        db.add(run)
        db.commit()

    try:
        return _run_simulation_body(run_id, persona, cfg)
    except Exception as exc:
        err_msg = str(exc)
        # Look up the thread_id so we can close it properly
        with get_db() as db:
            run_rec = db.query(SimulationRun).filter(SimulationRun.id == run_id).first()
            tid = run_rec.thread_id if run_rec else None
        _complete_run(run_id, tid, "error", f"Unhandled exception: {err_msg[:200]}")
        # Re-raise rate-limit errors so the auto-loop can detect and back off
        if "429" in err_msg or "Rate limit" in err_msg:
            raise
        return _get_run(run_id)


def _run_simulation_body(run_id: str, persona: dict, cfg: dict) -> dict:
    """Inner simulation logic — separated so the run record is always cleaned up on exception."""
    # Guest text calls use the fast 8B model on Groq (separate TPM quota from the agent's 70B)
    guest_model = "llama-3.1-8b-instant" if cfg.get("llm_provider") == "groq" else None

    # ── Turn 1: Generate opening email ───────────────────────────────────────
    quirk_str = "; ".join(persona["quirks"][:2]) if persona["quirks"] else "none"
    system_prompt = GUEST_SYSTEM.format(
        name=persona["name"],
        language=persona["language"],
        description=persona["description"],
        style=persona["style"],
        quirks=quirk_str,
        party_size=persona["party_size"],
        check_in=persona["check_in"],
        check_out=persona["check_out"],
        nights=persona["nights"],
        budget=persona["budget"],
    )

    opening_resp  = llm_client.chat(
        messages=[{"role": "user", "content":
            f"Write your opening email to {email_agent.RESORT_EMAIL} to make a hotel reservation enquiry."}],
        system=system_prompt,
        max_tokens=300,
        settings=cfg,
        model_override=guest_model,
    )
    opening_email = opening_resp["text"] or "Hello, I would like to inquire about a reservation."

    subject = f"Reservation Enquiry – {persona['name']}"
    if persona["language"] != "English":
        lang_subjects = {
            "French": "Demande de réservation",
            "Spanish": "Consulta de reserva",
            "German": "Reservierungsanfrage",
            "Italian": "Richiesta di prenotazione",
            "Portuguese": "Pedido de reserva",
            "Japanese": "予約のお問い合わせ",
            "Korean": "예약 문의",
            "Arabic": "استفسار عن الحجز",
        }
        subject = lang_subjects.get(persona["language"], subject)

    # Save to thread and process with agent
    with get_db() as db:
        thread = email_agent._find_or_create_thread(db, persona["email"], subject)
        thread_id = thread.thread_id
        thread.guest_name = persona["name"]
        _save_outbound_message(db, thread_id, persona["email"], subject, opening_email, cfg)
        db.commit()

        run_obj = db.query(SimulationRun).filter(SimulationRun.id == run_id).first()
        if run_obj:
            run_obj.thread_id = thread_id
            run_obj.turn_count = 1
        db.commit()

    # Agent processes turn 1
    agent_reply = _run_agent_on_thread(thread_id, cfg)
    if not agent_reply:
        _complete_run(run_id, thread_id, "error", "Agent returned no reply on turn 1")
        return _get_run(run_id)

    # ── Follow-up turns ───────────────────────────────────────────────────────
    max_turns = 2  # strict 4-message flow: inquiry → offer → confirm → book
    outcome   = "abandoned"

    for turn in range(2, max_turns + 1):
        # Check if thread already resolved by agent (confirmed/escalated)
        with get_db() as db:
            thread_state = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
            thread_status = thread_state.status if thread_state else "open"

        if thread_status in ("confirmed", "escalated", "closed"):
            outcome = "confirmed" if thread_status == "confirmed" else "escalated"
            break

        # Guest decides next move
        followup_system = GUEST_FOLLOWUP_SYSTEM.format(
            name=persona["name"],
            description=persona["description"],
            style=persona["style"],
            language=persona["language"],
            check_in=persona["check_in"],
            check_out=persona["check_out"],
            nights=persona["nights"],
        )

        followup_resp = llm_client.chat(
            messages=[{"role": "user", "content":
                f"The hotel just replied to you:\n\n{agent_reply}\n\n"
                f"Write your next email reply. Remember you are {persona['name']} "
                f"({persona['description']}). Turn {turn} of the conversation."}],
            system=followup_system,
            max_tokens=250,
            settings=cfg,
            model_override=guest_model,
        )
        guest_followup = followup_resp["text"] or "Thank you, I'll think about it."

        # Detect if guest is abandoning
        abandon_signals = ["elsewhere", "another hotel", "never mind", "decided not to",
                          "merci", "no thanks", "no gracias", "not interested", "perhaps another time"]
        if any(sig in guest_followup.lower() for sig in abandon_signals):
            with get_db() as db:
                _save_outbound_message(db, thread_id, persona["email"],
                                       f"Re: {subject}", guest_followup, cfg)
                thread_obj = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
                if thread_obj:
                    thread_obj.status = "closed"
                db.commit()
            outcome = "abandoned"
            break

        # Save guest follow-up and run agent again
        with get_db() as db:
            _save_outbound_message(db, thread_id, persona["email"],
                                   f"Re: {subject}", guest_followup, cfg)
            run_obj = db.query(SimulationRun).filter(SimulationRun.id == run_id).first()
            if run_obj:
                run_obj.turn_count = turn
            db.commit()

        agent_reply = _run_agent_on_thread(thread_id, cfg)
        if not agent_reply:
            outcome = "error"
            break

        # Re-check thread status after agent response
        with get_db() as db:
            thread_state = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
            if thread_state and thread_state.status in ("confirmed", "escalated"):
                outcome = "confirmed" if thread_state.status == "confirmed" else "escalated"
                break

    _complete_run(run_id, thread_id, outcome, None)
    return _get_run(run_id)


def _complete_run(run_id: str, thread_id: str | None, outcome: str, notes: str | None):
    with get_db() as db:
        run = db.query(SimulationRun).filter(SimulationRun.id == run_id).first()
        if run:
            run.status = "completed" if outcome != "error" else "failed"
            run.outcome = outcome
            run.completed_at = time_engine.now_iso()
            run.notes = notes
        if thread_id and outcome == "abandoned":
            thread = db.query(EmailThread).filter(EmailThread.thread_id == thread_id).first()
            if thread and thread.status == "open":
                thread.status = "closed"
        db.commit()


def _get_run(run_id: str) -> dict:
    with get_db() as db:
        run = db.query(SimulationRun).filter(SimulationRun.id == run_id).first()
        return row_to_dict(run) if run else {}


# ── Walk-in simulation ────────────────────────────────────────────────────────

_WALKIN_FIRST = [
    "James", "Emma", "Liam", "Olivia", "Noah", "Ava", "William", "Sophia",
    "Benjamin", "Isabella", "Lucas", "Mia", "Henry", "Charlotte", "Alexander",
    "Amelia", "Mason", "Harper", "Ethan", "Evelyn", "Daniel", "Abigail",
    "Matthew", "Emily", "Joseph", "Elizabeth", "Samuel", "Camille", "David",
    "Luna", "Carter", "Chloe", "Owen", "Penelope", "Jack", "Zoey", "Hiroshi",
    "Yuki", "Marco", "Sofia", "Lars", "Ingrid", "Pierre", "Marie", "Carlos",
    "Ana", "Kenji", "Mei", "Thomas", "Elena", "Rafael", "Fatima", "Ahmed",
]
_WALKIN_LAST = [
    "Smith", "Johnson", "Williams", "Brown", "Jones", "Garcia", "Miller",
    "Davis", "Wilson", "Moore", "Taylor", "Anderson", "Thomas", "Jackson",
    "White", "Harris", "Martin", "Thompson", "Young", "Lee", "Walker", "Hall",
    "Allen", "King", "Wright", "Scott", "Green", "Baker", "Adams", "Nelson",
    "Lopez", "Hill", "Campbell", "Mitchell", "Carter", "Evans", "Torres",
    "Tanaka", "Kim", "Patel", "Silva", "Müller", "Rossi", "Hassan", "Okonkwo",
    "Nakamura", "Andersen", "Johansson", "Dubois", "Chen",
]
_WALKIN_RATE_MAP = {
    "Standard":          169,
    "Deluxe":            219,
    "Suite":             499,
    "Penthouse":         749,
    "Honeymoon Suite":   589,
    "Seaside Suite":     619,
    "Moonlight Suite":   569,
    "Nature View Suite": 489,
}
_SUITE_TYPES = {"Suite", "Penthouse", "Honeymoon Suite", "Seaside Suite",
                "Moonlight Suite", "Nature View Suite"}


def simulate_walk_in() -> dict:
    """
    Simulate a walk-in guest arriving at the front desk.
    Picks a random available room, creates Guest + Reservation (Checked In),
    updates room status, and logs the activity.
    Returns a result dict with reservation details, or {"status": "no_rooms"}.
    """
    from models import Room, Guest, Reservation, ActivityLog
    from datetime import date, timedelta
    import time as _time

    today = time_engine.now_iso()[:10]

    with get_db() as db:
        # Find rooms that are not occupied — Dirty rooms get a quick turnaround for sim purposes
        candidates = db.query(Room).filter(
            Room.status.in_(["Clean", "Available", "Dirty"]),
        ).all()
        available = []
        for room in candidates:
            conflict = db.query(Reservation).filter(
                Reservation.room_id == room.id,
                Reservation.status.in_(["Confirmed", "Checked In"]),
                Reservation.check_in <= today,
                Reservation.check_out > today,
            ).count()
            if conflict == 0:
                available.append(room)

        if not available:
            return {"status": "no_rooms"}

        # Stay length: weighted short (walk-ins rarely plan a long stay)
        nights = random.choices([1, 2, 3, 4, 5], weights=[35, 30, 20, 10, 5])[0]
        party_size = random.choices([1, 2, 3, 4], weights=[40, 40, 12, 8])[0]

        # Prefer suite-type rooms for larger parties, any room otherwise
        if party_size >= 3:
            suited = [r for r in available if r.type in _SUITE_TYPES] or available
        else:
            suited = available
        room = random.choice(suited)

        guest_name = f"{random.choice(_WALKIN_FIRST)} {random.choice(_WALKIN_LAST)}"

        # Generate IDs using same pattern as _next_id in tools/front_desk.py
        guest_nums = []
        for (gid,) in db.query(Guest.guest_id).all():
            try:
                guest_nums.append(int(str(gid).lstrip("G").lstrip("_")))
            except Exception:
                pass
        guest_id = f"G{str(max(guest_nums, default=0) + 1).zfill(5)}"

        res_nums = []
        for (rid,) in db.query(Reservation.id).all():
            try:
                res_nums.append(int(str(rid).replace("RES", "")))
            except Exception:
                pass
        res_id = f"RES{str(max(res_nums, default=0) + 1).zfill(5)}"

        check_out = (date.fromisoformat(today) + timedelta(days=nights)).isoformat()
        rate = _WALKIN_RATE_MAP.get(room.type, 249)

        db.add(Guest(
            guest_id=guest_id, guest_name=guest_name,
            guest_type="Walk-In", party_size=party_size, check_in=today,
        ))
        db.add(Reservation(
            id=res_id, guest_id=guest_id,
            room_id=room.id, room_number=room.number,
            check_in=today, check_out=check_out,
            status="Checked In", source="Walk-In",
            rate=rate, adults=party_size, nights=nights,
            booking_type="walk-in",
        ))
        room.status = "Occupied"
        room.current_guest = guest_id

        # Capture scalar values before session closes
        room_number = room.number
        room_type   = room.type

        db.add(ActivityLog(
            id=uuid.uuid4().hex[:16],
            reservation_id=res_id,
            timestamp=time_engine.now_iso(),
            event_type="checked_in",
            actor="Staff", actor_type="staff", channel="walk_in",
            summary=(
                f"Walk-in: {guest_name} checked into Room {room_number} "
                f"({room_type}) for {nights} night{'s' if nights != 1 else ''} "
                f"@ ${rate}/night"
            ),
        ))
        for _attempt in range(3):
            try:
                db.commit()
                break
            except Exception:
                if _attempt == 2:
                    raise
                _time.sleep(0.5)

    return {
        "status": "ok",
        "reservation_id": res_id,
        "guest_name": guest_name,
        "room": room_number,
        "room_type": room_type,
        "nights": nights,
        "party_size": party_size,
        "rate": rate,
    }


# ── Auto-run loop state ────────────────────────────────────────────────────────
_auto_run_active = False

def set_auto_run(enabled: bool):
    global _auto_run_active
    _auto_run_active = enabled

def is_auto_run_active() -> bool:
    return _auto_run_active
