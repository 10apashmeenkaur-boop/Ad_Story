import { useEffect, useRef, useState } from 'react'
import { MyAds } from './MyAds'
import { Studio } from './Studio'

const pages = ['Home', 'Studio', 'My Ads'] as const
type Page = typeof pages[number]

const currentPage = (): Page => {
  const h = window.location.hash
  if (h === '#studio') return 'Studio'
  if (h === '#my-ads') return 'My Ads'
  return 'Home'
}

const urlPath = (page: Page) => `#${page.toLowerCase().replace(' ', '-')}`

function WavyText({ text }: { text: string }) {
  return (
    <span aria-label={text}>
      {text.split('').map((ch, i) => (
        <span key={i} className="wavy-letter" style={{ ['--i' as string]: i }}>
          {ch === ' ' ? '\u00A0' : ch}
        </span>
      ))}
    </span>
  )
}

function Header({ page }: { page: Page }) {
  const home = page === 'Home'
  return (
    <header className={`top-0 z-20 w-full ${home ? 'absolute inset-x-0 text-[#fff8eb]' : 'sticky border-b border-line bg-[#faf8f2] text-ink'}`}>
      <div className={`mx-auto flex max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-8 xl:px-14 ${home ? 'py-3 md:py-4' : 'py-2.5'}`}>
        <a href={urlPath('Home')} className="inline-flex min-h-10 items-center font-display text-[22px] font-bold leading-none tracking-[-0.035em]" aria-label={home ? 'Ad Story home' : 'Ad Studio home'}>
          {home ? 'Ad Story' : 'Ad Studio'}
        </a>
        <div className="flex items-center gap-1.5">
          {pages.map(p => (
            <a
              key={p}
              href={urlPath(p)}
              aria-current={p === page ? 'page' : undefined}
              className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-bold transition-colors ${
                home
                  ? p === page
                    ? 'text-signal underline decoration-1 underline-offset-8'
                    : 'hover:text-signal'
                  : p === page
                    ? 'bg-signal text-ink'
                    : 'hover:bg-panel'
              }`}
            >
              {p}
            </a>
          ))}
        </div>
      </div>
    </header>
  )
}

function Home() {
  const [image, setImage] = useState<'pending' | 'ready' | 'failed'>('pending')
  const [filmFailed, setFilmFailed] = useState(false)
  return (
    <>
      <section className="relative isolate flex w-full overflow-hidden bg-[#120d09] text-[#fff8eb]">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 motion-safe:animate-iris">
          {image !== 'failed' && (
            <img
              src="/studio-camera.webp"
              alt=""
              onLoad={() => setImage('ready')}
              onError={() => setImage('failed')}
              className="absolute inset-0 size-full origin-[72%_49%] object-cover object-[63%_center] motion-safe:animate-camera md:object-[center_48%]"
              fetchPriority="high"
            />
          )}
          {image === 'ready' && (
            <div className="absolute inset-0 hidden origin-[72%_49%] bg-[url('/studio-camera.webp')] bg-cover bg-[position:63%_center] opacity-0 motion-safe:block motion-safe:animate-cut md:bg-center" />
          )}
          <div className="absolute inset-0 bg-[#120d09]/60 md:bg-[#120d09]/52" />
          <div className="absolute left-[65%] top-[38%] w-[74vw] max-w-[560px] -translate-x-1/2 -translate-y-1/2 text-signal md:left-[72%] md:top-[51%] md:w-[40vw]">
            <svg viewBox="0 0 400 400" fill="none" className="w-full opacity-70 motion-safe:animate-focus">
              <circle cx="200" cy="200" r="188" stroke="currentColor" strokeOpacity=".5" strokeDasharray="1 5" />
              <path d="M31 125A185 185 0 0 1 124 32M369 275A185 185 0 0 1 276 368M199 29h2m-2 342h2M29 199v2m342-2v2" stroke="currentColor" />
              <path d="M188 200h24m-12-12v24" stroke="currentColor" strokeOpacity=".72" />
            </svg>
            {image === 'ready' && <span className="absolute inset-[15%] hidden rounded-full border border-signal opacity-0 motion-safe:block motion-safe:animate-exposure" />}
          </div>
          {image === 'ready' && (
            <>
              <span className="absolute inset-y-0 left-full hidden w-16 border-l border-[#ffdf93]/75 bg-signal/15 opacity-0 motion-safe:block motion-safe:animate-scan" />
              <span className="absolute inset-0 hidden bg-[#ffe9b6] opacity-0 motion-safe:block motion-safe:animate-shutter" />
            </>
          )}
        </div>
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-5 bottom-5 top-40 text-signal/65 sm:inset-x-8 sm:bottom-7 sm:top-32 md:top-25">
          <span className="absolute left-0 top-0 size-5 rounded-tl-lg border-l border-t" />
          <span className="absolute right-0 top-0 size-5 rounded-tr-lg border-r border-t" />
          <span className="absolute bottom-0 left-0 size-5 rounded-bl-lg border-b border-l" />
          <span className="absolute bottom-0 right-0 size-5 rounded-br-lg border-b border-r" />
        </div>
        <div className="relative mx-auto flex min-h-[max(650px,94svh)] w-full max-w-[1600px] flex-col items-start justify-end px-8 pb-24 pt-48 sm:px-14 md:min-h-[max(640px,94svh)] md:justify-center md:pb-24 md:pt-36 xl:px-20">
          {image === 'failed' && <span className="mb-2 text-sm">Camera visual unavailable</span>}
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-wide text-signal sm:mb-6">
            <span className="size-2 rounded-full bg-signal" />
            <WavyText text="Competitive ad research" />
          </p>
          <h1 className="font-display text-[clamp(2.5rem,8vw,7.25rem)] font-black leading-[0.97] tracking-[-0.05em]">
            <span className="block motion-safe:animate-title motion-safe:[animation-delay:.22s]">Make ads</span>
            <span className="block text-signal motion-safe:animate-title motion-safe:[animation-delay:.43s]">with an edge.</span>
          </h1>
          <p className="mb-6 mt-5 max-w-[350px] text-base font-medium leading-relaxed sm:mb-8 sm:mt-6 sm:text-lg">
            See what rivals run. Find what they miss. Plan your next video ad.
          </p>
          <a href={urlPath('Studio')} className="inline-flex min-h-[54px] items-center justify-center rounded-full bg-signal px-7 py-3 text-base font-bold text-ink transition-colors hover:bg-action">
            Start research
          </a>
        </div>
      </section>
      <section aria-labelledby="workflow-title" className="border-t border-[#54412e] bg-[#120d09] px-8 py-14 text-[#fff8eb] sm:px-14 sm:py-20 xl:px-20">
        <div className="mx-auto grid max-w-[1440px] items-center gap-9 md:grid-cols-[1fr_0.92fr] md:gap-12 xl:gap-24">
          <div>
            <p className="mb-4 text-sm font-semibold text-signal">The workflow</p>
            <h2 id="workflow-title" className="font-display text-[clamp(2.25rem,5vw,5.25rem)] font-extrabold leading-[1.02] tracking-[-0.05em]">
              From first look<br className="hidden lg:inline" /> to shot list.
            </h2>
            <ol className="mt-7 divide-y divide-[#54412e] border-y border-[#54412e]">
              {[
                ['01', 'See what’s running', 'Shortlist brands and review their sample video ads.'],
                ['02', 'Find your angle', 'Compare hooks, offers, and creative patterns.'],
                ['03', 'Plan the shoot', 'Refine an idea into a script, shot list, and Veo video prompt.'],
              ].map(([number, title, copy]) => (
                <li key={number} className="grid grid-cols-[2rem_1fr] items-baseline gap-x-3 py-3.5">
                  <span className="text-sm font-semibold text-signal">{number}</span>
                  <div>
                    <h3 className="font-bold">{title}</h3>
                    <p className="mt-1 text-sm leading-relaxed text-[#e0cbb3]">{copy}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <figure className="relative aspect-[5/4] overflow-hidden rounded-[1.6rem] bg-[#2a1c11] sm:rounded-[2.4rem] md:aspect-[5/6] xl:aspect-[6/5]">
            {filmFailed ? (
              <div className="grid h-full place-items-center text-sm text-[#fff8eb]">Film image unavailable</div>
            ) : (
              <img src="/studio-film.webp" alt="Amber light catching the edges of two analog film strips" loading="lazy" onError={() => setFilmFailed(true)} className="size-full object-cover" />
            )}
          </figure>
        </div>
      </section>
    </>
  )
}

export default function App() {
  const [page, setPage] = useState<Page>(currentPage)
  const main = useRef<HTMLElement>(null)

  useEffect(() => {
    const navigate = () => {
      setPage(currentPage())
      window.scrollTo(0, 0)
      main.current?.focus({ preventScroll: true })
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  return (
    <div className="flex min-h-svh flex-col">
      <Header page={page} />
      <main
        key={page}
        tabIndex={-1}
        ref={main}
        className={
          page === 'Home'
            ? 'w-full flex-1 outline-none motion-safe:animate-swipe'
            : 'mx-auto w-full max-w-[1440px] flex-1 px-5 outline-none sm:px-9 xl:px-14 motion-safe:animate-swipe'
        }
      >
        {page === 'Home' && <Home />}
        {page === 'Studio' && <Studio />}
        {page === 'My Ads' && <MyAds />}
      </main>
      <footer className={page === 'Home' ? 'border-t border-[#5c4630] bg-scene text-paper' : 'border-t border-line text-muted'}>
        <div className="mx-auto flex min-h-[48px] max-w-[1600px] items-center justify-between px-5 py-2 text-sm sm:px-8 xl:px-14">
          <span>© {new Date().getFullYear()} Ad Studio</span>
        </div>
      </footer>
    </div>
  )
}
