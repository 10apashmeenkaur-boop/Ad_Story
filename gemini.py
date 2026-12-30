"""Gemini API integration for product understanding and competitor suggestions."""

import json
import os
import re
import time
from pathlib import Path
from typing import Any, Literal

import httpx
from bs4 import BeautifulSoup
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

ENV_PATH = Path(__file__).resolve().parent / ".env"
load_dotenv(ENV_PATH)

GEMINI_MODEL = "gemini-3.5-flash-lite"
FALLBACK_MODELS = [
    GEMINI_MODEL,
    "gemini-3.7-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-3.1-flash-lite",
]
MAX_URL_TEXT_CHARS = 4000


class CompetitorItem(BaseModel):
    brand: str = Field(description="Competitor brand name")
    reason: str = Field(description="Concise one-line reason why this brand is a direct competitor")


class CompetitorResponse(BaseModel):
    product_summary: str = Field(description="One-sentence summary of what the product is and its positioning")
    competitors: list[CompetitorItem] = Field(
        min_length=3,
        max_length=3,
        description="Exactly 3 distinct direct competitor brands",
    )


class AdAnalysis(BaseModel):
    hook: str = Field(description="Opening 0-3s visual and audio hook")
    actions: str = Field(description="Key visual scenes, product demos, and creator/talent actions")
    voiceover: str = Field(description="Spoken script, on-screen text, or audio/music summary")
    offer: str = Field(description="Main value proposition, discount, or offer highlighted")
    cta: str = Field(description="Call to action at the end or in captions")
    language: str = Field(description="Primary spoken/written language of the ad, e.g. English, Hindi, Hinglish")
    visual_style: str = Field(description="Background, setting, and visual production style")
    on_screen_text: str = Field(description="Key on-screen text overlays or captions shown in the video")
    target_audience: str = Field(default="", description="Likely target audience for this ad")


class RelevanceCheck(BaseModel):
    is_relevant: Literal["yes", "no"] = Field(
        description="Whether this ad is promoting a product in the target product category ('yes' or 'no')"
    )
    reason: str = Field(description="One-sentence reason referencing the ad text and/or video content")


class IdeaItem(BaseModel):
    id: int = Field(description="1, 2, or 3")
    title: str = Field(description="Short title for the ad idea")
    hook: str = Field(description="Opening 0-3s hook")
    concept: str = Field(description="Core creative concept in 2-3 sentences")
    cta: str = Field(description="Closing call to action")
    inspired_by: list[str] = Field(description="Which competitor ads/brands inspired this idea")


class IdeasResponse(BaseModel):
    ideas: list[IdeaItem] = Field(description="Exactly 3 distinct ad ideas")


class ApprovedVideoPlan(BaseModel):
    script: str = Field(description="Complete 8-second ad script")
    voiceover: str = Field(description="Exact voiceover lines")
    shot_list: list[str] = Field(description="Shot-by-shot list with timings summing to 8 seconds")
    video_prompt: str = Field(
        description="Detailed 9:16, 8-second video generation prompt referencing the user's product photo"
    )


class PageDecision(BaseModel):
    selected_page_ids: list[str] = Field(
        default_factory=list,
        description="Page IDs that genuinely belong to the target brand's official advertiser page(s)",
    )
    reason: str = Field(description="One-sentence explanation of which page was chosen or why none matched")


class MakeAdDraft(BaseModel):
    script: str = Field(description="Complete script matching the chosen duration")
    voiceover: str = Field(description="Exact voiceover lines (or 'None' if no voiceover)")
    shot_list: list[str] = Field(description="Shot-by-shot list with timings summing to the chosen duration")
    veo_prompt: str = Field(
        description="One self-contained Veo video prompt for the chosen aspect ratio and duration, referencing the attached product photo"
    )


