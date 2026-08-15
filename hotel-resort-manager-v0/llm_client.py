"""
Unified LLM client — supports Anthropic Claude, Ollama (local), and Groq.

All callers use chat() with OpenAI-compatible message format:
  {"role": "user"|"assistant", "content": "..."}
  {"role": "assistant", "content": None, "tool_calls": [...]}   # assistant called a tool
  {"role": "tool", "tool_call_id": "...", "content": "..."}     # tool result

Returns:
  {"text": str|None, "tool_calls": [{"id","name","input"}], "stop_reason": str}
"""
import json


def chat(messages: list, system: str, tools: list = None,
         max_tokens: int = 1024, settings: dict = None,
         model_override: str = None) -> dict:
    """Call the configured LLM. model_override replaces the model key for this call only."""
    cfg = settings or {}
    if model_override:
        cfg = dict(cfg)
        cfg["groq_model"] = model_override
        cfg["claude_model"] = model_override
        cfg["ollama_model"] = model_override
    provider = cfg.get("llm_provider", "anthropic")
    if provider == "ollama":
        return _call_ollama(messages, system, tools, max_tokens, cfg)
    if provider == "groq":
        return _call_groq(messages, system, tools, max_tokens, cfg)
    return _call_anthropic(messages, system, tools, max_tokens, cfg)


# ── Anthropic ─────────────────────────────────────────────────────────────────

def _call_anthropic(messages, system, tools, max_tokens, cfg):
    import anthropic
    client = anthropic.Anthropic(api_key=cfg.get("claude_api_key", ""))
    model  = cfg.get("claude_model", "claude-sonnet-4-5")

    ant_msgs = _to_anthropic_messages(messages)
    kwargs   = dict(model=model, max_tokens=max_tokens, system=system, messages=ant_msgs)
    if tools:
        kwargs["tools"] = tools  # already in Anthropic format

    resp = client.messages.create(**kwargs)

    text = " ".join(b.text for b in resp.content if b.type == "text").strip()
    tool_calls = [
        {"id": b.id, "name": b.name, "input": b.input}
        for b in resp.content if b.type == "tool_use"
    ]
    return {
        "text": text or None,
        "tool_calls": tool_calls,
        "stop_reason": "tool_use" if tool_calls else "end_turn",
    }


def _to_anthropic_messages(messages: list) -> list:
    """Convert OpenAI-format messages → Anthropic format."""
    result = []
    pending_tool_results = []

    for msg in messages:
        role = msg["role"]

        if role == "tool":
            pending_tool_results.append({
                "type": "tool_result",
                "tool_use_id": msg["tool_call_id"],
                "content": str(msg["content"]),
            })
            continue

        # Flush buffered tool results before any non-tool message
        if pending_tool_results:
            result.append({"role": "user", "content": pending_tool_results})
            pending_tool_results = []

        if role == "system":
            continue  # system is passed separately to Anthropic

        if role == "user":
            result.append({"role": "user", "content": msg.get("content") or ""})

        elif role == "assistant":
            tcs = msg.get("tool_calls") or []
            if tcs:
                content = []
                if msg.get("content"):
                    content.append({"type": "text", "text": msg["content"]})
                for tc in tcs:
                    fn   = tc.get("function", {})
                    args = fn.get("arguments", "{}")
                    content.append({
                        "type":  "tool_use",
                        "id":    tc["id"],
                        "name":  fn.get("name", ""),
                        "input": json.loads(args) if isinstance(args, str) else args,
                    })
                result.append({"role": "assistant", "content": content})
            else:
                result.append({"role": "assistant", "content": msg.get("content") or ""})

    if pending_tool_results:
        result.append({"role": "user", "content": pending_tool_results})

    return result


# ── OpenAI-compatible (shared by Ollama and Groq) ─────────────────────────────

def _call_openai_compat(messages, system, tools, max_tokens, base_url, api_key, model):
    try:
        from openai import OpenAI
        import httpx
    except ImportError:
        raise RuntimeError("openai package required: pip install openai")

    client = OpenAI(
        base_url=base_url,
        api_key=api_key,
        http_client=httpx.Client(timeout=httpx.Timeout(120.0, connect=30.0)),
    )
    all_msgs = [{"role": "system", "content": system}] + messages

    kwargs = dict(model=model, max_tokens=max_tokens, messages=all_msgs)
    if tools:
        kwargs["tools"]       = _anthropic_tools_to_openai(tools)
        kwargs["tool_choice"] = "auto"

    resp = client.chat.completions.create(**kwargs)
    msg  = resp.choices[0].message

    text = (msg.content or "").strip()
    tool_calls = []
    for tc in (msg.tool_calls or []):
        try:
            inp = json.loads(tc.function.arguments)
        except Exception:
            inp = {}
        tool_calls.append({"id": tc.id, "name": tc.function.name, "input": inp})

    return {
        "text": text or None,
        "tool_calls": tool_calls,
        "stop_reason": "tool_use" if tool_calls else "end_turn",
    }


def _call_ollama(messages, system, tools, max_tokens, cfg):
    base_url = cfg.get("ollama_base_url", "http://localhost:11434").rstrip("/")
    if not base_url.endswith("/v1"):
        base_url += "/v1"
    model = cfg.get("ollama_model", "qwen2.5:7b")
    return _call_openai_compat(messages, system, tools, max_tokens, base_url, "ollama", model)


def _call_groq(messages, system, tools, max_tokens, cfg):
    api_key = cfg.get("groq_api_key", "")
    if not api_key:
        raise RuntimeError("Groq API key not configured — add it in Admin → AI Settings")
    model = cfg.get("groq_model", "llama-3.3-70b-versatile")
    return _call_openai_compat(messages, system, tools, max_tokens,
                               "https://api.groq.com/openai/v1", api_key, model)


def _anthropic_tools_to_openai(tools: list) -> list:
    return [
        {
            "type": "function",
            "function": {
                "name":        t["name"],
                "description": t["description"],
                "parameters":  t["input_schema"],
            },
        }
        for t in tools
    ]


# ── Helper: build assistant tool-call message (OpenAI format) ────────────────

def make_tool_call_message(text: str | None, tool_calls: list) -> dict:
    """Build the assistant message to append after a tool_use response."""
    return {
        "role": "assistant",
        "content": text,
        "tool_calls": [
            {
                "id":   tc["id"],
                "type": "function",
                "function": {
                    "name":      tc["name"],
                    "arguments": json.dumps(tc["input"]),
                },
            }
            for tc in tool_calls
        ],
    }


def make_tool_result_messages(tool_calls: list, results: list[str]) -> list:
    """Build tool result messages (one per tool call)."""
    return [
        {"role": "tool", "tool_call_id": tc["id"], "content": result}
        for tc, result in zip(tool_calls, results)
    ]


def is_configured(settings: dict) -> bool:
    """Return True if the selected provider has enough config to make a call."""
    provider = settings.get("llm_provider", "anthropic")
    if provider == "ollama":
        return bool(settings.get("ollama_base_url") or settings.get("ollama_model"))
    if provider == "groq":
        return bool(settings.get("groq_api_key"))
    return bool(settings.get("claude_api_key"))
