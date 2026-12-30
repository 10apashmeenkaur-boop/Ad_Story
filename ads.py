"""SerpApi Meta Ad Library fetching, page selection, filtering, ranking, caching, and manual upload."""

import json
import os
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

import httpx
from dotenv import load_dotenv

from gemini import pick_official_pages_with_llm

BASE_DIR = Path(__file__).resolve().parent
ENV_PATH = BASE_DIR / ".env"
DATA_DIR = Path("/tmp/ad_studio_data") if os.getenv("VERCEL") else (BASE_DIR / "data")
CACHE_DIR = DATA_DIR / "cache"
UPLOADS_DIR = DATA_DIR / "uploads"

DATA_DIR.mkdir(exist_ok=True)
CACHE_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

load_dotenv(ENV_PATH)


def _get_serpapi_key() -> str:
    load_dotenv(ENV_PATH, override=True)
    key = os.getenv("SERPAPI_API_KEY", "").strip()
    if not key or key == "your_serpapi_api_key_here":
        raise ValueError("SERPAPI_API_KEY is missing or still set to the placeholder in .env.")
    return key


def parse_ad_library_link(url: str | None) -> dict[str, str]:
    """Extract view_all_page_id or search term (q) and country from a Meta Ad Library URL."""
    if not url or not url.strip():
        return {}
    parsed = urlparse(url.strip())
    qs = parse_qs(parsed.query)
    info: dict[str, str] = {}
    if qs.get("view_all_page_id"):
        info["view_all_page_id"] = qs["view_all_page_id"][0].strip()
    if qs.get("q"):
        info["q"] = qs["q"][0].strip()
    if qs.get("country"):
        info["country"] = qs["country"][0].strip().upper()
    return info


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", value.lower()).strip("_") or "query"


def extract_video_info(ad: dict[str, Any]) -> tuple[str | None, str | None]:
    """Return (video_url, preview_image_url) from SerpApi Meta Ad Library item."""
    for item in ad.get("videos") or []:
        url = item.get("video_hd") or item.get("video_sd")
        if url:
            return url, item.get("video_preview_image")

    for card in ad.get("cards") or []:
        url = card.get("video_hd") or card.get("video_sd")
        if url:
            return url, card.get("video_preview_image")

    return None, None


def extract_ad_copy(ad: dict[str, Any]) -> str:
    """Return primary ad body/caption text."""
    body = ad.get("body")
    if isinstance(body, dict):
        body = body.get("text") or ""
    if body:
        return str(body).strip()
    for card in ad.get("cards") or []:
        if card.get("body"):
            return str(card["body"]).strip()
        if card.get("title"):
            return str(card["title"]).strip()
    return str(ad.get("caption") or "").strip()


def compute_days_running(start_date_str: str | None) -> int:
    if not start_date_str:
        return 0
    try:
        started = date.fromisoformat(start_date_str[:10])
        return max(0, (date.today() - started).days)
    except ValueError:
        return 0


RESELLER_WORDS = {
    "mart",
    "store",
    "shop",
    "dairy",
    "lounge",
    "pav",
    "bhaji",
    "reseller",
    "dealer",
    "distributor",
    "supermarket",
    "wholesale",
    "kirana",
    "emporium",
    "bazaar",
    "foods",
    "kitchen",
}

GENERIC_BRAND_SUFFIXES = {"india", "official", "global", "audio", "tech", "inc", "ltd", "co"}