def fetch_url_text(url: str) -> tuple[str, str | None]:
    """Fetch and extract readable text from a product URL.

    Returns (extracted_text, warning_message). Never raises on network/HTTP errors.
    """
    if not url or not url.strip():
        return "", "No product URL provided."

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
        )
    }

    try:
        with httpx.Client(timeout=5.0, follow_redirects=True, headers=headers) as client:
            resp = client.get(url.strip())
            resp.raise_for_status()
    except Exception:
        # Fallback to Jina Reader for sites that return 403/429 to direct requests
        try:
            with httpx.Client(timeout=6.0, follow_redirects=True) as client:
                jina_resp = client.get(f"https://r.jina.ai/{url.strip()}")
                if jina_resp.status_code == 200 and jina_resp.text.strip():
                    return jina_resp.text.strip()[:MAX_URL_TEXT_CHARS], None
        except Exception:
            pass
        return "", "Could not read that product page directly; continuing with your brand and category."

    content_type = resp.headers.get("content-type", "")
    if "html" not in content_type.lower() and "text" not in content_type.lower():
        return "", f"Product URL returned non-HTML content ({content_type}). Continuing without page text."

    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()

    title = soup.title.string.strip() if soup.title and soup.title.string else ""
    meta_desc = ""
    meta_tag = soup.find("meta", attrs={"name": "description"})
    if meta_tag and meta_tag.get("content"):
        meta_desc = meta_tag["content"].strip()

    body_text = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))
    parts = [p for p in [f"Title: {title}" if title else "", f"Meta: {meta_desc}" if meta_desc else "", body_text] if p]
    combined = "\n".join(parts)[:MAX_URL_TEXT_CHARS]

    if not combined:
        return "", "Product URL loaded, but no readable text was found. Continuing without page text."

    return combined, None


def _get_client() -> genai.Client:
    load_dotenv(ENV_PATH, override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise ValueError("GEMINI_API_KEY is missing or still set to the placeholder in .env.")
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=15_000))


def _is_transient_error(exc: Exception) -> bool:
    msg = str(exc).upper()
    return any(code in msg for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "DEADLINE_EXCEEDED"))


def _generate_with_retry(
    client: genai.Client,
    contents: list[Any],
    config: types.GenerateContentConfig,
) -> tuple[Any, str]:
    """Call Gemini with fast fallback to gemini-3.5-flash-lite on 503/429 spikes."""
    last_exc: Exception | None = None
    for idx, model_name in enumerate(FALLBACK_MODELS):
        delays = (0.0,) if idx == 0 else (0.0, 1.0)
        for delay in delays:
            if delay > 0:
                time.sleep(delay)
            try:
                resp = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
                return resp, model_name
            except Exception as exc:
                last_exc = exc
                if not _is_transient_error(exc):
                    raise
    if last_exc:
        raise last_exc
    raise RuntimeError("Gemini request failed with no response.")


def suggest_competitors(
    brand: str,
    product_url: str,
    description: str,
    country: str,
    photo_bytes: bytes | None = None,
    photo_mime: str | None = None,
    url_text: str = "",
) -> dict[str, Any]:
    """Use Gemini to understand the product and suggest 3 competitor brands."""
    client = _get_client()

    prompt = (
        "You are a performance marketing strategist researching video ads.\n"
        "Analyze the product below and suggest exactly 3 direct competitor brands that sell similar "
        "products in the target country and are likely to run social/video ads.\n\n"
        f"Brand: {brand}\n"
        f"Target Country: {country}\n"
        f"Product URL: {product_url}\n"
        f"User Description: {description}\n"
    )
    if url_text:
        prompt += f"\nExtracted Product Page Text:\n{url_text}\n"
    else:
        prompt += "\nProduct Page Text: (unavailable)\n"

    prompt += (
        "\nReturn a JSON object with:\n"
        "- product_summary: one concise sentence summarizing the product and category.\n"
        "- competitors: array of exactly 3 items, each with 'brand' (brand name only) and "
        "'reason' (one short sentence explaining why they compete)."
    )

    contents: list[Any] = [prompt]
    if photo_bytes:
        mime = photo_mime or "image/jpeg"
        contents.append(types.Part.from_bytes(data=photo_bytes, mime_type=mime))

    response, _ = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=CompetitorResponse,
            temperature=0.4,
        ),
    )

    if not response.text:
        raise RuntimeError("Gemini returned an empty response.")

    data = json.loads(response.text)
    parsed = CompetitorResponse.model_validate(data)
    return parsed.model_dump()


