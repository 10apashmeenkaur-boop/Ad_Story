import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from ads import (
    UPLOADS_DIR,
    collect_ads_for_confirmed_competitors,
    find_ads_for_single_brand,
    save_manual_ad,
    save_selected_pages,
)
from excel import build_summary_rows, export_ads_to_excel
from gemini import (
    MAKE_AD_QUESTIONS,
    analyse_video_ad,
    check_ad_relevance,
    fetch_url_text,
    generate_ideas,
    generate_make_ad_draft,
    generate_viral_prompt_from_research,
    has_complete_analysis,
    refine_or_approve_chat,
    suggest_competitors,
)

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")
STATIC_DIR = BASE_DIR / "static"
DIST_DIR = BASE_DIR / "figma-ui" / "dist"
DATA_DIR = Path("/tmp/ad_studio_data") if os.getenv("VERCEL") else (BASE_DIR / "data")
DATA_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Ad Studio", version="0.4.0")

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")


@app.get("/assets/{file_path:path}")
async def serve_dist_asset(file_path: str):
    """Serve built Vite assets from figma-ui/dist/assets."""
    asset = (DIST_DIR / "assets" / file_path).resolve()
    assets_root = (DIST_DIR / "assets").resolve()
    if not str(asset).startswith(str(assets_root)) or not asset.is_file():
        raise HTTPException(status_code=404, detail="Asset not found")
    return FileResponse(asset)


class ConfirmedCompetitor(BaseModel):
    brand: str = Field(..., min_length=1)
    reason: str = Field(default="")
    selected: bool = Field(default=True)
    page_ids: list[str] = Field(default_factory=list)
    page_id: str | None = Field(default=None)


class ConfirmCompetitorsRequest(BaseModel):
    brand: str = Field(..., min_length=1)
    product_category: str = Field(default="")
    product_url: str = Field(default="")
    description: str = Field(default="")
    country: str = Field(..., min_length=1)
    ad_library_link: str | None = Field(default=None)
    product_summary: str = Field(default="")
    videos_per_brand: int = Field(default=2, ge=2, le=10)
    competitors: list[ConfirmedCompetitor]


def _is_ad_kept(ad: dict) -> bool:
    if ad.get("relevance_override"):
        return True
    rel = ad.get("relevance") or {}
    return rel.get("is_relevant") != "no"


def _save_product_photo(photo_bytes: bytes, photo_mime: str) -> None:
    ext = "png" if "png" in (photo_mime or "").lower() else "jpg"
    for old in DATA_DIR.glob("product_photo.*"):
        old.unlink(missing_ok=True)
    (DATA_DIR / f"product_photo.{ext}").write_bytes(photo_bytes)


def _load_product_photo() -> tuple[bytes | None, str | None]:
    for p in DATA_DIR.glob("product_photo.*"):
        mime = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
        return p.read_bytes(), mime
    return None, None


def _get_ticked_brands() -> set[str]:
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        return set()
    data = json.loads(comp_path.read_text(encoding="utf-8"))
    return {
        (c.get("brand") or "").strip().lower()
        for c in data.get("competitors", [])
        if c.get("selected", True) and (c.get("brand") or "").strip()
    }


@app.get("/")
async def index():
    """Serve the built React frontend (or fallback static form)."""
    dist_index = DIST_DIR / "index.html"
    if dist_index.exists():
        return FileResponse(dist_index)
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/studio-camera.webp")
async def serve_camera_webp():
    for root in (DIST_DIR, BASE_DIR / "figma-ui" / "public"):
        p = root / "studio-camera.webp"
        if p.exists():
            return FileResponse(p, media_type="image/webp")
    raise HTTPException(status_code=404, detail="studio-camera.webp not found")


@app.get("/studio-film.webp")
async def serve_film_webp():
    for root in (DIST_DIR, BASE_DIR / "figma-ui" / "public"):
        p = root / "studio-film.webp"
        if p.exists():
            return FileResponse(p, media_type="image/webp")
    raise HTTPException(status_code=404, detail="studio-film.webp not found")


@app.get("/make-ad")
async def make_ad_page():
    """Serve the Make Ad guided chat & Veo prompt builder page."""
    return FileResponse(STATIC_DIR / "make-ad.html")


@app.get("/product-photo")
async def get_product_photo():
    """Serve the saved product photo if present."""
    for p in DATA_DIR.glob("product_photo.*"):
        media_type = "image/png" if p.suffix.lower() == ".png" else "image/jpeg"
        return FileResponse(p, media_type=media_type)
    raise HTTPException(status_code=404, detail="No product photo saved.")


@app.get("/health")
async def health():
    """Basic health check."""
    return {"status": "ok"}


