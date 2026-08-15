"""
Backfill body_text_en and lang for all email_messages where body_text_en IS NULL
and body_text contains non-ASCII characters.

Uses batch LLM calls (BATCH_SIZE messages per call) to minimise API overhead.
Processes inbound messages first, then outbound.

Usage:
    python backfill_translations.py           # all messages
    python backfill_translations.py --dry-run # count only, no DB writes
"""
import sys, json, re, time, argparse
sys.path.insert(0, r"C:\Users\mark.vergel.ramirez\Desktop\Bench\claude\hotel-resort-manager-v0")

from database import get_db
from models import EmailMessage, AppSetting
import llm_client

BATCH_SIZE   = 8    # messages per LLM call
DELAY_SEC    = 3    # seconds between batches (rate-limit buffer)
MAX_CHARS    = 2000 # truncate body for translation input


def _safe_parse_json_array(raw: str) -> list:
    """Parse a JSON array from LLM output, tolerating literal control chars inside strings."""
    start, end = raw.find("["), raw.rfind("]") + 1
    if start == -1 or end <= 0:
        return []
    chunk = raw[start:end]
    # Escape any literal control characters (newlines, tabs, etc.) inside string values
    chunk = re.sub(r'(?<!\\)[\x00-\x1f]', lambda m: repr(m.group())[1:-1], chunk)
    return json.loads(chunk)


def _batch_translate(items: list[dict], cfg: dict) -> list[dict]:
    """
    items = [{"idx": int, "text": str}, ...]
    Returns [{"idx": int, "language": str, "is_english": bool, "translation": str}, ...]
    """
    payload = json.dumps(items, ensure_ascii=False)
    resp = llm_client.chat(
        messages=[{"role": "user", "content": payload}],
        system=(
            "You are a language detection and translation service.\n"
            "Input: JSON array of {idx, text}.\n"
            "For each item detect the language and translate to English if not English.\n"
            "Reply ONLY with a valid JSON array — no markdown, no explanation, no line breaks inside string values:\n"
            '[{"idx":0,"language":"<name>","is_english":<true|false>,"translation":"<English text as single line>"},...]\n'
            "If text is already English set is_english:true and copy text verbatim as translation."
        ),
        max_tokens=4096,
        settings=cfg,
    )
    raw = (resp.get("text") or "").strip()
    return _safe_parse_json_array(raw)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    # Load LLM config from DB
    with get_db() as db:
        cfg = {r.key: r.value for r in db.query(AppSetting).all()}

    # Groq is fast and reliable for batch translation; override if Ollama is set
    # (Ollama may not be running or may time out on large batches)
    if cfg.get("llm_provider") == "ollama" and cfg.get("groq_api_key"):
        print("Ollama is active provider but Groq key is set — using Groq for backfill")
        cfg = dict(cfg)
        cfg["llm_provider"] = "groq"

    if not llm_client.is_configured(cfg):
        print("ERROR: LLM not configured in Admin → AI Settings")
        sys.exit(1)

    print(f"Using provider: {cfg.get('llm_provider')}  model: {cfg.get('groq_model') or cfg.get('ollama_model') or cfg.get('claude_model')}")

    # Fetch all messages that need translation
    with get_db() as db:
        rows = db.query(EmailMessage).filter(
            EmailMessage.body_text_en == None,
            EmailMessage.body_text    != None,
        ).all()
        to_process = [
            {"message_id": m.message_id, "body_text": m.body_text, "direction": m.direction}
            for m in rows
            if any(ord(c) > 127 for c in (m.body_text or ""))
        ]

    # inbound first
    to_process.sort(key=lambda m: (0 if m["direction"] == "inbound" else 1))

    total = len(to_process)
    print(f"Messages to backfill: {total} ({sum(1 for m in to_process if m['direction']=='inbound')} inbound, "
          f"{sum(1 for m in to_process if m['direction']=='outbound')} outbound)")

    if args.dry_run:
        print("Dry run — no DB writes.")
        return

    processed = skipped = errors = 0
    total_batches = (total + BATCH_SIZE - 1) // BATCH_SIZE

    for batch_num, batch_start in enumerate(range(0, total, BATCH_SIZE), start=1):
        batch = to_process[batch_start:batch_start + BATCH_SIZE]
        items = [
            {"idx": i, "text": (m["body_text"] or "")[:MAX_CHARS]}
            for i, m in enumerate(batch)
        ]

        print(f"\nBatch {batch_num}/{total_batches} — {len(batch)} msgs ...", end=" ", flush=True)
        try:
            results = _batch_translate(items, cfg)
        except Exception as exc:
            print(f"ERROR: {exc}")
            errors += len(batch)
            time.sleep(10)
            continue

        result_map = {r["idx"]: r for r in results}

        with get_db() as db:
            for i, msg_info in enumerate(batch):
                r = result_map.get(i)
                if not r:
                    print(f"\n  [{i}] no result for {msg_info['message_id'][:8]}")
                    skipped += 1
                    continue

                msg = db.query(EmailMessage).filter(
                    EmailMessage.message_id == msg_info["message_id"]
                ).first()
                if not msg:
                    skipped += 1
                    continue

                if r.get("is_english"):
                    msg.lang = "English"
                    # body_text_en stays None — frontend will skip on lang=="English"
                else:
                    translation = (r.get("translation") or "").strip()
                    lang        = (r.get("language")    or "Unknown").strip()
                    if translation:
                        msg.body_text_en = translation
                        msg.lang         = lang
                    else:
                        skipped += 1
                        continue

                processed += 1
            db.commit()

        print(f"ok — {processed} done so far")

        if batch_start + BATCH_SIZE < total:
            time.sleep(DELAY_SEC)

    print(f"\n{'='*50}")
    print(f"Done.  processed={processed}  skipped={skipped}  errors={errors}")


if __name__ == "__main__":
    main()