def _load_video_bytes(video_url: str) -> tuple[bytes, str]:
    """Load video bytes from local /uploads/ path or remote http(s) URL."""
    base_dir = Path(__file__).resolve().parent
    if video_url.startswith("/uploads/"):
        data_root = Path("/tmp/ad_studio_data") if os.getenv("VERCEL") else (base_dir / "data")
        local_path = data_root / video_url.lstrip("/")
        if not local_path.exists():
            raise FileNotFoundError(f"Uploaded video not found: {local_path.name}")
        return local_path.read_bytes(), "video/mp4"

    with httpx.Client(timeout=45.0, follow_redirects=True) as client:
        resp = client.get(video_url)
        resp.raise_for_status()
        mime = (resp.headers.get("content-type") or "video/mp4").split(";")[0].strip()
        if not mime.startswith("video/"):
            mime = "video/mp4"
        return resp.content, mime


def extract_hashtags(text: str) -> list[str]:
    """Extract unique hashtags from ad text preserving order."""
    seen: set[str] = set()
    tags: list[str] = []
    for tag in re.findall(r"#\w+", text or ""):
        low = tag.lower()
        if low not in seen:
            seen.add(low)
            tags.append(tag)
    return tags


def has_complete_analysis(ad: dict[str, Any]) -> bool:
    """Return True if ad already has all required Phase 4/5 analysis fields."""
    an = ad.get("analysis")
    if not isinstance(an, dict):
        return False
    required = ("hook", "actions", "voiceover", "offer", "cta", "language", "visual_style", "on_screen_text", "model_used")
    return all(k in an for k in required)


def analyse_video_ad(
    ad: dict[str, Any],
    product_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Analyse a single competitor video ad with Gemini and record which model analysed it."""
    video_url = (ad.get("video_url") or "").strip()
    if not video_url:
        raise ValueError("Ad has no video_url.")

    video_bytes, video_mime = _load_video_bytes(video_url)
    client = _get_client()

    context_line = ""
    if product_context:
        context_line = (
            f"Target product context: {product_context.get('brand', '')} — "
            f"{product_context.get('description', '')}\n"
        )

    ad_copy = ad.get("ad_copy", "")
    prompt = (
        "You are a senior performance creative strategist analysing a competitor's video ad.\n"
        f"{context_line}"
        f"Competitor Brand: {ad.get('brand', '')}\n"
        f"Advertiser Page: {ad.get('page_name', '')}\n"
        f"Ad Copy: {ad_copy}\n"
        f"CTA Button: {ad.get('cta', '')}\n\n"
        "Watch the video and extract:\n"
        "- hook: what happens in the first 3 seconds visually and audibly to stop the scroll\n"
        "- actions: key visual scenes, transitions, and product demonstrations\n"
        "- voiceover: spoken dialogue, narration, or audio/music summary\n"
        "- offer: the core value proposition, price, discount, or promise\n"
        "- cta: the closing call-to-action\n"
        "- language: primary language spoken or shown (e.g., English, Hindi, Hinglish)\n"
        "- visual_style: background setting and visual style (e.g., bright kitchen counter, UGC handheld, studio demo)\n"
        "- on_screen_text: key text overlays or captions visible in the video\n"
        "- target_audience: who this ad appears to target\n"
    )

    contents: list[Any] = [
        prompt,
        types.Part.from_bytes(data=video_bytes, mime_type=video_mime),
    ]

    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=AdAnalysis,
            temperature=0.3,
        ),
    )

    if not response.text:
        raise RuntimeError("Gemini returned an empty response for video analysis.")

    parsed = AdAnalysis.model_validate(json.loads(response.text))
    result = parsed.model_dump()
    result["hashtags"] = ", ".join(extract_hashtags(ad_copy))
    result["model_used"] = model_used
    return result


def check_ad_relevance(
    ad: dict[str, Any],
    product_category: str,
    product_context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Check ad text and video with Gemini to decide if it belongs to product_category (yes/no + reason)."""
    category = (product_category or "").strip()
    if not category:
        return {
            "is_relevant": "yes",
            "reason": "No product category filter specified.",
            "model_used": "none",
        }

    video_url = (ad.get("video_url") or "").strip()
    video_part = None
    if video_url:
        video_bytes, video_mime = _load_video_bytes(video_url)
        video_part = types.Part.from_bytes(data=video_bytes, mime_type=video_mime)

    client = _get_client()
    context_line = ""
    if product_context:
        context_line = (
            f"User's product: {product_context.get('brand', '')} — "
            f"{product_context.get('description', '')}\n"
        )

    prompt = (
        "You are filtering competitor video ads for relevance.\n"
        f"Target Product Category: {category}\n"
        f"{context_line}"
        f"Advertiser Brand: {ad.get('brand', '')} (Page: {ad.get('page_name', '')})\n"
        f"Ad Text: {ad.get('ad_copy', '')}\n"
        f"CTA: {ad.get('cta', '')}\n\n"
        "First check the ad text, then watch the video.\n"
        f"Is this an ad for '{category}'? "
        "Reject ads for unrelated product lines from the same brand (e.g., coffee or noodles when category is chocolate, "
        "or butter/milk/ghee when category is chocolate).\n"
        "Return is_relevant ('yes' or 'no') and a concise one-sentence reason."
    )

    contents: list[Any] = [prompt]
    if video_part is not None:
        contents.append(video_part)

    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=RelevanceCheck,
            temperature=0.1,
        ),
    )

    if not response.text:
        raise RuntimeError("Gemini returned an empty response for relevance check.")

    parsed = RelevanceCheck.model_validate(json.loads(response.text))
    res = parsed.model_dump()
    res["model_used"] = model_used
    return res


