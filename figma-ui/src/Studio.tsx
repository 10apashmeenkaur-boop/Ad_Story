import { useEffect, useState, type FormEvent } from 'react'
import { apiJson } from './api'
import { COUNTRIES } from './countries'
import { SantaLoader } from './SantaLoader'

const press = 'transition-[background-color,border-color,color,transform] duration-200 motion-safe:active:scale-95'
const primary = `inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-signal px-5 py-2 text-sm font-bold text-ink hover:bg-action active:bg-action disabled:cursor-not-allowed disabled:bg-panel disabled:text-muted ${press}`
const secondary = `inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-line px-4 py-1.5 text-sm font-semibold hover:border-ink hover:bg-panel focus-visible:bg-panel active:bg-action disabled:cursor-not-allowed disabled:text-muted ${press}`
const field = 'mt-1 min-h-10 w-full min-w-0 rounded-xl border border-line bg-[#fffaf0] px-3 py-1.5 text-sm text-ink placeholder:text-muted hover:border-muted focus-visible:border-ink'

type Competitor = { brand: string; reason: string; selected: boolean; page_ids?: string[] }
type ReturnedPage = { page_id: string; page_name: string; ad_count: number; sample_ad?: { ad_copy?: string; details_link?: string } }
type BrandReport = { brand: string; status: string; query_used: string; from_cache: boolean; raw_count: number; kept_count: number; matched_pages: { page_id: string; page_name: string }[]; returned_pages: ReturnedPage[]; decision_note?: string; error?: string | null }
type AdItem = { id: string; brand: string; page_name: string; start_date: string; days_running: number; video_url: string; preview_image?: string | null; ad_copy: string; cta: string; details_link: string; page_likes?: number | null; impressions?: unknown; source: string; relevance?: { is_relevant: string; reason: string }; analysis?: Record<string, string>; analysis_error?: string }
type SummaryRow = { brand: string; ads_found: number; longest_running_ad: string; language: string; what_happens: string; common_hooks: string; common_ctas: string; common_hashtags: string }

type MakeAdContext = {
  product: Record<string, string>
  has_photo: boolean
  competitor_ads: { id: string; brand: string; page_name: string; days_running: number; video_url: string; details_link: string; hook: string; cta: string }[]
  session: {
    answers: Record<string, string>
    current_question: { key: string; question: string; options: string[] } | null
    history: { role: string; content: string; options?: string[]; model_used?: string }[]
    inspiration_ad_id: string | null
    video_settings: { aspect_ratio: string; duration_seconds: number; visual_style: string; audio_mode: string }
    draft: { script: string; voiceover: string; shot_list: string[]; veo_prompt: string; model_used?: string } | null
    approved: boolean
  }
}

