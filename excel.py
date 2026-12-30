"""Excel export (Ads and Summary sheets) using openpyxl."""

import os
import re
from collections import Counter
from pathlib import Path
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path("/tmp/ad_studio_data") if os.getenv("VERCEL") else (BASE_DIR / "data")
DATA_DIR.mkdir(exist_ok=True)

ADS_COLUMNS = [
    "Brand",
    "Ad Text",
    "Start Date",
    "Days Running",
    "Ad Link",
    "Hook",
    "Actions",
    "Voiceover",
    "Offer",
    "CTA",
    "Language",
    "Visual Style",
    "On-screen Text",
    "Hashtags",
    "Model Used",
]

SUMMARY_COLUMNS = [
    "Brand",
    "Ads Found",
    "Longest-Running Ad",
    "Language",
    "What Happens In It",
    "Common Hooks",
    "Common CTAs",
    "Common Hashtags",
]


def _extract_hashtags(text: str) -> list[str]:
    seen: set[str] = set()
    tags: list[str] = []
    for tag in re.findall(r"#\w+", text or ""):
        low = tag.lower()
        if low not in seen:
            seen.add(low)
            tags.append(tag)
    return tags


def build_summary_rows(ads: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Aggregate per-brand summary metrics from collected/analysed ads."""
    by_brand: dict[str, list[dict[str, Any]]] = {}
    for ad in ads:
        brand = (ad.get("brand") or "Unknown").strip()
        by_brand.setdefault(brand, []).append(ad)

    rows: list[dict[str, Any]] = []
    for brand, items in by_brand.items():
        longest = max(items, key=lambda a: int(a.get("days_running") or 0))
        longest_an = longest.get("analysis") or {}
        longest_days = int(longest.get("days_running") or 0)
        longest_start = longest.get("start_date") or "N/A"
        longest_link = longest.get("details_link") or longest.get("video_url") or ""
        longest_label = f"{longest_days} days (started {longest_start})"
        if longest_link:
            longest_label += f" — {longest_link}"

        what_happens = (
            longest_an.get("actions")
            or longest_an.get("hook")
            or longest.get("ad_copy")
            or ""
        )

        hooks = [
            (a.get("analysis") or {}).get("hook", "").strip()
            for a in items
            if (a.get("analysis") or {}).get("hook")
        ]
        ctas = [
            ((a.get("analysis") or {}).get("cta") or a.get("cta") or "").strip()
            for a in items
            if ((a.get("analysis") or {}).get("cta") or a.get("cta"))
        ]
        tag_counts: Counter[str] = Counter()
        for a in items:
            raw_tags = (a.get("analysis") or {}).get("hashtags") or ""
            tags = [t.strip() for t in raw_tags.split(",") if t.strip()] if raw_tags else _extract_hashtags(a.get("ad_copy") or "")
            tag_counts.update(tags)

        rows.append(
            {
                "brand": brand,
                "ads_found": len(items),
                "longest_running_ad": longest_label,
                "language": longest_an.get("language") or "N/A",
                "what_happens": what_happens,
                "common_hooks": " | ".join(dict.fromkeys(hooks))[:400],
                "common_ctas": ", ".join(dict.fromkeys(ctas))[:250],
                "common_hashtags": ", ".join(t for t, _ in tag_counts.most_common(10)) or "None",
            }
        )

    return rows


def _style_sheet(ws, headers: list[str]) -> None:
    header_fill = PatternFill(start_color="1F3B6E", end_color="1F3B6E", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF")
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(vertical="center", wrap_text=True)
    ws.freeze_panes = "A2"


def _auto_widths(ws, max_width: int = 45) -> None:
    for col in ws.columns:
        col_letter = col[0].column_letter
        longest = max((len(str(cell.value or "")) for cell in col), default=10)
        ws.column_dimensions[col_letter].width = min(max(longest + 3, 14), max_width)


def export_ads_to_excel(
    ads: list[dict[str, Any]],
    out_path: Path | None = None,
) -> tuple[Path, list[dict[str, Any]]]:
    """Write 'Ads' and 'Summary' sheets to an Excel workbook and return (path, summary_rows)."""
    target = out_path or (DATA_DIR / "ad_studio_report.xlsx")
    wb = Workbook()

    ws_ads = wb.active
    ws_ads.title = "Ads"
    _style_sheet(ws_ads, ADS_COLUMNS)

    for ad in ads:
        an = ad.get("analysis") or {}
        hashtags = an.get("hashtags") or ", ".join(_extract_hashtags(ad.get("ad_copy") or ""))
        ws_ads.append(
            [
                ad.get("brand") or "",
                ad.get("ad_copy") or "",
                ad.get("start_date") or "",
                int(ad.get("days_running") or 0),
                ad.get("details_link") or ad.get("video_url") or "",
                an.get("hook") or "",
                an.get("actions") or "",
                an.get("voiceover") or "",
                an.get("offer") or "",
                an.get("cta") or ad.get("cta") or "",
                an.get("language") or "",
                an.get("visual_style") or "",
                an.get("on_screen_text") or "",
                hashtags,
                an.get("model_used") or "",
            ]
        )

    for row in ws_ads.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    _auto_widths(ws_ads)

    summary_rows = build_summary_rows(ads)
    ws_summary = wb.create_sheet(title="Summary")
    _style_sheet(ws_summary, SUMMARY_COLUMNS)

    for s in summary_rows:
        ws_summary.append(
            [
                s["brand"],
                s["ads_found"],
                s["longest_running_ad"],
                s["language"],
                s["what_happens"],
                s["common_hooks"],
                s["common_ctas"],
                s["common_hashtags"],
            ]
        )

    for row in ws_summary.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(vertical="top", wrap_text=True)
    _auto_widths(ws_summary)

    wb.save(target)
    return target, summary_rows