def generate_ideas(
    product: dict[str, Any],
    product_summary: str,
    analysed_ads: list[dict[str, Any]],
    photo_bytes: bytes | None = None,
    photo_mime: str | None = None,
) -> dict[str, Any]:
    """Generate 3 ad ideas using only ticked brands' analyses and the user's product details."""
    client = _get_client()

    ads_context = []
    for ad in analysed_ads:
        an = ad.get("analysis") or {}
        ads_context.append(
            {
                "id": ad.get("id"),
                "brand": ad.get("brand"),
                "page_name": ad.get("page_name"),
                "days_running": ad.get("days_running"),
                "hook": an.get("hook"),
                "actions": an.get("actions"),
                "voiceover": an.get("voiceover"),
                "offer": an.get("offer"),
                "cta": an.get("cta") or ad.get("cta"),
                "language": an.get("language"),
                "visual_style": an.get("visual_style"),
                "on_screen_text": an.get("on_screen_text"),
            }
        )

    prompt = (
        "You are a senior performance creative director.\n"
        "Using ONLY the user's product details and the analysed competitor ads below, propose 3 distinct "
        "short-form video ad ideas (for 9:16 social video).\n\n"
        "STRICT RULES:\n"
        "- Invent NO product claims not stated in the user's product details.\n"
        "- Copy NO competitor brand names, exact lines, or copyrighted music.\n"
        "- Reference which competitor ads inspired each idea in 'inspired_by'.\n\n"
        f"User Product:\n{json.dumps(product, indent=2, ensure_ascii=False)}\n"
        f"Product Summary: {product_summary}\n\n"
        f"Analysed Competitor Ads (ticked brands only):\n{json.dumps(ads_context, indent=2, ensure_ascii=False)}\n"
    )

    contents: list[Any] = [prompt]
    if photo_bytes:
        contents.append(types.Part.from_bytes(data=photo_bytes, mime_type=photo_mime or "image/jpeg"))

    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=IdeasResponse,
            temperature=0.5,
        ),
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty response while generating ideas.")

    parsed = IdeasResponse.model_validate(json.loads(response.text))
    res = parsed.model_dump()
    res["model_used"] = model_used
    return res