export function Studio() {
  const [tab, setTab] = useState<'setup' | 'ads' | 'make'>(() => {
    const wanted = sessionStorage.getItem('studio_tab')
    if (wanted === 'make' || wanted === 'ads' || wanted === 'setup') {
      sessionStorage.removeItem('studio_tab')
      return wanted
    }
    return 'setup'
  })

  // Product & Competitors
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [country, setCountry] = useState('IN')
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [libraryLink, setLibraryLink] = useState('')
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [photoPreview, setPhotoPreview] = useState('')

  const [productSummary, setProductSummary] = useState('')
  const [urlWarning, setUrlWarning] = useState('')
  const [competitors, setCompetitors] = useState<Competitor[]>([])
  const [videosPerBrand, setVideosPerBrand] = useState(2)
  const [compLoading, setCompLoading] = useState(false)
  const [compMsg, setCompMsg] = useState('')
  const [compErr, setCompErr] = useState('')

  // Ads & Analysis
  const [adsLoading, setAdsLoading] = useState(false)
  const [refreshAds, setRefreshAds] = useState(false)
  const [brandReports, setBrandReports] = useState<BrandReport[]>([])
  const [ads, setAds] = useState<AdItem[]>([])
  const [rejectedAds, setRejectedAds] = useState<AdItem[]>([])
  const [summaryRows, setSummaryRows] = useState<SummaryRow[]>([])
  const [adsMsg, setAdsMsg] = useState('')
  const [adsErr, setAdsErr] = useState('')
  const [pageTicks, setPageTicks] = useState<Record<string, string[]>>({})
  const [brandLinks, setBrandLinks] = useState<Record<string, string>>({})

  // Manual upload
  const [manualBrand, setManualBrand] = useState('')
  const [manualDays, setManualDays] = useState(0)
  const [manualCopy, setManualCopy] = useState('')
  const [manualVideo, setManualVideo] = useState<File | null>(null)

  // Analysis
  const [analyseLoading, setAnalyseLoading] = useState(false)
  const [refreshAnalysis, setRefreshAnalysis] = useState(false)
  const [analyseMsg, setAnalyseMsg] = useState('')
  const [analyseErr, setAnalyseErr] = useState('')

  // Make Ad (Veo)
  const [makeCtx, setMakeCtx] = useState<MakeAdContext | null>(null)
  const [goal, setGoal] = useState('Sales / Purchases')
  const [personAge, setPersonAge] = useState('18–24')
  const [ethnicity, setEthnicity] = useState('Indian')
  const [aspectRatio, setAspectRatio] = useState('9:16')
  const [durationSec, setDurationSec] = useState(8)
  const [visualStyle, setVisualStyle] = useState('UGC Handheld')
  const [audioMode, setAudioMode] = useState('Voiceover + SFX')
  const [inspId, setInspId] = useState<string | null>(null)
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatErr, setChatErr] = useState('')
  const [copiedVeo, setCopiedVeo] = useState(false)
  const [quickNotes, setQuickNotes] = useState('')
  const [quickLoading, setQuickLoading] = useState(false)
  const [photoBust, setPhotoBust] = useState(Date.now())

  async function refreshSavedState() {
    try {
      const comp = await apiJson<Record<string, unknown>>('/competitors')
      if (comp.exists) {
        const p = (comp.product || {}) as Record<string, string>
        setBrand(p.brand || '')
        setCategory(p.product_category || '')
        setCountry(p.country || 'IN')
        setUrl(p.product_url || '')
        setDescription(p.description || '')
        setLibraryLink(p.ad_library_link || '')
        setProductSummary(String(comp.product_summary || ''))
        setVideosPerBrand(Number(comp.videos_per_brand || 2))
        setCompetitors((comp.competitors || []) as Competitor[])
      }
    } catch {}

    try {
      const adData = await apiJson<{ ads: AdItem[]; rejected_ads: AdItem[]; brand_reports: BrandReport[]; summary: SummaryRow[] }>('/ads')
      setAds(adData.ads || [])
      setRejectedAds(adData.rejected_ads || [])
      setBrandReports(adData.brand_reports || [])
      setSummaryRows(adData.summary || [])
    } catch {}
  }

  async function loadMakeAdContext() {
    try {
      const ctx = await apiJson<MakeAdContext>('/make-ad/context')
      setMakeCtx(ctx)
      const vs = ctx.session?.video_settings
      if (vs?.aspect_ratio) setAspectRatio(vs.aspect_ratio)
      if (vs?.duration_seconds) setDurationSec(vs.duration_seconds)
      if (vs?.visual_style) setVisualStyle(vs.visual_style)
      if (vs?.audio_mode) setAudioMode(vs.audio_mode)
      setInspId(ctx.session?.inspiration_ad_id || null)
    } catch {}
  }

  useEffect(() => {
    if (tab === 'make') {
      void loadMakeAdContext()
    }
  }, [tab])

  async function handleResetWorkspace() {
    await apiJson('/reset-workspace', { method: 'POST' })
    setBrand('')
    setCategory('')
    setCountry('IN')
    setUrl('')
    setDescription('')
    setLibraryLink('')
    setPhotoFile(null)
    setPhotoPreview('')
    setProductSummary('')
    setUrlWarning('')
    setCompetitors([])
    setBrandReports([])
    setAds([])
    setRejectedAds([])
    setSummaryRows([])
    setCompMsg('')
    setCompErr('')
    setAdsMsg('')
    setAdsErr('')
    setAnalyseMsg('')
    setAnalyseErr('')
    void loadMakeAdContext()
  }

  async function handleFindCompetitors(e: FormEvent) {
    e.preventDefault()
    if (compLoading) return
    setCompErr('')
    setCompMsg('')
    setUrlWarning('')
    setCompLoading(true)
    try {
      const fd = new FormData()
      fd.append('brand', brand)
      fd.append('product_category', category)
      fd.append('product_url', url)
      fd.append('description', description)
      fd.append('country', country)
      fd.append('ad_library_link', libraryLink)
      if (photoFile) fd.append('photo', photoFile)
      const res = await apiJson<{ product_summary: string; url_warning?: string; competitors: { brand: string; reason: string }[] }>('/competitors', { method: 'POST', body: fd })
      setProductSummary(res.product_summary || '')
      setUrlWarning(res.url_warning || '')
      setCompetitors((res.competitors || []).map(c => ({ ...c, selected: true })))
      setPhotoBust(Date.now())
    } catch (err) {
      setCompErr(err instanceof Error ? err.message : 'Failed to find competitors')
    } finally {
      setCompLoading(false)
    }
  }

  async function handleConfirmCompetitors() {
    setCompErr('')
    setCompMsg('')
    try {
      const res = await apiJson<{ ticked_count: number; videos_per_brand: number }>('/competitors/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brand,
          product_category: category,
          product_url: url,
          description,
          country,
          ad_library_link: libraryLink || null,
          product_summary: productSummary,
          videos_per_brand: videosPerBrand,
          competitors: competitors.filter(c => c.brand.trim()),
        }),
      })
      setCompMsg(`Saved ${res.ticked_count} ticked brand(s) (${res.videos_per_brand} videos/brand).`)
      void loadMakeAdContext()
    } catch (err) {
      setCompErr(err instanceof Error ? err.message : 'Failed to save competitors')
    }
  }

  async function handleFetchAds() {
    setAdsErr('')
    setAdsMsg('')
    setAdsLoading(true)
    try {
      const res = await apiJson<{ ads: AdItem[]; rejected_ads: AdItem[]; brand_reports: BrandReport[]; summary: SummaryRow[] }>(`/ads?refresh=${refreshAds}`, { method: 'POST' })
      setAds(res.ads || [])
      setRejectedAds(res.rejected_ads || [])
      setBrandReports(res.brand_reports || [])
      setSummaryRows(res.summary || [])
      setAdsMsg(`Loaded ${(res.ads || []).length} kept ad(s), ${(res.rejected_ads || []).length} skipped.`)
    } catch (err) {
      setAdsErr(err instanceof Error ? err.message : 'Could not fetch ads')
    } finally {
      setAdsLoading(false)
    }
  }

  async function handleSavePages(brandName: string) {
    const picked = pageTicks[brandName] || []
    if (!picked.length) {
      setAdsErr(`Tick at least one official page for ${brandName}.`)
      return
    }
    try {
      await apiJson('/ads/select-pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selections: [{ brand: brandName, page_ids: picked }] }),
      })
      await handleFetchAds()
    } catch (err) {
      setAdsErr(err instanceof Error ? err.message : 'Failed to save page selection')
    }
  }

  async function handleRestore(adId: string) {
    try {
      await apiJson('/ads/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: adId }),
      })
      await refreshSavedState()
      await loadMakeAdContext()
    } catch (err) {
      setAdsErr(err instanceof Error ? err.message : 'Restore failed')
    }
  }

  async function handleManualUpload(e: FormEvent) {
    e.preventDefault()
    if (!manualVideo) return
    setAdsErr('')
    try {
      const fd = new FormData()
      fd.append('brand', manualBrand)
      fd.append('days_running', String(manualDays))
      fd.append('ad_copy', manualCopy)
      fd.append('video', manualVideo)
      await apiJson('/ads/upload', { method: 'POST', body: fd })
      setManualBrand('')
      setManualCopy('')
      setManualVideo(null)
      await refreshSavedState()
      setAdsMsg('Uploaded manual video ad.')
    } catch (err) {
      setAdsErr(err instanceof Error ? err.message : 'Upload failed')
    }
  }

  async function handleAnalyse() {
    setAnalyseErr('')
    setAnalyseMsg('')
    setAnalyseLoading(true)
    try {
      const res = await apiJson<{ analysed_count: number; failed_count: number; ads: AdItem[]; rejected_ads: AdItem[]; summary: SummaryRow[] }>(`/analyse?refresh=${refreshAnalysis}`, { method: 'POST' })
      setAds(res.ads || [])
      setRejectedAds(res.rejected_ads || [])
      setSummaryRows(res.summary || [])
      setAnalyseMsg(`Analysed ${res.analysed_count} ad(s)${res.failed_count ? `, ${res.failed_count} failed` : ''}.`)
      void loadMakeAdContext()
    } catch (err) {
      setAnalyseErr(err instanceof Error ? err.message : 'Analysis failed')
    } finally {
      setAnalyseLoading(false)
    }
  }

  async function sendMakeChat(textOverride: string | null = null, approve = false) {
    setChatErr('')
    const msg = textOverride !== null ? textOverride : chatInput.trim()
    if (!approve && !msg) return
    setChatLoading(true)
    try {
      const session = await apiJson<MakeAdContext['session']>('/make-ad/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: msg,
          option_key: makeCtx?.session?.current_question?.key || '',
          inspiration_ad_id: inspId,
          aspect_ratio: aspectRatio,
          duration_seconds: durationSec,
          visual_style: visualStyle,
          audio_mode: audioMode,
          approve,
        }),
      })
      if (textOverride === null && !approve) setChatInput('')
      setMakeCtx(prev => (prev ? { ...prev, session } : prev))
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : 'Chat error')
    } finally {
      setChatLoading(false)
    }
  }

  async function handleReplaceMakePhoto(file: File) {
    const fd = new FormData()
    fd.append('photo', file)
    await apiJson('/make-ad/photo', { method: 'POST', body: fd })
    setPhotoBust(Date.now())
    void loadMakeAdContext()
  }

  async function handleResetMakeChat() {
    await apiJson('/make-ad/reset', { method: 'POST' })
    void loadMakeAdContext()
  }

  async function handleGenerateQuickPrompt() {
    setChatErr('')
    setQuickLoading(true)
    const combinedNotes = [
      `Goal: ${goal}`,
      `Person on screen: ${personAge}, ${ethnicity}`,
      quickNotes.trim() ? `User notes: ${quickNotes.trim()}` : '',
    ]
      .filter(Boolean)
      .join('. ')

    try {
      const session = await apiJson<MakeAdContext['session']>('/make-ad/viral-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personal_notes: combinedNotes,
          aspect_ratio: aspectRatio,
          duration_seconds: durationSec,
          visual_style: visualStyle,
          audio_mode: audioMode,
        }),
      })
      setMakeCtx(prev => (prev ? { ...prev, session } : prev))
    } catch (err) {
      setChatErr(err instanceof Error ? err.message : 'Failed to generate prompt')
    } finally {
      setQuickLoading(false)
    }
  }

  function downloadPromptTxt(text: string) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const u = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = u
    a.download = 'veo_prompt.txt'
    a.click()
    URL.revokeObjectURL(u)
  }

  const draft = makeCtx?.session?.draft
  const approved = makeCtx?.session?.approved
  const spotlightAd = [...ads].sort((a, b) => (b.days_running || 0) - (a.days_running || 0))[0] || null

  const activeLoadingLabel = compLoading
    ? 'Looking at your product...'
    : adsLoading
      ? 'Finding their ads...'
      : analyseLoading
        ? 'Watching their ads...'
        : quickLoading || chatLoading
          ? 'Writing your ad...'
          : ''

  return (
    <div className="space-y-5 py-5">
      {activeLoadingLabel && <SantaLoader label={activeLoadingLabel} />}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">Studio</h1>
          <p className="text-sm text-muted">Research competitor video ads, export Excel, or build your Veo prompt.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={tab === 'setup' ? primary : secondary} onClick={() => setTab('setup')}>1. Product &amp; Competitors</button>
          <button type="button" className={tab === 'ads' ? primary : secondary} onClick={() => setTab('ads')}>2. Ads &amp; Analysis</button>
          <button type="button" className={tab === 'make' ? primary : secondary} onClick={() => { setTab('make'); void loadMakeAdContext() }}>3. Make Ad (Veo)</button>
        </div>
      </div>

      {tab === 'setup' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-line bg-[#fffaf0] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Product &amp; Competitors</h2>
              <button type="button" className={`${secondary} !min-h-8 !px-3 !text-xs`} onClick={() => void handleResetWorkspace()}>New Product / Clear</button>
            </div>
            <form onSubmit={handleFindCompetitors} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-xs font-semibold">Brand Name *<input className={field} required placeholder="e.g. Amul, Lenskart" value={brand} onChange={e => setBrand(e.target.value)} /></label>
              <label className="text-xs font-semibold">Product Category *<input className={field} required placeholder="e.g. dairy, eyewear" value={category} onChange={e => setCategory(e.target.value)} /></label>
              <label className="text-xs font-semibold">Country *
                <select className={field} required value={country} onChange={e => setCountry(e.target.value)}>
                  {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold">Product URL *<input className={field} type="url" required placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} /></label>
              <label className="text-xs font-semibold">Ad Library Link (optional)<input className={field} type="url" placeholder="https://www.facebook.com/ads/library/..." value={libraryLink} onChange={e => setLibraryLink(e.target.value)} /></label>
              <label className="text-xs font-semibold">Product Photo
                <input type="file" accept="image/*" className="mt-1 block w-full text-xs file:mr-2 file:rounded-full file:border-0 file:bg-panel file:px-3 file:py-1.5 file:font-semibold" onChange={e => { const f = e.target.files?.[0]; if (f) { setPhotoFile(f); setPhotoPreview(URL.createObjectURL(f)) } }} />
              </label>
              <label className="text-xs font-semibold sm:col-span-2 lg:col-span-3">Description <span className="font-normal text-muted">(optional)</span><textarea className={field} rows={2} placeholder="Leave blank to read from your Product URL, or add extra details..." value={description} onChange={e => setDescription(e.target.value)} /></label>
              {photoPreview && <img src={photoPreview} alt="Preview" className="h-16 w-16 rounded-xl border border-line object-cover" />}
              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                <button className={primary} disabled={compLoading}>Find Competitors</button>
                {compErr && <span className="text-xs font-semibold text-[#8a3922]">{compErr}</span>}
              </div>
            </form>

            {urlWarning && <p className="mt-3 rounded-xl bg-[#ffe1a3] px-3 py-2 text-xs font-medium">{urlWarning}</p>}
            {productSummary && <p className="mt-3 rounded-xl bg-panel px-3 py-2 text-xs"><strong>Summary:</strong> {productSummary}</p>}

            {competitors.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-line pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold">Tick competitors to research</span>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-semibold">Videos/brand (2–10):
                      <input type="number" min={2} max={10} value={videosPerBrand} onChange={e => setVideosPerBrand(Math.max(2, Math.min(10, Number(e.target.value) || 2)))} className="ml-2 w-16 rounded-lg border border-line bg-[#fffaf0] px-2 py-1 text-xs" />
                    </label>
                    <button type="button" className={secondary} onClick={() => setCompetitors([...competitors, { brand: '', reason: '', selected: true }])}>Add</button>
                  </div>
                </div>
                {competitors.map((c, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-[24px_160px_1fr_auto] items-center">
                    <input type="checkbox" checked={c.selected} onChange={e => setCompetitors(competitors.map((x, i) => i === idx ? { ...x, selected: e.target.checked } : x))} className="size-4 accent-ink" />
                    <input className={field} placeholder="Brand" value={c.brand} onChange={e => setCompetitors(competitors.map((x, i) => i === idx ? { ...x, brand: e.target.value } : x))} />
                    <input className={field} placeholder="Reason" value={c.reason} onChange={e => setCompetitors(competitors.map((x, i) => i === idx ? { ...x, reason: e.target.value } : x))} />
                    <button type="button" className={secondary} onClick={() => setCompetitors(competitors.filter((_, i) => i !== idx))}>Remove</button>
                  </div>
                ))}
                <div className="flex items-center gap-3 pt-1">
                  <button type="button" className={primary} onClick={handleConfirmCompetitors}>Confirm &amp; Save</button>
                  <button type="button" className={secondary} onClick={() => setTab('ads')}>Next: Ads</button>
                  {compMsg && <span className="text-xs font-semibold text-[#2d6a3e]">{compMsg}</span>}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'ads' && (
        <div className="space-y-5">
          <section className="rounded-2xl border border-line bg-[#fffaf0] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold">Competitor Video Ads</h2>
                <p className="text-xs text-muted">Ads fetched from Meta’s public Ad Library.</p>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={refreshAds} onChange={e => setRefreshAds(e.target.checked)} /> Refresh</label>
                <button type="button" className={primary} disabled={adsLoading} onClick={handleFetchAds}>Find ads</button>
              </div>
            </div>
            {adsErr && <p className="text-xs font-semibold text-[#8a3922]">{adsErr}</p>}
            {adsMsg && <p className="text-xs font-semibold text-[#2d6a3e]">{adsMsg}</p>}

            {brandReports.map((rep, i) => (
              <div key={i} className="rounded-xl border border-line bg-paper p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{rep.brand}</strong>
                  <span className="text-muted">Kept {rep.kept_count} of {rep.raw_count}</span>
                </div>
                {rep.decision_note && <p className="text-muted">{rep.decision_note}</p>}
                {rep.error && <p className="text-[#8a3922]">{rep.error}</p>}
                {rep.returned_pages?.length > 0 ? (
                  <div className="space-y-1.5 border-t border-line pt-2">
                    <p className="font-semibold">Tick official advertiser page(s):</p>
                    <div className="space-y-1">
                      {rep.returned_pages.map(pg => {
                        const checked = (pageTicks[rep.brand] || []).includes(pg.page_id)
                        return (
                          <label key={pg.page_id} className="flex items-start gap-2 rounded-lg border border-line bg-[#fffaf0] p-2">
                            <input type="checkbox" checked={checked} onChange={e => {
                              const prev = pageTicks[rep.brand] || []
                              setPageTicks({ ...pageTicks, [rep.brand]: e.target.checked ? [...prev, pg.page_id] : prev.filter(id => id !== pg.page_id) })
                            }} />
                            <div>
                              <div className="font-semibold">{pg.page_name} <span className="font-normal text-muted">({pg.ad_count} ads)</span></div>
                              {pg.sample_ad?.ad_copy && <div className="text-muted line-clamp-2">{pg.sample_ad.ad_copy}</div>}
                            </div>
                          </label>
                        )
                      })}
                    </div>
                    <button type="button" className={secondary} onClick={() => void handleSavePages(rep.brand)}>Save Selected Pages &amp; Find Ads</button>
                  </div>
                ) : rep.kept_count === 0 && (
                  <div className="space-y-2 border-t border-line pt-2">
                    <p className="text-muted">No official Meta page matched <strong>{rep.brand}</strong>. Paste their Ad Library link or upload a video below:</p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        className={`${field} !mt-0 flex-1`}
                        type="url"
                        placeholder="https://www.facebook.com/ads/library/?...&view_all_page_id=..."
                        value={brandLinks[rep.brand] || ''}
                        onChange={e => setBrandLinks({ ...brandLinks, [rep.brand]: e.target.value })}
                      />
                      <button
                        type="button"
                        className={secondary}
                        onClick={async () => {
                          const link = (brandLinks[rep.brand] || '').trim()
                          if (!link) return
                          setAdsLoading(true)
                          try {
                            await apiJson('/ads/brand', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ brand: rep.brand, ad_library_link: link }),
                            })
                            await refreshSavedState()
                          } catch (err) {
                            setAdsErr(err instanceof Error ? err.message : 'Could not fetch from link')
                          } finally {
                            setAdsLoading(false)
                          }
                        }}
                      >
                        Use Link
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {ads.length > 0 && (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {ads.map(ad => (
                  <article key={ad.id} className="rounded-xl border border-line bg-paper p-3 text-xs space-y-2">
                    <video controls preload="metadata" poster={ad.preview_image || undefined} src={ad.video_url} className="aspect-video w-full rounded-lg bg-ink" />
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-sm">{ad.brand}</strong>
                      <span className="rounded-full bg-panel px-2 py-0.5 font-semibold">{ad.days_running}d running</span>
                    </div>
                    <p className="truncate text-muted">{ad.ad_copy || 'No ad text'}</p>
                    {ad.details_link && <a href={ad.details_link} target="_blank" rel="noreferrer" className="inline-block font-semibold underline">View on Meta</a>}
                  </article>
                ))}
              </div>
            )}

            {rejectedAds.length > 0 && (
              <details className="rounded-xl border border-line bg-paper p-3 text-xs">
                <summary className="cursor-pointer font-semibold">Not relevant ({rejectedAds.length})</summary>
                <div className="mt-2 space-y-2">
                  {rejectedAds.map(ad => (
                    <div key={ad.id} className="flex items-start justify-between gap-2 border-t border-line pt-2">
                      <div><strong>{ad.brand}</strong> · {ad.page_name}<div className="text-[#8a3922]">{ad.relevance?.reason}</div></div>
                      <button type="button" className={secondary} onClick={() => void handleRestore(ad.id)}>Add anyway</button>
                    </div>
                  ))}
                </div>
              </details>
            )}

            <details className="rounded-xl border border-line bg-paper p-3 text-xs">
              <summary className="cursor-pointer font-semibold">Add a video yourself</summary>
              <form onSubmit={handleManualUpload} className="mt-2 grid gap-2 sm:grid-cols-4 items-end">
                <label>Brand *<input className={field} required value={manualBrand} onChange={e => setManualBrand(e.target.value)} /></label>
                <label>Days<input type="number" min={0} className={field} value={manualDays} onChange={e => setManualDays(Number(e.target.value) || 0)} /></label>
                <label>Ad Copy<input className={field} value={manualCopy} onChange={e => setManualCopy(e.target.value)} /></label>
                <label>Video *<input type="file" accept="video/*" required className="mt-1 block w-full text-xs" onChange={e => setManualVideo(e.target.files?.[0] || null)} /></label>
                <button className={secondary}>Upload Video</button>
              </form>
            </details>
          </section>

          <section className="rounded-2xl border border-line bg-[#fffaf0] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Analysis &amp; Excel</h2>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={refreshAnalysis} onChange={e => setRefreshAnalysis(e.target.checked)} /> Re-analyse all</label>
                <button type="button" className={primary} disabled={analyseLoading} onClick={handleAnalyse}>Analyse Videos</button>
                <a href="/export" download="ad_studio_report.xlsx" className={secondary}>Download Excel</a>
              </div>
            </div>
            {analyseErr && <p className="text-xs font-semibold text-[#8a3922]">{analyseErr}</p>}
            {analyseMsg && <p className="text-xs font-semibold text-[#2d6a3e]">{analyseMsg}</p>}

            {spotlightAd && (
              <div className="rounded-2xl border border-ink bg-panel/45 p-4 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm">Longest-Running Ad: {spotlightAd.brand} · {spotlightAd.page_name}</strong>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-signal px-2.5 py-0.5 font-bold">{spotlightAd.days_running}d running</span>
                    {spotlightAd.details_link && <a href={spotlightAd.details_link} target="_blank" rel="noreferrer" className="font-semibold underline">View on Meta</a>}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 pt-1">
                  <div><strong>Hook:</strong> {spotlightAd.analysis?.hook || '—'}</div>
                  <div><strong>CTA:</strong> {spotlightAd.analysis?.cta || spotlightAd.cta || '—'}</div>
                  <div><strong>Language:</strong> {spotlightAd.analysis?.language || '—'}</div>
                  <div><strong>What happens:</strong> {spotlightAd.analysis?.actions || '—'}</div>
                  <div><strong>Spoken / Audio:</strong> {spotlightAd.analysis?.voiceover || '—'}</div>
                  <div><strong>Background &amp; Style:</strong> {spotlightAd.analysis?.visual_style || '—'}</div>
                  <div><strong>Target Audience:</strong> {spotlightAd.analysis?.target_audience || '—'}</div>
                  <div className="sm:col-span-2"><strong>Ad Text:</strong> {spotlightAd.ad_copy || '—'}</div>
                </div>
                <div className="pt-1">
                  <button type="button" className={primary} onClick={() => { setTab('make'); void loadMakeAdContext() }}>Build Veo Prompt</button>
                </div>
              </div>
            )}

            {ads.filter(a => a.analysis).map(ad => (
              <div key={ad.id} className="rounded-xl border border-line bg-paper p-3 text-xs space-y-1">
                <div><strong>{ad.brand} · {ad.page_name} ({ad.days_running}d)</strong></div>
                <div><strong>Hook:</strong> {ad.analysis?.hook}</div>
                <div><strong>Actions:</strong> {ad.analysis?.actions}</div>
                <div><strong>On-screen Text:</strong> {ad.analysis?.on_screen_text} · <strong>Language:</strong> {ad.analysis?.language} · <strong>Style:</strong> {ad.analysis?.visual_style}</div>
                <div><strong>Offer:</strong> {ad.analysis?.offer} · <strong>CTA:</strong> {ad.analysis?.cta}</div>
              </div>
            ))}

            {summaryRows.length > 0 && (
              <div className="overflow-x-auto pt-2">
                <h3 className="mb-1 text-sm font-bold">Brand Summary</h3>
                <table className="w-full text-left text-xs">
                  <thead className="bg-panel"><tr><th className="p-2">Brand</th><th className="p-2">Ads</th><th className="p-2">Longest</th><th className="p-2">Language</th><th className="p-2">What Happens</th><th className="p-2">CTAs</th></tr></thead>
                  <tbody>
                    {summaryRows.map(s => (
                      <tr key={s.brand} className="border-b border-line">
                        <td className="p-2 font-semibold">{s.brand}</td><td className="p-2">{s.ads_found}</td><td className="p-2">{s.longest_running_ad}</td><td className="p-2">{s.language}</td><td className="p-2 max-w-xs">{s.what_happens}</td><td className="p-2">{s.common_ctas}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'make' && (
        <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
          <aside className="space-y-4">
            <div className="rounded-2xl border border-line bg-[#fffaf0] p-4 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <strong>Saved Product</strong>
                <label className={`${secondary} cursor-pointer !min-h-8 !px-3 !text-xs`}>Replace Photo
                  <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void handleReplaceMakePhoto(f) }} />
                </label>
              </div>
              <div className="flex items-center gap-3">
                {makeCtx?.has_photo && <img src={`/product-photo?t=${photoBust}`} alt="Product" className="size-14 rounded-lg border border-line object-cover" />}
                <div>
                  <div className="font-semibold">{makeCtx?.product?.brand || 'No saved product yet'}</div>
                  <div className="text-muted">{makeCtx?.product?.product_category}</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-[#fffaf0] p-4 text-xs space-y-2">
              <strong>Competitor Hooks &amp; CTAs</strong>
              <div className="space-y-2">
                {(makeCtx?.competitor_ads || []).map(ad => (
                  <div key={ad.id} className={`rounded-xl border p-2.5 space-y-1 ${inspId === ad.id ? 'border-ink bg-panel' : 'border-line bg-paper'}`}>
                    <div className="flex justify-between"><strong>{ad.brand}</strong><span className="text-muted">{ad.days_running}d · {ad.video_url && <a href={ad.video_url} target="_blank" rel="noreferrer" className="underline">Video</a>}</span></div>
                    <div><strong>Hook:</strong> {ad.hook}</div>
                    <div><strong>CTA:</strong> {ad.cta}</div>
                    <button type="button" className={`${secondary} !min-h-8 !px-3 !text-xs`} onClick={() => setInspId(inspId === ad.id ? null : ad.id)}>{inspId === ad.id ? 'Selected' : 'Use as Inspiration'}</button>
                  </div>
                ))}
                {!makeCtx?.competitor_ads?.length && <p className="text-muted">No analysed ads yet.</p>}
              </div>
            </div>
          </aside>

          <div className="space-y-4">
            <div className="rounded-2xl border border-ink bg-panel/45 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-sm">Generate Prompt from Research</strong>
                  <p className="text-xs text-muted">Combines your product, photo, and analysed competitor hooks, actions, and CTAs.</p>
                </div>
                <button type="button" className={primary} disabled={quickLoading} onClick={() => void handleGenerateQuickPrompt()}>
                  Generate Prompt
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 text-xs font-semibold">
                <label>Goal<select className={field} value={goal} onChange={e => setGoal(e.target.value)}><option value="Sales / Purchases">Sales / Purchases</option><option value="Brand Awareness">Brand Awareness</option><option value="Website Traffic">Website Traffic</option><option value="App Installs">App Installs</option></select></label>
                <label>Person Age<select className={field} value={personAge} onChange={e => setPersonAge(e.target.value)}><option value="18–24">18–24</option><option value="25–35">25–35</option><option value="35–50">35–50</option><option value="No person (product only)">No person (product only)</option></select></label>
                <label>Ethnicity / Look<select className={field} value={ethnicity} onChange={e => setEthnicity(e.target.value)}><option value="Indian">Indian</option><option value="South Asian">South Asian</option><option value="Global / Diverse">Global / Diverse</option><option value="Studio / Product only">Studio / Product only</option></select></label>
              </div>
              <textarea
                className={field}
                rows={2}
                placeholder="Write your own prompt or add notes (e.g. target moms in Mumbai, 20% launch offer, energetic Hindi)..."
                value={quickNotes}
                onChange={e => setQuickNotes(e.target.value)}
              />
            </div>

            <div className="rounded-2xl border border-line bg-[#fffaf0] p-4">
              <div className="flex items-center justify-between">
                <strong className="text-sm">Video Settings · <span className="text-muted">Target: Veo (manual copy)</span></strong>
                <button type="button" className={`${secondary} !min-h-8 !px-3 !text-xs`} onClick={handleResetMakeChat}>New Ad Chat</button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                <label className="text-xs font-semibold">Aspect Ratio
                  <select className={field} value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}>
                    <option value="9:16">9:16 (Vertical)</option><option value="16:9">16:9 (Landscape)</option><option value="1:1">1:1 (Square)</option><option value="4:5">4:5 (Portrait)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold">Seconds
                  <select className={field} value={durationSec} onChange={e => setDurationSec(Number(e.target.value))}>
                    {[5, 6, 8, 10, 15].map(s => <option key={s} value={s}>{s}s</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Style
                  <select className={field} value={visualStyle} onChange={e => setVisualStyle(e.target.value)}>
                    {['UGC Handheld', 'Studio Product Demo', 'Cinematic', 'Fast-Cut / Dynamic', 'ASMR Close-Up'].map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold">Audio
                  <select className={field} value={audioMode} onChange={e => setAudioMode(e.target.value)}>
                    {['Voiceover + SFX', 'On-Screen Text + Music', 'ASMR / Natural Sound', 'Direct to Camera'].map(au => <option key={au} value={au}>{au}</option>)}
                  </select>
                </label>
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-[#fffaf0] p-4 space-y-3">
              <div className="space-y-2 rounded-xl border border-line bg-paper p-3 text-xs">
                {(makeCtx?.session?.history || []).map((m, i) => (
                  <div key={i} className={`rounded-lg p-2 ${m.role === 'user' ? 'ml-auto max-w-[85%] bg-panel' : 'bg-[#fffaf0]'}`}>
                    <strong>{m.role === 'user' ? 'You' : 'Assistant'}:</strong> {m.content}
                  </div>
                ))}
              </div>

              {!draft && makeCtx?.session?.current_question?.options && (
                <div className="flex flex-wrap gap-1.5">
                  {makeCtx.session.current_question.options.map(opt => (
                    <button key={opt} type="button" className="rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold hover:border-ink" onClick={() => void sendMakeChat(opt)}>{opt}</button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <input className={`${field} !mt-0 flex-1`} placeholder="Type your answer, script, or requested change (e.g. 6 seconds, softer tone)..." value={chatInput} onChange={e => setChatInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void sendMakeChat(null, false) } }} />
                <button type="button" className={primary} disabled={chatLoading} onClick={() => void sendMakeChat(null, false)}>Send</button>
                {draft && <button type="button" className="rounded-full bg-[#2d6a3e] px-5 py-2 text-sm font-bold text-[#fffaf0]" disabled={chatLoading} onClick={() => void sendMakeChat('', true)}>Approve</button>}
              </div>
              {chatErr && <p className="text-xs font-semibold text-[#8a3922]">{chatErr}</p>}
            </div>

            {draft && (
              <div className="ai-reveal rounded-2xl border border-line bg-[#fffaf0] p-4 text-xs space-y-2">
                <div><strong className="text-sm">{approved ? 'Approved Ad Package' : 'Draft Script & Veo Prompt'}</strong></div>
                <div><strong>Script:</strong> {draft.script}</div>
                <div><strong>Voiceover:</strong> {draft.voiceover}</div>
                <div><strong>Shot List:</strong><ul className="ml-4 list-disc">{(draft.shot_list || []).map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                {approved && (
                  <div className="rounded-xl border border-[#2d6a3e] bg-paper p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>Target: Veo (manual copy)</strong>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={primary} onClick={() => { void navigator.clipboard.writeText(draft.veo_prompt); setCopiedVeo(true); setTimeout(() => setCopiedVeo(false), 1500) }}>{copiedVeo ? 'Copied!' : 'Copy for Veo'}</button>
                        <button type="button" className={secondary} onClick={() => downloadPromptTxt(draft.veo_prompt)}>Download Prompt</button>
                        {makeCtx?.has_photo && <a href="/product-photo" download="product-reference.png" className={secondary}>Download Product Image</a>}
                        <a href="https://labs.google/fx/tools/flow" target="_blank" rel="noreferrer" className={secondary}>Make ad in Veo</a>
                      </div>
                    </div>
                    <p className="rounded-lg bg-[#ffe1a3] px-2.5 py-1.5 font-medium">Attach your saved product photo in Veo as the image reference.</p>
                    <pre className="whitespace-pre-wrap rounded-lg bg-[#fffaf0] p-2.5">{draft.veo_prompt}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
