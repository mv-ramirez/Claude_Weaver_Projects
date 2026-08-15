"""
Dual-time engine
================
Two clock modes, switchable at runtime:

  hotel   -- hotel world time (12x speed).
              Anchored: real 2026-07-21T00:00:00Z  ==  world 2026-07-21T00:00:00Z
              Every real second advances hotel world time by 12 seconds.

  real    -- real-world UTC clock (datetime.now(timezone.utc)).

Call toggle() or set_mode('hotel'|'real') to switch.
The active mode is persisted to data/time_mode.json so it survives restarts.

Public API
----------
  now()        -> datetime   current datetime in active mode
  now_iso()    -> str        ISO-8601 string of now()
  hotel_time() -> datetime   hotel world time regardless of mode
  real_time()  -> datetime   real UTC time regardless of mode
  toggle()     -> dict       flip mode; returns status()
  set_mode(m)  -> dict       set mode explicitly; returns status()
  status()     -> dict       both clocks + active mode metadata
"""

import json
from datetime import datetime, timezone
from pathlib import Path

# Anchor: the moment the simulation began (same instant in both clocks)
_ANCHOR_REAL  = datetime(2026, 7, 21, 0, 0, 0, tzinfo=timezone.utc)
_ANCHOR_WORLD = datetime(2026, 7, 21, 0, 0, 0, tzinfo=timezone.utc)
_SPEED        = 12   # hotel world seconds per real second

_STATE_FILE  = Path(__file__).parent / "data" / "time_mode.json"
_VALID_MODES = {"hotel", "real"}

_mode: str = "hotel"   # module-level singleton


def _load() -> None:
    global _mode
    try:
        _mode = json.loads(_STATE_FILE.read_text()).get("mode", "hotel")
        if _mode not in _VALID_MODES:
            _mode = "hotel"
    except Exception:
        _mode = "hotel"


def _save() -> None:
    _STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
    _STATE_FILE.write_text(json.dumps({"mode": _mode}))


_load()   # apply persisted choice on import


# Read-only clocks ─────────────────────────────────────────────────────────────

def hotel_time() -> datetime:
    """Hotel world time -- always computed at 12x speed, regardless of active mode."""
    elapsed_real  = datetime.now(timezone.utc) - _ANCHOR_REAL
    elapsed_world = elapsed_real * _SPEED
    return _ANCHOR_WORLD + elapsed_world


def real_time() -> datetime:
    """Real UTC time -- system clock, regardless of active mode."""
    return datetime.now(timezone.utc)


def now() -> datetime:
    """Current time in the active mode (hotel or real)."""
    return hotel_time() if _mode == "hotel" else real_time()


def now_iso() -> str:
    """ISO-8601 string of now()."""
    return now().isoformat()


# Toggle / set ─────────────────────────────────────────────────────────────────

def toggle() -> dict:
    """Flip the active mode between 'hotel' and 'real'. Persists the change."""
    global _mode
    _mode = "real" if _mode == "hotel" else "hotel"
    _save()
    return status()


def set_mode(mode: str) -> dict:
    """Explicitly set the active mode. Raises ValueError for unknown modes."""
    global _mode
    if mode not in _VALID_MODES:
        raise ValueError(f"Unknown mode {mode!r}. Use 'hotel' or 'real'.")
    _mode = mode
    _save()
    return status()


# Status snapshot ──────────────────────────────────────────────────────────────

def status() -> dict:
    ht = hotel_time()
    rt = real_time()
    return {
        "active_mode":      _mode,
        "hotel_world_time": ht.isoformat(),
        "real_world_time":  rt.isoformat(),
        "speed_multiplier": _SPEED,
        "anchor_real":      _ANCHOR_REAL.isoformat(),
        "anchor_world":     _ANCHOR_WORLD.isoformat(),
        "description": (
            f"Hotel world time runs {_SPEED}x faster than real time. "
            f"Active clock: {'hotel world' if _mode == 'hotel' else 'real world'}."
        ),
    }