def refine_or_approve_chat(
    product: dict[str, Any],
    idea: dict[str, Any],
    mode: str,
    history: list[dict[str, str]],
    user_message: str,
    approve: bool = False,
    photo_bytes: bytes | None = None,
    photo_mime: str | None = None,
) -> dict[str, Any]:
    """Refine a selected ad idea via chat, or generate the final 9:16 8s video prompt on Approve."""
    client = _get_client()

    mode_labels = {
        "inspired_by": "Inspired by (take the strategic angle, build an original execution)",
        "same_structure": "Same structure with my content (mirror the pacing/beats with original copy & visuals)",
        "own_ideas": "Add my own ideas (blend the user's creative direction with the chosen concept)",
    }
    mode_desc = mode_labels.get(mode, mode)

    history_text = "\n".join(
        f"{m.get('role', 'user').upper()}: {m.get('content', '')}" for m in history
    )

    base_context = (
        "You are a senior performance creative director helping refine a short-form 9:16 (8-second) video ad.\n"
        "STRICT RULES:\n"
        "- Invent NO product claims not confirmed in the product details or chat.\n"
        "- Copy NO competitor brand names, exact lines, or copyrighted music.\n"
        "- Use the user's uploaded product photo as the visual reference for the product.\n\n"
        f"Product Details:\n{json.dumps(product, indent=2, ensure_ascii=False)}\n"
        f"Selected Idea:\n{json.dumps(idea, indent=2, ensure_ascii=False)}\n"
        f"Creative Mode: {mode_desc}\n\n"
        f"Conversation So Far:\n{history_text or '(none yet)'}\n\n"
        f"Latest User Message: {user_message}\n"
    )

    contents: list[Any] = [base_context]
    if photo_bytes:
        contents.append(types.Part.from_bytes(data=photo_bytes, mime_type=photo_mime or "image/jpeg"))

    if approve:
        approve_prompt = (
            base_context
            + "\nThe user has APPROVED the direction. Generate the final deliverable as JSON with:\n"
            "- script: concise complete 8-second script\n"
            "- voiceover: exact voiceover lines\n"
            "- shot_list: array of shots with timings summing to 8 seconds (e.g. '0.0s–2.0s: ...')\n"
            "- video_prompt: a vivid 9:16, 8-second video generation prompt that explicitly uses the user's "
            "product photo as the visual reference, includes camera/lighting/motion/on-screen text, and "
            "contains no invented claims or copied brand names/lines/music."
        )
        contents[0] = approve_prompt
        response, model_used = _generate_with_retry(
            client=client,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=ApprovedVideoPlan,
                temperature=0.4,
            ),
        )
        if not response.text:
            raise RuntimeError("Gemini returned an empty response on approval.")
        parsed = ApprovedVideoPlan.model_validate(json.loads(response.text))
        return {
            "reply": "Approved! Generated the script, voiceover, shot list, and 9:16 8-second video prompt.",
            "model_used": model_used,
            "approved_plan": parsed.model_dump(),
        }

    chat_prompt = (
        base_context
        + "\nInstructions:\n"
        "- If key facts (offer, target audience, or language) are missing and not yet answered in the chat, "
        "ask up to 3 concise numbered questions.\n"
        "- Otherwise, refine the hook/concept/beats concisely based on the user's message and mode, and tell "
        "them they can keep refining or click Approve when ready.\n"
        "- Keep your reply concise and practical."
    )
    contents[0] = chat_prompt
    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(temperature=0.5),
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty chat response.")
    return {
        "reply": response.text.strip(),
        "model_used": model_used,
        "approved_plan": None,
    }


MAKE_AD_QUESTIONS = [
    {
        "key": "goal",
        "question": "What is the main goal of this ad?",
        "options": ["Sales / Purchases", "Brand Awareness", "Website Traffic", "App Installs", "You decide"],
    },
    {
        "key": "audience",
        "question": "Who is your target audience?",
        "options": [
            "Young Adults (18-24)",
            "Working Professionals (25-35)",
            "Parents & Families",
            "Students & Commuters",
            "You decide",
        ],
    },
    {
        "key": "language",
        "question": "Which language should the ad use?",
        "options": ["English", "Hindi", "Hinglish", "You decide"],
    },
    {
        "key": "offer",
        "question": "What offer or key value should we highlight? (Never invented—use your real offer or choose none.)",
        "options": [
            "No discount (product benefit focus)",
            "Free shipping / combo",
            "You decide",
        ],
    },
    {
        "key": "on_screen_person",
        "question": "Who appears on screen? (Specify age & look, or no person.)",
        "options": [
            "No person (product-only / hands)",
            "Young adult (20s, casual everyday look)",
            "Working professional (30s, smart casual)",
            "You decide",
        ],
    },
    {
        "key": "tone",
        "question": "What tone should the ad have?",
        "options": ["Energetic & punchy", "Warm & relatable", "Premium & cinematic", "Playful & witty", "You decide"],
    },
    {
        "key": "hook_style",
        "question": "Which hook style do you want for the opening?",
        "options": [
            "ASMR / tactile close-up",
            "Problem -> Solution",
            "Bold question / curiosity",
            "Fast visual reveal",
            "You decide",
        ],
    },
    {
        "key": "cta",
        "question": "What Call to Action (CTA) should close the ad?",
        "options": ["Shop Now", "Order Today", "Try It Now", "Learn More", "You decide"],
    },
    {
        "key": "script_mode",
        "question": "Do you have your own script, or should I write one?",
        "options": ["Write one for me", "I have my own script"],
    },
]