@app.post("/preview-input")
async def preview_input(
    brand: str = Form(...),
    product_url: str = Form(...),
    description: str = Form(...),
    country: str = Form(...),
    ad_library_link: str = Form(""),
    photo: UploadFile | None = File(None),
):
    """Echo submitted product details locally."""
    photo_info = None
    if photo and photo.filename:
        content = await photo.read()
        photo_info = {
            "filename": photo.filename,
            "content_type": photo.content_type,
            "size_bytes": len(content),
        }

    return JSONResponse(
        {
            "status": "received",
            "data": {
                "brand": brand,
                "product_url": product_url,
                "description": description,
                "country": country,
                "ad_library_link": ad_library_link or None,
                "photo": photo_info,
            },
        }
    )


@app.post("/competitors")
def get_competitors(
    brand: str = Form(...),
    product_category: str = Form(""),
    product_url: str = Form(...),
    description: str = Form(""),
    country: str = Form(...),
    ad_library_link: str = Form(""),
    photo: UploadFile | None = File(None),
):
    """Understand the product with Gemini and suggest 3 competitor brands."""
    photo_bytes: bytes | None = None
    photo_mime: str | None = None
    if photo and photo.filename:
        photo_bytes = photo.file.read()
        photo_mime = photo.content_type or "image/jpeg"
        if photo_bytes:
            _save_product_photo(photo_bytes, photo_mime)

    url_text, url_warning = fetch_url_text(product_url)
    effective_desc = description.strip() or url_text[:800] or f"{brand.strip()} ({product_category.strip() or 'product'})"
    if product_category.strip():
        effective_desc = f"Product Category: {product_category.strip()}\n{effective_desc}"

    try:
        result = suggest_competitors(
            brand=brand.strip(),
            product_url=product_url.strip(),
            description=effective_desc,
            country=country.strip(),
            photo_bytes=photo_bytes,
            photo_mime=photo_mime,
            url_text=url_text,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini API error: {exc}") from exc

    return {
        "product_summary": result["product_summary"],
        "competitors": result["competitors"],
        "url_warning": url_warning,
        "url_read_ok": bool(url_text),
        "product": {
            "brand": brand.strip(),
            "product_category": product_category.strip(),
            "product_url": product_url.strip(),
            "description": description.strip(),
            "country": country.strip(),
            "ad_library_link": ad_library_link.strip() or None,
        },
    }


@app.get("/competitors")
async def get_saved_competitors():
    """Return saved competitors from data/competitors.json if present."""
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        return {"exists": False}
    data = json.loads(comp_path.read_text(encoding="utf-8"))
    data["exists"] = True
    return data


@app.post("/competitors/confirm")
async def confirm_competitors(payload: ConfirmCompetitorsRequest):
    """Save the user-confirmed competitor list to data/competitors.json."""
    cleaned = []
    for c in payload.competitors:
        if not c.brand.strip():
            continue
        item = {
            "brand": c.brand.strip(),
            "reason": c.reason.strip(),
            "selected": bool(c.selected),
        }
        pids = [p.strip() for p in c.page_ids if p.strip()]
        if not pids and c.page_id:
            pids = [c.page_id.strip()]
        if pids:
            item["page_ids"] = pids
        cleaned.append(item)

    if not cleaned:
        raise HTTPException(status_code=400, detail="Please keep at least one competitor brand.")
    if not any(c["selected"] for c in cleaned):
        raise HTTPException(status_code=400, detail="Please tick at least one competitor brand to research.")

    record = {
        "saved_at": datetime.now(timezone.utc).isoformat(),
        "product": {
            "brand": payload.brand.strip(),
            "product_category": payload.product_category.strip(),
            "product_url": payload.product_url.strip(),
            "description": payload.description.strip(),
            "country": payload.country.strip(),
            "ad_library_link": payload.ad_library_link,
        },
        "product_summary": payload.product_summary.strip(),
        "videos_per_brand": max(2, min(10, payload.videos_per_brand)),
        "competitors": cleaned,
    }

    out_path = DATA_DIR / "competitors.json"
    out_path.write_text(json.dumps(record, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "status": "saved",
        "file": str(out_path.relative_to(BASE_DIR)).replace("\\", "/"),
        "count": len(cleaned),
        "ticked_count": sum(1 for c in cleaned if c["selected"]),
        "videos_per_brand": record["videos_per_brand"],
        "data": record,
    }


@app.get("/ads")
async def get_saved_ads():
    """Return cached/saved ads for ticked brands from data/ads.json if present."""
    ads_path = DATA_DIR / "ads.json"
    if not ads_path.exists():
        return {"ads": [], "rejected_ads": [], "brand_reports": [], "searches_used": 0, "summary": []}
    data = json.loads(ads_path.read_text(encoding="utf-8"))
    ticked = _get_ticked_brands()
    all_ads = data.get("ads", [])
    if ticked:
        all_ads = [a for a in all_ads if (a.get("brand") or "").strip().lower() in ticked]
        data["brand_reports"] = [
            r for r in data.get("brand_reports", []) if (r.get("brand") or "").strip().lower() in ticked
        ]
    kept = [a for a in all_ads if _is_ad_kept(a)]
    rejected = [a for a in all_ads if not _is_ad_kept(a)]
    data["ads"] = kept
    data["rejected_ads"] = rejected
    data["summary"] = build_summary_rows(kept)
    return data


@app.post("/ads")
def fetch_ads(refresh: bool = False):
    """Fetch video ads for ticked competitors and check product category relevance with Gemini."""
    try:
        result = collect_ads_for_confirmed_competitors(refresh=refresh)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Ad fetch error: {exc}") from exc

    product_category = (result.get("product_category") or "").strip()
    product_context = None
    comp_path = DATA_DIR / "competitors.json"
    if comp_path.exists():
        product_context = json.loads(comp_path.read_text(encoding="utf-8")).get("product")

    all_ads = result.get("ads", [])
    to_check = [
        ad for ad in all_ads
        if product_category and not ad.get("relevance_override") and (not ad.get("relevance") or refresh)
    ]
    if to_check:
        def _check_one(ad_item: dict) -> None:
            try:
                ad_item["relevance"] = check_ad_relevance(
                    ad_item, product_category=product_category, product_context=product_context
                )
            except Exception as exc:
                ad_item["relevance"] = {
                    "is_relevant": "yes",
                    "reason": f"Relevance check failed ({exc}); kept by default.",
                    "model_used": "error",
                }

        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(_check_one, to_check))
        (DATA_DIR / "ads.json").write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")

    kept = [a for a in all_ads if _is_ad_kept(a)]
    rejected = [a for a in all_ads if not _is_ad_kept(a)]
    result["ads"] = kept
    result["rejected_ads"] = rejected
    result["summary"] = build_summary_rows(kept)
    return result


class PageSelectionItem(BaseModel):
    brand: str = Field(..., min_length=1)
    page_ids: list[str] = Field(default_factory=list)
    page_id: str | None = Field(default=None)


class SelectPagesRequest(BaseModel):
    selections: list[PageSelectionItem]


class RestoreAdRequest(BaseModel):
    id: str = Field(..., min_length=1)


class SingleBrandAdsRequest(BaseModel):
    brand: str = Field(..., min_length=1)
    page_id: str | None = Field(default=None)
    ad_library_link: str | None = Field(default=None)
    skip: bool = Field(default=False)
    refresh: bool = Field(default=False)


@app.post("/ads/brand")
def fetch_single_brand_ads(payload: SingleBrandAdsRequest):
    """Find plausible pages or fetch & check ads for ONE brand at a time."""
    if payload.skip:
        return {
            "brand": payload.brand,
            "mode": "skipped",
            "suggested_pages": [],
            "ads": [],
            "rejected_ads": [],
            "zero_reason": None,
        }

    try:
        res = find_ads_for_single_brand(
            brand=payload.brand.strip(),
            page_id=payload.page_id,
            ad_library_link=payload.ad_library_link,
            refresh=payload.refresh,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not find ads: {exc}") from exc

    if res["mode"] == "pick_page":
        return {**res, "rejected_ads": [], "zero_reason": None}

    if res.get("page_id"):
        try:
            save_selected_pages([{"brand": payload.brand.strip(), "page_ids": [res["page_id"]]}])
        except Exception:
            pass

    comp_path = DATA_DIR / "competitors.json"
    comp_data = json.loads(comp_path.read_text(encoding="utf-8")) if comp_path.exists() else {}
    product = comp_data.get("product", {})
    product_category = (product.get("product_category") or "").strip()

    brand_ads = res.get("ads", [])
    if product_category and brand_ads:
        for ad in brand_ads:
            try:
                ad["relevance"] = check_ad_relevance(
                    ad, product_category=product_category, product_context=product
                )
            except Exception as exc:
                ad["relevance"] = {
                    "is_relevant": "yes",
                    "reason": f"Kept ({exc})",
                }

    # Merge into data/ads.json replacing previous serpapi ads for this brand
    ads_path = DATA_DIR / "ads.json"
    existing_data = (
        json.loads(ads_path.read_text(encoding="utf-8"))
        if ads_path.exists()
        else {"updated_at": "", "country": product.get("country", "IN"), "product_category": product_category, "brand_reports": [], "ads": []}
    )
    brand_low = payload.brand.strip().lower()
    other_ads = [
        a for a in existing_data.get("ads", [])
        if not ((a.get("brand") or "").strip().lower() == brand_low and a.get("source") != "manual")
    ]
    existing_data["ads"] = other_ads + brand_ads
    existing_data["updated_at"] = datetime.now(timezone.utc).isoformat()
    ads_path.write_text(json.dumps(existing_data, indent=2, ensure_ascii=False), encoding="utf-8")

    kept = [a for a in brand_ads if _is_ad_kept(a)]
    rejected = [a for a in brand_ads if not _is_ad_kept(a)]
    zero_reason = None
    if not kept:
        if rejected:
            zero_reason = rejected[0].get("relevance", {}).get("reason") or "None of the ads matched your product."
        else:
            zero_reason = "No video ads found for this page."

    all_kept = [a for a in existing_data["ads"] if _is_ad_kept(a)]
    all_rejected = [a for a in existing_data["ads"] if not _is_ad_kept(a)]
    return {
        "brand": payload.brand.strip(),
        "mode": "ads_fetched",
        "suggested_pages": [],
        "ads": kept,
        "rejected_ads": rejected,
        "zero_reason": zero_reason,
        "all_ads": all_kept,
        "all_rejected_ads": all_rejected,
    }


@app.post("/ads/select-pages")
async def select_pages(payload: SelectPagesRequest):
    """Save user-ticked official advertiser page_ids into data/competitors.json."""
    try:
        return save_selected_pages([s.model_dump() for s in payload.selections])
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/ads/restore")
async def restore_rejected_ad(payload: RestoreAdRequest):
    """Restore a rejected ad so it is included in analysis, summary, and Excel."""
    ads_path = DATA_DIR / "ads.json"
    if not ads_path.exists():
        raise HTTPException(status_code=404, detail="data/ads.json not found.")
    data = json.loads(ads_path.read_text(encoding="utf-8"))
    found = None
    for ad in data.get("ads", []):
        if ad.get("id") == payload.id:
            ad["relevance_override"] = True
            rel = ad.get("relevance") or {}
            rel["is_relevant"] = "yes"
            rel["reason"] = f"Restored by user. (Was: {rel.get('reason', '')})"
            ad["relevance"] = rel
            found = ad
            break
    if not found:
        raise HTTPException(status_code=404, detail=f"Ad {payload.id} not found.")
    ads_path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"status": "restored", "ad": found}


@app.post("/ads/upload")
async def upload_manual_ad(
    brand: str = Form(...),
    ad_copy: str = Form(""),
    days_running: int = Form(0),
    video: UploadFile = File(...),
):
    """Manual video upload backup when SerpApi returns no matching video ads."""
    if not video.filename:
        raise HTTPException(status_code=400, detail="Please choose a video file to upload.")

    content = await video.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded video file is empty.")

    saved = save_manual_ad(
        brand=brand,
        filename=video.filename,
        content=content,
        ad_copy=ad_copy,
        days_running=days_running,
    )
    return {"status": "uploaded", "ad": saved}


@app.post("/analyse")
def analyse_ads(refresh: bool = False, limit: int | None = None):
    """Analyse collected video ads for ticked brands with Gemini and record model_used."""
    ads_path = DATA_DIR / "ads.json"
    if not ads_path.exists():
        raise HTTPException(status_code=400, detail="No ads found. Fetch or upload video ads first.")

    ads_data = json.loads(ads_path.read_text(encoding="utf-8"))
    all_ads = ads_data.get("ads", [])
    if not all_ads:
        raise HTTPException(status_code=400, detail="data/ads.json has no ads to analyse.")

    ticked = _get_ticked_brands()
    scoped_ads = [
        ad for ad in all_ads
        if not ticked or (ad.get("brand") or "").strip().lower() in ticked
    ]
    target_ads = [ad for ad in scoped_ads if _is_ad_kept(ad)]
    rejected_ads = [ad for ad in scoped_ads if not _is_ad_kept(ad)]
    if not target_ads:
        raise HTTPException(status_code=400, detail="No relevant ('yes') ads for ticked brands to analyse.")

    product_context = None
    comp_path = DATA_DIR / "competitors.json"
    if comp_path.exists():
        product_context = json.loads(comp_path.read_text(encoding="utf-8")).get("product")

    to_analyse = []
    analysed_count = 0
    failed_count = 0
    processed = 0

    for ad in target_ads:
        if limit is not None and processed >= limit:
            break
        if has_complete_analysis(ad) and not refresh:
            analysed_count += 1
        else:
            to_analyse.append(ad)
        processed += 1

    if to_analyse:
        def _analyse_one(ad_item: dict) -> bool:
            try:
                ad_item["analysis"] = analyse_video_ad(ad_item, product_context=product_context)
                ad_item.pop("analysis_error", None)
                return True
            except Exception as exc:
                ad_item["analysis_error"] = str(exc)
                return False

        with ThreadPoolExecutor(max_workers=4) as pool:
            for ok in pool.map(_analyse_one, to_analyse):
                if ok:
                    analysed_count += 1
                else:
                    failed_count += 1

    ads_data["analysed_at"] = datetime.now(timezone.utc).isoformat()
    ads_path.write_text(json.dumps(ads_data, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "status": "done",
        "analysed_count": analysed_count,
        "failed_count": failed_count,
        "ads": target_ads,
        "rejected_ads": rejected_ads,
        "summary": build_summary_rows(target_ads),
    }


@app.get("/export")
def export_excel():
    """Generate and download the Excel report (Ads + Summary sheets) for kept ads of ticked brands."""
    ads_path = DATA_DIR / "ads.json"
    if not ads_path.exists():
        raise HTTPException(status_code=400, detail="No ads found to export.")

    ads_data = json.loads(ads_path.read_text(encoding="utf-8"))
    all_ads = ads_data.get("ads", [])
    ticked = _get_ticked_brands()
    target_ads = [
        ad for ad in all_ads
        if (not ticked or (ad.get("brand") or "").strip().lower() in ticked) and _is_ad_kept(ad)
    ]
    if not target_ads:
        raise HTTPException(status_code=400, detail="No relevant ('yes') ads for ticked brands to export.")

    out_path, _ = export_ads_to_excel(target_ads)
    return FileResponse(
        path=out_path,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        filename="ad_studio_report.xlsx",
    )


class ChatRequest(BaseModel):
    idea_id: int = Field(..., ge=1, le=3)
    mode: str = Field(default="inspired_by")
    message: str = Field(default="")
    approve: bool = Field(default=False)


@app.get("/ideas")
async def get_saved_ideas():
    """Return saved ideas and chat session from data/chat_session.json if present."""
    chat_path = DATA_DIR / "chat_session.json"
    if not chat_path.exists():
        return {"ideas": [], "history": [], "approved_plan": None}
    return json.loads(chat_path.read_text(encoding="utf-8"))


@app.post("/ideas")
def create_ideas():
    """Generate 3 ad ideas using only ticked brands' analyses and the user's product details."""
    comp_path = DATA_DIR / "competitors.json"
    ads_path = DATA_DIR / "ads.json"
    if not comp_path.exists():
        raise HTTPException(status_code=400, detail="Product details not found. Complete Phase 2 first.")
    if not ads_path.exists():
        raise HTTPException(status_code=400, detail="No ads found. Fetch and analyse ads first.")

    comp_data = json.loads(comp_path.read_text(encoding="utf-8"))
    ads_data = json.loads(ads_path.read_text(encoding="utf-8"))
    ticked = _get_ticked_brands()

    analysed_ads = [
        ad for ad in ads_data.get("ads", [])
        if (not ticked or (ad.get("brand") or "").strip().lower() in ticked)
        and _is_ad_kept(ad)
        and ad.get("analysis")
    ]
    if not analysed_ads:
        raise HTTPException(
            status_code=400,
            detail="No analysed ('yes') ads for ticked brands. Run Video Ad Analysis first.",
        )

    photo_bytes, photo_mime = _load_product_photo()
    try:
        res = generate_ideas(
            product=comp_data.get("product", {}),
            product_summary=comp_data.get("product_summary", ""),
            analysed_ads=analysed_ads,
            photo_bytes=photo_bytes,
            photo_mime=photo_mime,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini ideas error: {exc}") from exc

    session = {
        "created_at": datetime.now(timezone.utc).isoformat(),
        "ideas": res["ideas"],
        "model_used": res["model_used"],
        "selected_idea_id": res["ideas"][0]["id"] if res.get("ideas") else 1,
        "mode": "inspired_by",
        "history": [],
        "approved_plan": None,
    }
    (DATA_DIR / "chat_session.json").write_text(
        json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    return session


@app.post("/chat")
def chat_refine(payload: ChatRequest):
    """Refine the selected ad idea in chat, or approve to generate the final 9:16 8s video prompt."""
    comp_path = DATA_DIR / "competitors.json"
    chat_path = DATA_DIR / "chat_session.json"
    if not comp_path.exists():
        raise HTTPException(status_code=400, detail="Product details not found.")
    if not chat_path.exists():
        raise HTTPException(status_code=400, detail="Generate 3 ideas first.")

    comp_data = json.loads(comp_path.read_text(encoding="utf-8"))
    session = json.loads(chat_path.read_text(encoding="utf-8"))
    ideas = session.get("ideas", [])
    idea = next((i for i in ideas if i.get("id") == payload.idea_id), None)
    if not idea:
        raise HTTPException(status_code=404, detail=f"Idea {payload.idea_id} not found.")

    history = session.get("history", [])
    user_msg = payload.message.strip() or (
        "Approve and generate the final script, voiceover, shot list, and 9:16 8-second video prompt."
        if payload.approve
        else "Start refining this idea with me."
    )

    photo_bytes, photo_mime = _load_product_photo()
    try:
        res = refine_or_approve_chat(
            product=comp_data.get("product", {}),
            idea=idea,
            mode=payload.mode,
            history=history,
            user_message=user_msg,
            approve=payload.approve,
            photo_bytes=photo_bytes,
            photo_mime=photo_mime,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini chat error: {exc}") from exc

    history.append({"role": "user", "content": user_msg})
    history.append({"role": "assistant", "content": res["reply"], "model_used": res["model_used"]})

    session["selected_idea_id"] = payload.idea_id
    session["mode"] = payload.mode
    session["history"] = history
    if res.get("approved_plan"):
        session["approved_plan"] = res["approved_plan"]

    chat_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
    return {
        "reply": res["reply"],
        "model_used": res["model_used"],
        "history": history,
        "approved_plan": session.get("approved_plan"),
    }


def _next_unanswered_question(answers: dict[str, str]) -> dict | None:
    for q in MAKE_AD_QUESTIONS:
        if not (answers.get(q["key"]) or "").strip():
            return q
    return None


def _prefill_known_answers(product: dict) -> dict[str, str]:
    answers: dict[str, str] = {}
    desc = (product.get("description") or "").lower()
    if any(w in desc for w in ("hindi", "hinglish")):
        answers["language"] = "Hinglish" if "hinglish" in desc else "Hindi"
    return answers


class MakeAdChatRequest(BaseModel):
    message: str = Field(default="")
    option_key: str = Field(default="")
    inspiration_ad_id: str | None = Field(default=None)
    aspect_ratio: str = Field(default="9:16")
    duration_seconds: int = Field(default=8, ge=4, le=30)
    visual_style: str = Field(default="UGC Handheld")
    audio_mode: str = Field(default="Voiceover + SFX")
    approve: bool = Field(default=False)


@app.post("/make-ad/photo")
async def replace_product_photo(photo: UploadFile = File(...)):
    """Allow replacing the saved product photo from the Make Ad page."""
    if not photo.filename:
        raise HTTPException(status_code=400, detail="Please select an image file.")
    content = await photo.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")
    _save_product_photo(content, photo.content_type or "image/jpeg")
    return {"status": "updated"}


@app.post("/make-ad/reset")
async def reset_make_ad():
    """Reset the Make Ad chat session."""
    p = DATA_DIR / "make_ad_session.json"
    p.unlink(missing_ok=True)
    return {"status": "reset"}


@app.post("/reset-workspace")
async def reset_workspace():
    """Clear current product, competitors, ads, and chat session (keeps cache & history)."""
    for name in ("competitors.json", "ads.json", "make_ad_session.json", "chat_session.json", "ad_studio_report.xlsx"):
        (DATA_DIR / name).unlink(missing_ok=True)
    for p in DATA_DIR.glob("product_photo.*"):
        p.unlink(missing_ok=True)
    return {"status": "cleared"}


@app.get("/make-ad/context")
async def get_make_ad_context():
    """Return saved product details, photo availability, ticked competitor hooks/CTAs, and Make Ad session."""
    comp_path = DATA_DIR / "competitors.json"
    product = {}
    if comp_path.exists():
        product = json.loads(comp_path.read_text(encoding="utf-8")).get("product", {})

    ads_path = DATA_DIR / "ads.json"
    ticked = _get_ticked_brands()
    competitor_ads = []
    if ads_path.exists():
        ads_data = json.loads(ads_path.read_text(encoding="utf-8"))
        for ad in ads_data.get("ads", []):
            if ticked and (ad.get("brand") or "").strip().lower() not in ticked:
                continue
            if not _is_ad_kept(ad):
                continue
            an = ad.get("analysis") or {}
            if not an:
                continue
            competitor_ads.append(
                {
                    "id": ad.get("id"),
                    "brand": ad.get("brand"),
                    "page_name": ad.get("page_name"),
                    "days_running": int(ad.get("days_running") or 0),
                    "video_url": ad.get("video_url") or "",
                    "details_link": ad.get("details_link") or "",
                    "hook": an.get("hook") or "",
                    "cta": an.get("cta") or ad.get("cta") or "",
                }
            )

    has_photo = any(DATA_DIR.glob("product_photo.*"))
    session_path = DATA_DIR / "make_ad_session.json"
    if session_path.exists():
        session = json.loads(session_path.read_text(encoding="utf-8"))
    else:
        answers = _prefill_known_answers(product)
        first_q = _next_unanswered_question(answers)
        session = {
            "answers": answers,
            "current_question": first_q,
            "history": (
                [{"role": "assistant", "content": first_q["question"], "options": first_q["options"]}]
                if first_q
                else []
            ),
            "inspiration_ad_id": None,
            "video_settings": {
                "aspect_ratio": "9:16",
                "duration_seconds": 8,
                "visual_style": "UGC Handheld",
                "audio_mode": "Voiceover + SFX",
            },
            "draft": None,
            "approved": False,
        }
        session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")

    return {
        "product": product,
        "has_photo": has_photo,
        "competitor_ads": competitor_ads,
        "session": session,
    }


@app.post("/make-ad/chat")
def make_ad_chat(payload: MakeAdChatRequest):
    """Guided one-question-at-a-time chat + Veo draft/revision/approval."""
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        raise HTTPException(status_code=400, detail="Product details not found. Complete Phase 2 on the main page first.")
    product = json.loads(comp_path.read_text(encoding="utf-8")).get("product", {})

    session_path = DATA_DIR / "make_ad_session.json"
    if session_path.exists():
        session = json.loads(session_path.read_text(encoding="utf-8"))
    else:
        answers = _prefill_known_answers(product)
        session = {
            "answers": answers,
            "current_question": _next_unanswered_question(answers),
            "history": [],
            "inspiration_ad_id": None,
            "video_settings": {},
            "draft": None,
            "approved": False,
        }

    session["video_settings"] = {
        "aspect_ratio": payload.aspect_ratio,
        "duration_seconds": payload.duration_seconds,
        "visual_style": payload.visual_style,
        "audio_mode": payload.audio_mode,
    }
    if payload.inspiration_ad_id is not None:
        session["inspiration_ad_id"] = payload.inspiration_ad_id or None

    # Find inspiration ad if selected
    inspiration_ad = None
    if session.get("inspiration_ad_id"):
        ads_path = DATA_DIR / "ads.json"
        if ads_path.exists():
            ads_list = json.loads(ads_path.read_text(encoding="utf-8")).get("ads", [])
            inspiration_ad = next((a for a in ads_list if a.get("id") == session["inspiration_ad_id"]), None)

    photo_bytes, photo_mime = _load_product_photo()
    answers = session.setdefault("answers", {})
    history = session.setdefault("history", [])

    if payload.approve:
        if not session.get("draft"):
            try:
                draft = generate_make_ad_draft(
                    product=product,
                    answers=answers,
                    video_settings=session["video_settings"],
                    inspiration_ad=inspiration_ad,
                    photo_bytes=photo_bytes,
                    photo_mime=photo_mime,
                )
                session["draft"] = draft
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"Gemini error: {exc}") from exc
        session["approved"] = True
        history.append({"role": "user", "content": "Approve"})
        history.append(
            {
                "role": "assistant",
                "content": "Approved! Use 'Copy for Veo' below and attach your product photo in Veo as the image reference.",
                "model_used": session["draft"].get("model_used"),
            }
        )
        session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
        _append_history_entry(product, session)
        return session

    user_msg = payload.message.strip()
    if not user_msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    history.append({"role": "user", "content": user_msg})
    current_q = session.get("current_question")

    if current_q and not session.get("draft"):
        key = payload.option_key.strip() or current_q["key"]
        answers[key] = (
            "You decide (choose the best fit for the product and audience without inventing claims)"
            if user_msg.lower() == "you decide"
            else user_msg
        )
        next_q = _next_unanswered_question(answers)
        session["current_question"] = next_q
        if next_q:
            history.append(
                {
                    "role": "assistant",
                    "content": next_q["question"],
                    "options": next_q["options"],
                }
            )
            session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
            return session

        # All questions answered -> generate initial draft
        try:
            draft = generate_make_ad_draft(
                product=product,
                answers=answers,
                video_settings=session["video_settings"],
                inspiration_ad=inspiration_ad,
                photo_bytes=photo_bytes,
                photo_mime=photo_mime,
            )
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Gemini error: {exc}") from exc

        session["draft"] = draft
        session["approved"] = False
        history.append(
            {
                "role": "assistant",
                "content": "Here is your draft script, voiceover, shot list, and Veo prompt. Ask for any changes or click Approve.",
                "model_used": draft.get("model_used"),
            }
        )
        session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
        _append_history_entry(product, session)
        return session

    # Draft already exists -> apply user's requested changes
    try:
        updated_draft = generate_make_ad_draft(
            product=product,
            answers=answers,
            video_settings=session["video_settings"],
            inspiration_ad=inspiration_ad,
            change_request=user_msg,
            previous_draft=session.get("draft"),
            photo_bytes=photo_bytes,
            photo_mime=photo_mime,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini error: {exc}") from exc

    session["draft"] = updated_draft
    session["approved"] = False
    history.append(
        {
            "role": "assistant",
            "content": "Updated your draft based on your feedback. Ask for more changes or click Approve.",
            "model_used": updated_draft.get("model_used"),
        }
    )
    session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
    return session


def _append_history_entry(product: dict, session: dict) -> None:
    """Record an approved ad + product in data/history.json."""
    history_path = DATA_DIR / "history.json"
    entries = []
    if history_path.exists():
        try:
            entries = json.loads(history_path.read_text(encoding="utf-8"))
        except Exception:
            entries = []
    draft = session.get("draft") or {}
    entries.insert(
        0,
        {
            "id": f"hist_{datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')}",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "product": product,
            "video_settings": session.get("video_settings") or {},
            "draft": draft,
            "approved": bool(session.get("approved")),
        },
    )
    history_path.write_text(json.dumps(entries[:50], indent=2, ensure_ascii=False), encoding="utf-8")


class ViralPromptRequest(BaseModel):
    personal_notes: str = Field(default="")
    aspect_ratio: str = Field(default="9:16")
    duration_seconds: int = Field(default=8, ge=4, le=30)
    visual_style: str = Field(default="UGC Handheld")
    audio_mode: str = Field(default="Voiceover + SFX")


@app.post("/make-ad/viral-prompt")
def create_viral_prompt(payload: ViralPromptRequest):
    """Generate a viral Veo prompt from all saved product + analysed competitor ad research."""
    comp_path = DATA_DIR / "competitors.json"
    if not comp_path.exists():
        raise HTTPException(status_code=400, detail="Product details not found. Save a product first.")
    product = json.loads(comp_path.read_text(encoding="utf-8")).get("product", {})

    ads_path = DATA_DIR / "ads.json"
    ticked = _get_ticked_brands()
    analysed_ads = []
    if ads_path.exists():
        for ad in json.loads(ads_path.read_text(encoding="utf-8")).get("ads", []):
            if ticked and (ad.get("brand") or "").strip().lower() not in ticked:
                continue
            if _is_ad_kept(ad) and ad.get("analysis"):
                analysed_ads.append(ad)

    video_settings = {
        "aspect_ratio": payload.aspect_ratio,
        "duration_seconds": payload.duration_seconds,
        "visual_style": payload.visual_style,
        "audio_mode": payload.audio_mode,
    }
    photo_bytes, photo_mime = _load_product_photo()

    try:
        draft = generate_viral_prompt_from_research(
            product=product,
            analysed_ads=analysed_ads,
            video_settings=video_settings,
            personal_notes=payload.personal_notes,
            photo_bytes=photo_bytes,
            photo_mime=photo_mime,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Gemini viral prompt error: {exc}") from exc

    session = {
        "answers": {"personal_notes": payload.personal_notes} if payload.personal_notes else {},
        "current_question": None,
        "history": [
            {
                "role": "assistant",
                "content": f"Generated a viral prompt from {len(analysed_ads)} analysed ad(s) and your product details. You can ask for changes below or use Copy for Veo.",
                "model_used": draft.get("model_used"),
            }
        ],
        "inspiration_ad_id": None,
        "video_settings": video_settings,
        "draft": draft,
        "approved": True,
    }
    (DATA_DIR / "make_ad_session.json").write_text(
        json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    _append_history_entry(product, session)
    return session


@app.get("/history")
async def get_history():
    """Return history of products and created Veo ads for the My Ads page."""
    history_path = DATA_DIR / "history.json"
    entries = []
    if history_path.exists():
        try:
            entries = json.loads(history_path.read_text(encoding="utf-8"))
        except Exception:
            entries = []

    comp_path = DATA_DIR / "competitors.json"
    current_product = None
    if comp_path.exists():
        current_product = json.loads(comp_path.read_text(encoding="utf-8")).get("product")

    return {"items": entries, "current_product": current_product}
