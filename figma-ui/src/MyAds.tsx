import { useEffect, useState } from 'react'
import { apiJson } from './api'

type HistoryItem = {
  id: string
  created_at: string
  product: Record<string, string>
  video_settings: { aspect_ratio?: string; duration_seconds?: number; visual_style?: string }
  draft: { script?: string; voiceover?: string; shot_list?: string[]; veo_prompt?: string }
}

export function MyAds() {
  const [items, setItems] = useState<HistoryItem[]>([])
  const [currentProduct, setCurrentProduct] = useState<Record<string, string> | null>(null)
  const [copiedId, setCopiedId] = useState('')

  useEffect(() => {
    void apiJson<{ items: HistoryItem[]; current_product: Record<string, string> | null }>('/history')
      .then(res => {
        setItems(res.items || [])
        setCurrentProduct(res.current_product || null)
      })
      .catch(() => {})
  }, [])

  return (
    <div className="space-y-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">My Ads</h1>
          <p className="text-sm text-muted">History of products and Veo video ads you have created.</p>
        </div>
        <a
          href="#studio"
          onClick={() => sessionStorage.setItem('studio_tab', 'make')}
          className="inline-flex min-h-10 items-center rounded-full bg-signal px-5 py-2 text-sm font-bold text-ink hover:bg-action"
        >
          Make ad
        </a>
      </div>

      {currentProduct && (
        <section className="rounded-2xl border border-line bg-[#fffaf0] p-4 text-xs">
          <div className="font-bold text-sm">Active Product: {currentProduct.brand}</div>
          <div className="text-muted">{currentProduct.product_category} · {currentProduct.country}</div>
          <p className="mt-1">{currentProduct.description}</p>
        </section>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-line bg-panel p-5 text-sm">
          No approved Veo ads yet. Go to <strong>Studio → Make Ad (Veo)</strong> and approve an ad to see it in your history.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map(item => (
            <article key={item.id} className="rounded-2xl border border-line bg-[#fffaf0] p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong className="text-sm">{item.product?.brand}</strong>
                  <span className="ml-2 text-muted">{item.product?.product_category} · {item.video_settings?.aspect_ratio || '9:16'} · {item.video_settings?.duration_seconds || 8}s</span>
                </div>
                <button
                  type="button"
                  className="rounded-full bg-signal px-4 py-1.5 font-bold text-ink hover:bg-action"
                  onClick={() => {
                    void navigator.clipboard.writeText(item.draft?.veo_prompt || '')
                    setCopiedId(item.id)
                    setTimeout(() => setCopiedId(''), 1500)
                  }}
                >
                  {copiedId === item.id ? 'Copied!' : 'Copy for Veo'}
                </button>
              </div>
              <div><strong>Script:</strong> {item.draft?.script}</div>
              <pre className="whitespace-pre-wrap rounded-xl bg-paper p-3">{item.draft?.veo_prompt}</pre>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