def generate_make_ad_draft(
    product: dict[str, Any],
    answers: dict[str, str],
    video_settings: dict[str, Any],
    inspiration_ad: dict[str, Any] | None = None,
    change_request: str = "",
    previous_draft: dict[str, Any] | None = None,
    photo_bytes: bytes | None = None,
    photo_mime: str | None = None,
) -> dict[str, Any]:
    """Generate or revise the script, voiceover, shot list, and self-contained Veo prompt."""
    client = _get_client()

    aspect_ratio = video_settings.get("aspect_ratio", "9:16")
    duration = int(video_settings.get("duration_seconds", 8))
    visual_style = video_settings.get("visual_style", "UGC Handheld")
    audio_mode = video_settings.get("audio_mode", "Voiceover + SFX")

    insp_text = "(none selected)"
    if inspiration_ad:
        an = inspiration_ad.get("analysis") or {}
        insp_text = json.dumps(
            {
                "brand": inspiration_ad.get("brand"),
                "days_running": inspiration_ad.get("days_running"),
                "hook": an.get("hook"),
                "actions": an.get("actions"),
                "cta": an.get("cta") or inspiration_ad.get("cta"),
            },
            indent=2,
            ensure_ascii=False,
        )

    prompt = (
        "You are a senior video ad director creating a production-ready Veo video prompt.\n"
        "STRICT RULES:\n"
        "- Invent NO product claims, ingredients, prices, or offers not confirmed by the user.\n"
        "- Copy NO competitor brand names, exact lines, or copyrighted music.\n"
        "- Make NO fake impressions or 'best ad' claims (we only know days running).\n"
        "- Target is Veo (manual copy): write ONE rich, highly detailed, self-contained 'veo_prompt' "
        f"(at least 120-180 words) for aspect ratio {aspect_ratio}, duration {duration} seconds, "
        f"style ({visual_style}), audio ({audio_mode}). Include ALL of the following in 'veo_prompt':\n"
        "  1. Subject details: exact age, approximate height/build, hair, wardrobe, facial expression, and natural hand/body posture (or detailed hand/surface staging if no person).\n"
        "  2. Detailed background & setting: specific room/environment, foreground & background props, surface textures, shallow depth of field, time of day, and lighting (key light, rim light, shadows).\n"
        "  3. Second-by-second camera & action beats summing to the exact duration (camera angle, lens feel, movement, product reveal, and explicit instruction to use the attached product photo as the exact product reference).\n"
        "  4. Script / Voiceover / Audio & On-screen text: exact spoken line or ASMR/SFX cues and clean on-screen CTA text.\n\n"
        f"Product Details:\n{json.dumps(product, indent=2, ensure_ascii=False)}\n\n"
        f"User Brief Answers:\n{json.dumps(answers, indent=2, ensure_ascii=False)}\n\n"
        f"Video Platform Settings:\n{json.dumps(video_settings, indent=2, ensure_ascii=False)}\n\n"
        f"Competitor Inspiration (structural only, copy nothing):\n{insp_text}\n"
    )

    if previous_draft and change_request:
        prompt += (
            f"\nPrevious Draft:\n{json.dumps(previous_draft, indent=2, ensure_ascii=False)}\n"
            f"\nUser Requested Changes:\n{change_request}\n"
            "Update the draft to apply these changes cleanly.\n"
        )

    contents: list[Any] = [prompt]
    if photo_bytes:
        contents.append(types.Part.from_bytes(data=photo_bytes, mime_type=photo_mime or "image/jpeg"))

    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=MakeAdDraft,
            temperature=0.4,
        ),
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty response while building the Veo ad draft.")

    parsed = MakeAdDraft.model_validate(json.loads(response.text))
    res = parsed.model_dump()
    res["model_used"] = model_used
    return res


