# Ad Studio

FastAPI + plain HTML/JS app for competitor video ad research, Gemini analysis, Excel export, and 9:16 video prompt generation.

## Project Structure

```text
ad-studio/
├── main.py           # FastAPI server and routes
├── gemini.py         # Gemini API calls (next steps)
├── ads.py            # SerpApi Meta Ad Library fetch, filter, rank (next steps)
├── excel.py          # Excel export with openpyxl (next steps)
├── static/
│   ├── index.html    # Input form and results UI
│   ├── app.js        # Form handling and client logic
│   └── style.css     # Styling
├── data/             # Saved JSON results and Excel files
├── .env              # API keys (never commit or share)
├── requirements.txt
└── README.md
```

## Setup & Run (Windows PowerShell)

1. Navigate to the project folder:
   ```powershell
   cd "c:\Users\LENOVO\OneDrive\Desktop\best-ad\ad-studio"
   ```

2. Create and activate a virtual environment:
   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

3. Install dependencies:
   ```powershell
   pip install -r requirements.txt
   ```

4. Start the FastAPI server:
   ```powershell
   uvicorn main:app --reload
   ```

5. Open in your browser:
   - App: http://127.0.0.1:8000
   - Health check: http://127.0.0.1:8000/health

## Current Status

- **Stage 1 (Done):** Project structure, FastAPI server, and product input form (`brand`, `product_url`, `description`, `photo`, `country`, optional `ad_library_link`). No external APIs wired yet.
- **Next:** Ad fetching with SerpApi (`meta_ad_library`) + manual video upload fallback.