def _compact(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", value.lower())


def _tokens(value: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9]+", value.lower()) if t]


def is_plausible_brand_page(page_name: str, brand: str) -> bool:
    """Return True if page_name plausibly represents the official brand (no resellers)."""
    p_tokens = _tokens(page_name)
    b_tokens = _tokens(brand)
    if not p_tokens or not b_tokens:
        return False

    b_set = set(b_tokens)
    # Reject obvious resellers/marts/lounges unless that word is part of the brand name
    if any(t in RESELLER_WORDS and t not in b_set for t in p_tokens):
        return False

    p_compact = _compact(page_name)
    b_compact = _compact(brand)
    b_core = "".join(t for t in b_tokens if t not in GENERIC_BRAND_SUFFIXES) or b_compact

    if p_compact == b_compact:
        return True
    if p_compact in (f"{b_compact}india", f"{b_compact}official", f"go{b_compact}"):
        return True
    if len(b_core) >= 4 and p_compact in (b_core, f"go{b_core}", f"{b_core}india", f"{b_core}official"):
        return True
    if len(b_compact) >= 4 and p_compact.startswith(b_compact) and len(p_tokens) <= len(b_tokens) + 2:
        return True
    return False


def plausible_brand_pages(raw_ads: list[dict[str, Any]], brand: str, max_pages: int = 3) -> list[dict[str, Any]]:
    """Return up to 3 plausible official pages for brand (no resellers)."""
    all_pages = _summarize_returned_pages(raw_ads)
    matched = [p for p in all_pages if is_plausible_brand_page(p["page_name"], brand)]
    return matched[:max_pages]


def _summarize_returned_pages(raw_ads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group returned ads by advertiser page and include one sample ad per page."""
    pages_map: dict[tuple[str, str], dict[str, Any]] = {}
    for ad in raw_ads:
        pid = str(ad.get("page_id") or "").strip()
        pname = str(ad.get("page_name") or "").strip()
        if not pid and not pname:
            continue
        key = (pid, pname or pid)
        if key not in pages_map:
            video_url, preview_image = extract_video_info(ad)
            pages_map[key] = {
                "page_id": pid,
                "page_name": pname or pid,
                "ad_count": 0,
                "sample_ad": {
                    "ad_copy": extract_ad_copy(ad)[:220],
                    "start_date": ad.get("start_date") or "",
                    "details_link": ad.get("details_link") or "",
                    "video_url": video_url or "",
                    "preview_image": preview_image or "",
                },
            }
        pages_map[key]["ad_count"] += 1

    pages = list(pages_map.values())
    pages.sort(key=lambda x: x["ad_count"], reverse=True)
    return pages


def fetch_serpapi_ads(
    query: str | None,
    country: str,
    page_id: str | None = None,
    refresh: bool = False,
) -> tuple[dict[str, Any], bool]:
    """Fetch Meta Ad Library video ads from SerpApi with local JSON caching.

    When page_id is provided and query is also provided (e.g. product category),
    both view_all_page_id and q are sent to SerpApi.
    """
    q_clean = (query or "").strip()
    if page_id:
        suffix = f"page_{_slug(page_id)}" + (f"_{_slug(q_clean)}" if q_clean else "")
    else:
        suffix = _slug(q_clean or "brand")
    cache_file = CACHE_DIR / f"meta_{country.upper()}_{suffix}.json"

    if cache_file.exists() and not refresh:
        return json.loads(cache_file.read_text(encoding="utf-8")), True

    api_key = _get_serpapi_key()
    params: dict[str, str] = {
        "engine": "meta_ad_library",
        "country": country.upper(),
        "media_type": "video",
        "api_key": api_key,
    }
    if page_id:
        params["page_id"] = page_id
        if q_clean:
            params["q"] = q_clean
    elif q_clean:
        params["q"] = q_clean
    else:
        raise ValueError("Either brand query or page_id is required for SerpApi search.")

    with httpx.Client(timeout=30.0) as client:
        resp = client.get("https://serpapi.com/search.json", params=params)
        resp.raise_for_status()
        data = resp.json()

    if data.get("error"):
        err_msg = str(data["error"])
        if "hasn't returned any results" in err_msg.lower():
            data = {"ads": []}
        else:
            raise RuntimeError(f"SerpApi error: {err_msg}")

    cache_file.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return data, False


def filter_and_rank_ads(
    raw_ads: list[dict[str, Any]],
    brand: str,
    allowed_page_ids: set[str],
    max_per_brand: int = 2,
) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """Keep ONLY ads from explicitly saved page_ids, deduplicate, and rank longest-running first."""
    seen_keys: set[str] = set()
    matched_pages_map: dict[str, str] = {}
    candidates: list[dict[str, Any]] = []

    for ad in raw_ads:
        page_id = str(ad.get("page_id") or "").strip()
        page_name = str(ad.get("page_name") or "").strip()

        if page_id not in allowed_page_ids:
            continue

        matched_pages_map[page_id] = page_name or page_id

        video_url, preview_image = extract_video_info(ad)
        if not video_url:
            continue

        dedup_key = str(ad.get("collation_id") or ad.get("ad_archive_id") or video_url)
        if dedup_key in seen_keys:
            continue
        seen_keys.add(dedup_key)

        start_date = ad.get("start_date")
        days_running = compute_days_running(start_date)

        candidates.append(
            {
                "id": str(ad.get("ad_archive_id") or dedup_key),
                "brand": brand,
                "page_id": page_id,
                "page_name": page_name or brand,
                "start_date": start_date or "",
                "days_running": days_running,
                "is_active": bool(ad.get("is_active", True)),
                "video_url": video_url,
                "preview_image": preview_image,
                "ad_copy": extract_ad_copy(ad),
                "cta": ad.get("call_to_action") or "",
                "details_link": ad.get("details_link") or "",
                "page_likes": ad.get("page_likes"),
                "impressions": ad.get("impressions_with_index") or ad.get("impressions"),
                "publisher_platforms": ad.get("publisher_platforms") or [],
                "source": "serpapi",
            }
        )

    candidates.sort(key=lambda x: x["days_running"], reverse=True)
    matched_pages = [{"page_id": pid, "page_name": pname} for pid, pname in matched_pages_map.items()]
    return candidates[:max_per_brand], matched_pages


def collect_ads_for_confirmed_competitors(refresh: bool = False) -> dict[str, Any]:
    """Fetch ads for ticked competitors.

    - If a competitor has saved page_ids: fetch by each page_id + product_category as q.
    - Otherwise: search by brand name to discover pages and return them with sample ads for ticking.
    """
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        raise FileNotFoundError("data/competitors.json not found. Confirm competitors in Phase 2 first.")

    comp_data = json.loads(comp_path.read_text(encoding="utf-8"))
    product = comp_data.get("product", {})
    country = (product.get("country") or "IN").upper()
    product_category = (product.get("product_category") or "").strip()
    ad_library_link = product.get("ad_library_link")
    link_info = parse_ad_library_link(ad_library_link)
    if link_info.get("country"):
        country = link_info["country"]

    all_competitors = comp_data.get("competitors", [])
    competitors = [c for c in all_competitors if c.get("selected", True) and (c.get("brand") or "").strip()]
    if not competitors:
        raise ValueError("No ticked competitors found in data/competitors.json.")

    try:
        videos_per_brand = max(2, min(10, int(comp_data.get("videos_per_brand") or 2)))
    except (TypeError, ValueError):
        videos_per_brand = 2

    # Preserve existing analysis/relevance on ads by ID
    ads_path = DATA_DIR / "ads.json"
    existing_by_id: dict[str, dict[str, Any]] = {}
    manual_ads: list[dict[str, Any]] = []
    if ads_path.exists():
        try:
            old_data = json.loads(ads_path.read_text(encoding="utf-8"))
            for old_ad in old_data.get("ads", []):
                if old_ad.get("id"):
                    existing_by_id[old_ad["id"]] = old_ad
                if old_ad.get("source") == "manual":
                    manual_ads.append(old_ad)
        except Exception:
            pass

    all_ads: list[dict[str, Any]] = []
    brand_reports: list[dict[str, Any]] = []
    searches_used = 0

    for idx, comp in enumerate(competitors):
        brand = (comp.get("brand") or "").strip()
        saved_page_ids = [str(pid).strip() for pid in (comp.get("page_ids") or []) if str(pid).strip()]
        if not saved_page_ids and comp.get("page_id"):
            saved_page_ids = [str(comp["page_id"]).strip()]
        if not saved_page_ids and idx == 0 and link_info.get("view_all_page_id"):
            saved_page_ids = [link_info["view_all_page_id"]]

        if saved_page_ids:
            # Fetch by each saved page_id without q (SerpApi ignores page_id when q is also passed)
            combined_raw: list[dict[str, Any]] = []
            any_cached = True
            errors: list[str] = []
            for pid in saved_page_ids:
                try:
                    raw_json, from_cache = fetch_serpapi_ads(
                        query="",
                        country=country,
                        page_id=pid,
                        refresh=refresh,
                    )
                    if not from_cache:
                        searches_used += 1
                        any_cached = False
                    combined_raw.extend(raw_json.get("ads") or [])
                except Exception as exc:
                    errors.append(f"page {pid}: {exc}")

            kept_ads, matched_pages = filter_and_rank_ads(
                raw_ads=combined_raw,
                brand=brand,
                allowed_page_ids=set(saved_page_ids),
                max_per_brand=videos_per_brand,
            )
            for ad in kept_ads:
                prev = existing_by_id.get(ad["id"])
                if prev:
                    if prev.get("relevance"):
                        ad["relevance"] = prev["relevance"]
                    if prev.get("relevance_override"):
                        ad["relevance_override"] = prev["relevance_override"]
                    if prev.get("analysis"):
                        ad["analysis"] = prev["analysis"]

            all_ads.extend(kept_ads)
            brand_reports.append(
                {
                    "brand": brand,
                    "status": "fetched_by_page_id",
                    "query_used": f"page_ids={','.join(saved_page_ids)}" + (f" q={product_category}" if product_category else ""),
                    "from_cache": any_cached and not errors,
                    "raw_count": len(combined_raw),
                    "kept_count": len(kept_ads),
                    "matched_pages": matched_pages,
                    "returned_pages": [],
                    "error": "; ".join(errors) if errors else None,
                }
            )
        else:
            # No page_ids saved yet: search by brand name, then run LLM decision engine to auto-pick official pages
            search_query = link_info.get("q") if (idx == 0 and link_info.get("q")) else brand
            try:
                raw_json, from_cache = fetch_serpapi_ads(
                    query=search_query,
                    country=country,
                    page_id=None,
                    refresh=refresh,
                )
                if not from_cache:
                    searches_used += 1
                raw_ads = raw_json.get("ads") or []
                all_returned = _summarize_returned_pages(raw_ads)
                decision = pick_official_pages_with_llm(
                    brand=brand,
                    product_category=product_category,
                    country=country,
                    returned_pages=all_returned,
                )
                chosen_ids = decision.get("selected_page_ids") or []
                decision_note = decision.get("reason") or ""

                if chosen_ids:
                    # Persist chosen page_ids and immediately fetch their video ads so the flow just runs
                    comp["page_ids"] = chosen_ids
                    comp_path.write_text(json.dumps(comp_data, indent=2, ensure_ascii=False), encoding="utf-8")

                    combined_raw_picked: list[dict[str, Any]] = []
                    for pid in chosen_ids:
                        p_json, p_cached = fetch_serpapi_ads(
                            query="",
                            country=country,
                            page_id=pid,
                            refresh=refresh,
                        )
                        if not p_cached:
                            searches_used += 1
                        combined_raw_picked.extend(p_json.get("ads") or [])

                    kept_ads, matched_pages = filter_and_rank_ads(
                        raw_ads=combined_raw_picked,
                        brand=brand,
                        allowed_page_ids=set(chosen_ids),
                        max_per_brand=videos_per_brand,
                    )
                    all_ads.extend(kept_ads)
                    brand_reports.append(
                        {
                            "brand": brand,
                            "status": "auto_picked_by_llm",
                            "query_used": f"page_ids={','.join(chosen_ids)}",
                            "from_cache": from_cache,
                            "raw_count": len(combined_raw_picked),
                            "kept_count": len(kept_ads),
                            "matched_pages": matched_pages,
                            "returned_pages": [],
                            "decision_note": decision_note,
                            "error": None,
                        }
                    )
                else:
                    returned_pages = plausible_brand_pages(raw_ads, brand, max_pages=3)
                    brand_reports.append(
                        {
                            "brand": brand,
                            "status": "needs_page_selection",
                            "query_used": search_query,
                            "from_cache": from_cache,
                            "raw_count": len(raw_ads),
                            "kept_count": 0,
                            "matched_pages": [],
                            "returned_pages": returned_pages,
                            "decision_note": decision_note,
                            "error": None,
                        }
                    )
            except Exception as exc:
                brand_reports.append(
                    {
                        "brand": brand,
                        "status": "error",
                        "query_used": search_query,
                        "from_cache": False,
                        "raw_count": 0,
                        "kept_count": 0,
                        "matched_pages": [],
                        "returned_pages": [],
                        "decision_note": "",
                        "error": str(exc),
                    }
                )

    ticked_set = {c["brand"].strip().lower() for c in competitors}
    kept_manual = [a for a in manual_ads if (a.get("brand") or "").strip().lower() in ticked_set]
    combined_ads = all_ads + kept_manual

    result = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "country": country,
        "product_category": product_category,
        "searches_used": searches_used,
        "brand_reports": brand_reports,
        "ads": combined_ads,
    }
    ads_path.write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    return result


def save_selected_pages(selections: list[dict[str, Any]]) -> dict[str, Any]:
    """Save user-ticked official page_ids onto matching competitors in data/competitors.json."""
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        raise FileNotFoundError("data/competitors.json not found.")

    comp_data = json.loads(comp_path.read_text(encoding="utf-8"))
    by_brand: dict[str, list[str]] = {}
    for sel in selections:
        brand_key = (sel.get("brand") or "").strip().lower()
        pids = [str(p).strip() for p in (sel.get("page_ids") or []) if str(p).strip()]
        if not pids and sel.get("page_id"):
            pids = [str(sel["page_id"]).strip()]
        if brand_key and pids:
            by_brand[brand_key] = list(dict.fromkeys(pids))

    updated = 0
    for comp in comp_data.get("competitors", []):
        key = (comp.get("brand") or "").strip().lower()
        if key in by_brand:
            comp["page_ids"] = by_brand[key]
            comp.pop("page_id", None)
            updated += 1

    comp_path.write_text(json.dumps(comp_data, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"updated": updated, "competitors": comp_data.get("competitors", [])}


def find_ads_for_single_brand(
    brand: str,
    page_id: str | None = None,
    ad_library_link: str | None = None,
    refresh: bool = False,
) -> dict[str, Any]:
    """Discover plausible pages or fetch ads for a single brand (cache-first)."""
    comp_path = DATA_DIR / "competitors.json"
    comp_data = json.loads(comp_path.read_text(encoding="utf-8")) if comp_path.exists() else {}
    product = comp_data.get("product", {})
    country = (product.get("country") or "IN").upper()
    product_category = (product.get("product_category") or "").strip()
    try:
        videos_per_brand = max(2, min(10, int(comp_data.get("videos_per_brand") or 2)))
    except (TypeError, ValueError):
        videos_per_brand = 2

    chosen_pid = (page_id or "").strip() or None
    link_info = parse_ad_library_link(ad_library_link)
    if not chosen_pid and link_info.get("view_all_page_id"):
        chosen_pid = link_info["view_all_page_id"]
    if link_info.get("country"):
        country = link_info["country"]

    if chosen_pid:
        raw_json, _ = fetch_serpapi_ads(
            query="",
            country=country,
            page_id=chosen_pid,
            refresh=refresh,
        )
        raw_ads = raw_json.get("ads") or []

        kept_ads, _ = filter_and_rank_ads(
            raw_ads=raw_ads,
            brand=brand,
            allowed_page_ids={chosen_pid},
            max_per_brand=videos_per_brand,
        )
        return {
            "brand": brand,
            "mode": "ads_fetched",
            "page_id": chosen_pid,
            "suggested_pages": [],
            "ads": kept_ads,
        }

    search_q = link_info.get("q") or brand
    raw_json, _ = fetch_serpapi_ads(
        query=search_q,
        country=country,
        page_id=None,
        refresh=refresh,
    )
    raw_ads = raw_json.get("ads") or []
    suggestions = plausible_brand_pages(raw_ads, brand, max_pages=3)
    return {
        "brand": brand,
        "mode": "pick_page",
        "page_id": None,
        "suggested_pages": [
            {"page_id": p["page_id"], "page_name": p["page_name"], "ad_count": p["ad_count"]}
            for p in suggestions
        ],
        "ads": [],
    }


def save_manual_ad(
    brand: str,
    filename: str,
    content: bytes,
    ad_copy: str = "",
    days_running: int = 0,
) -> dict[str, Any]:
    """Save a manually uploaded video file and append it to data/ads.json."""
    safe_name = re.sub(r"[^a-zA-Z0-9._-]+", "_", Path(filename).name) or "upload.mp4"
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    stored_name = f"{stamp}_{safe_name}"
    dest = UPLOADS_DIR / stored_name
    dest.write_bytes(content)

    manual_ad = {
        "id": f"manual_{stamp}",
        "brand": brand.strip(),
        "page_id": "",
        "page_name": f"{brand.strip()} (Manual Upload)",
        "start_date": "",
        "days_running": max(0, days_running),
        "is_active": True,
        "video_url": f"/uploads/{stored_name}",
        "preview_image": None,
        "ad_copy": ad_copy.strip(),
        "cta": "",
        "details_link": "",
        "source": "manual",
    }

    ads_path = DATA_DIR / "ads.json"
    if ads_path.exists():
        data = json.loads(ads_path.read_text(encoding="utf-8"))
    else:
        data = {"updated_at": "", "country": "", "searches_used": 0, "brand_reports": [], "ads": []}

    data["updated_at"] = datetime.now(timezone.utc).isoformat()
    data.setdefault("ads", []).append(manual_ad)
    ads_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return manual_ad