def pick_official_pages_with_llm(
    brand: str,
    product_category: str,
    country: str,
    returned_pages: list[dict[str, Any]],
) -> dict[str, Any]:
    """Use Gemini as a decision engine to pick official brand page_id(s) from Meta Ad Library results."""
    if not returned_pages:
        return {"selected_page_ids": [], "reason": "No advertiser pages returned."}

    client = _get_client()
    candidates = [
        {
            "page_id": p.get("page_id"),
            "page_name": p.get("page_name"),
            "ad_count": p.get("ad_count"),
            "sample_ad_copy": ((p.get("sample_ad") or {}).get("ad_copy") or "")[:180],
        }
        for p in returned_pages[:15]
    ]

    prompt = (
        "You are an ad-operations decision engine.\n"
        f"Target Brand: {brand}\n"
        f"Product Category: {product_category or 'general'}\n"
        f"Country: {country}\n\n"
        "From the Meta Ad Library advertiser pages below, select ONLY the page_id(s) that are the "
        "official brand page(s) for the Target Brand (e.g. 'GoBoult' for 'Boult Audio', 'Plum' for 'Plum Goodness', "
        "'The Derma Co.' for 'The Derma Co', 'Minimalist' for 'Minimalist').\n"
        "REJECT resellers, marts, stores, agencies, or unrelated brands (e.g. 'Plum ProExteriors', 'Adobe Video', 'Spotify').\n"
        "If none of the candidates are the official brand page, return an empty list.\n\n"
        f"Candidates:\n{json.dumps(candidates, indent=2, ensure_ascii=False)}"
    )

    response, _ = _generate_with_retry(
        client=client,
        contents=[prompt],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=PageDecision,
            temperature=0.1,
        ),
    )
    if not response.text:
        return {"selected_page_ids": [], "reason": "Decision engine returned empty response."}

    parsed = PageDecision.model_validate(json.loads(response.text))
    valid_ids = {str(p.get("page_id")) for p in returned_pages if p.get("page_id")}
    chosen = [pid for pid in parsed.selected_page_ids if pid in valid_ids]
    return {"selected_page_ids": chosen, "reason": parsed.reason}


def generate_viral_prompt_from_research(
    product: dict[str, Any],
    analysed_ads: list[dict[str, Any]],
    video_settings: dict[str, Any],
    personal_notes: str = "",
    photo_bytes: bytes | None = None,
    photo_mime: str | None = None,
) -> dict[str, Any]:
    """Synthesize all saved product details + analysed competitor ads into one viral Veo prompt."""
    client = _get_client()

    aspect_ratio = video_settings.get("aspect_ratio", "9:16")
    duration = int(video_settings.get("duration_seconds", 8))
    visual_style = video_settings.get("visual_style", "UGC Handheld")
    audio_mode = video_settings.get("audio_mode", "Voiceover + SFX")

    research_items = []
    for ad in analysed_ads:
        an = ad.get("analysis") or {}
        research_items.append(
            {
                "brand": ad.get("brand"),
                "days_running": ad.get("days_running"),
                "impressions": ad.get("impressions"),
                "hook": an.get("hook"),
                "actions": an.get("actions"),
                "voiceover": an.get("voiceover"),
                "offer": an.get("offer"),
                "cta": an.get("cta") or ad.get("cta"),
                "language": an.get("language"),
                "visual_style": an.get("visual_style"),
                "on_screen_text": an.get("on_screen_text"),
                "target_audience": an.get("target_audience"),
            }
        )

    prompt = (
        "You are an expert viral short-form ad director.\n"
        "Combine ALL the researched competitor ad patterns below with the user's product details "
        "(and any personalized notes) to create the strongest original viral video ad package.\n\n"
        "STRICT RULES:\n"
        "- Invent NO unverified product claims, ingredients, or discounts.\n"
        "- Copy NO competitor brand names, exact lines, or copyrighted music.\n"
        f"- Target is Veo (manual copy): output ONE rich, highly detailed, self-contained 'veo_prompt' "
        f"(at least 120-180 words) for {aspect_ratio}, {duration} seconds, {visual_style} style, {audio_mode} audio. "
        "Include ALL of the following inside 'veo_prompt':\n"
        "  1. Subject details: exact age, approximate height/build, hair, wardrobe, expression, and natural posture/hand movement (or detailed hand/surface staging if no person).\n"
        "  2. Detailed background & lighting: exact location/room, background props, surface textures, depth of field, time of day, and lighting setup.\n"
        "  3. Second-by-second camera & action beats summing to the exact duration, with explicit instruction to match the attached product photo as the exact product reference.\n"
        "  4. Script / Voiceover / Audio & On-screen text: exact spoken line or ASMR/SFX cues and clean on-screen CTA.\n\n"
        f"Product Details:\n{json.dumps(product, indent=2, ensure_ascii=False)}\n\n"
        f"Personalized User Notes / Direction:\n{personal_notes.strip() or '(none provided — use best judgment from product details)'}\n\n"
        f"All Analysed Competitor Ads:\n{json.dumps(research_items, indent=2, ensure_ascii=False)}\n"
    )

    contents: list[Any] = [prompt]
    if photo_bytes:
        contents.append(types.Part.from_bytes(data=photo_bytes, mime_type=photo_mime or "image/jpeg"))

    response, model_used = _generate_with_retry(
        client=client,
        contents=contents,
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=MakeAdDraft,
            temperature=0.45,
        ),
    )
    if not response.text:
        raise RuntimeError("Gemini returned an empty response for viral prompt.")

    parsed = MakeAdDraft.model_validate(json.loads(response.text))
    res = parsed.model_dump()
    res["model_used"] = model_used
    return res


def pick_official_pages_with_llm(
    brand: str,
    product_category: str,
    country: str,
    returned_pages: list[dict[str, Any]],
) -> dict[str, Any]:
    """Use Gemini as a decision engine to pick official brand page_id(s) from Meta Ad Library results."""
    if not returned_pages:
        return {"selected_page_ids": [], "reason": "No advertiser pages returned."}

    client = _get_client()
    candidates = [
        {
            "page_id": p.get("page_id"),
            "page_name": p.get("page_name"),
            "ad_count": p.get("ad_count"),
            "sample_ad_copy": ((p.get("sample_ad") or {}).get("ad_copy") or "")[:180],
        }
        for p in returned_pages[:15]
    ]

    prompt = (
        "You are an ad-operations decision engine.\n"
        f"Target Brand: {brand}\n"
        f"Product Category: {product_category or 'general'}\n"
        f"Country: {country}\n\n"
        "From the Meta Ad Library advertiser pages below, select ONLY the page_id(s) that are the "
        "official brand page(s) for the Target Brand (e.g. 'GoBoult' for 'Boult Audio', 'Plum' for 'Plum Goodness', "
        "'The Derma Co.' for 'The Derma Co', 'Minimalist' for 'Minimalist').\n"
        "REJECT resellers, marts, stores, agencies, or unrelated brands (e.g. 'Plum ProExteriors', 'Adobe Video', 'Spotify').\n"
        "If none of the candidates are the official brand page, return an empty list.\n\n"
        f"Candidates:\n{json.dumps(candidates, indent=2, ensure_ascii=False)}"
    )

    response, _ = _generate_with_retry(
        client=client,
        contents=[prompt],
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=PageDecision,
            temperature=0.1,
        ),
    )
    if not response.text:
        return {"selected_page_ids": [], "reason": "Decision engine returned empty response."}

    parsed = PageDecision.model_validate(json.loads(response.text))
    valid_ids = {str(p.get("page_id")) for p in returned_pages if p.get("page_id")}
    chosen = [pid for pid in parsed.selected_page_ids if pid in valid_ids]
    return {"selected_page_ids": chosen, "reason": parsed.reason}
