import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

function Reindeer({ x, y, lead = false }: { x: number; y: number; lead?: boolean }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Back legs (darker brown) */}
      <g className="reindeer-leg-b">
        <line x1="22" y1="34" x2="17" y2="50" stroke="#6f4427" strokeWidth="4" strokeLinecap="round" />
        <g transform="translate(17, 50)" className="reindeer-lower-b">
          <line x1="0" y1="0" x2="-4" y2="14" stroke="#5a351d" strokeWidth="3.2" strokeLinecap="round" />
        </g>
      </g>
      <g className="reindeer-leg-a">
        <line x1="56" y1="34" x2="62" y2="49" stroke="#6f4427" strokeWidth="4" strokeLinecap="round" />
        <g transform="translate(62, 49)" className="reindeer-lower-a">
          <line x1="0" y1="0" x2="5" y2="14" stroke="#5a351d" strokeWidth="3.2" strokeLinecap="round" />
        </g>
      </g>

      {/* Body & tail */}
      <ellipse cx="38" cy="28" rx="26" ry="12" fill="#8b5834" />
      <path d="M12 24 Q6 20 8 15 Q14 18 15 24 Z" fill="#e8d4bc" />

      {/* Neck & head */}
      <path d="M54 24 L67 7 L76 11 L64 31 Z" fill="#8b5834" />
      <ellipse cx="75" cy="11" rx="11" ry="6.5" fill="#9c643d" />
      {/* Ear */}
      <ellipse cx="67" cy="4" rx="4" ry="2.2" transform="rotate(-25 67 4)" fill="#7a4c2c" />
      {/* Eye */}
      <circle cx="75" cy="9.5" r="1.4" fill="#1a110b" />
      {/* Antlers */}
      <path d="M68 5 L64 -7 M66 -2 L71 -5 M65 -4 L60 -5" stroke="#e8d4bc" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M71 5 L70 -6 M71 -1 L76 -3" stroke="#e8d4bc" strokeWidth="1.9" strokeLinecap="round" />

      {/* Harness collar & bell */}
      <path d="M54 21 Q62 24 64 31" stroke="#b92b27" strokeWidth="3.2" fill="none" />
      <circle cx="63" cy="29" r="2.6" fill="#ffca55" />

      {/* Nose (glowing red on lead reindeer) */}
      {lead ? (
        <>
          <circle cx="86" cy="11.5" r="7" fill="#ff3b30" opacity="0.35" />
          <circle cx="86" cy="11.5" r="3.4" fill="#ff3b30" />
          <circle cx="85" cy="10.5" r="1" fill="#ffd6d3" />
        </>
      ) : (
        <circle cx="85" cy="11.5" r="2.3" fill="#2d1a10" />
      )}

      {/* Front legs (brighter brown) */}
      <g className="reindeer-leg-a">
        <line x1="20" y1="34" x2="14" y2="50" stroke="#9c643d" strokeWidth="4.2" strokeLinecap="round" />
        <g transform="translate(14, 50)" className="reindeer-lower-a">
          <line x1="0" y1="0" x2="-5" y2="14" stroke="#8b5834" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      </g>
      <g className="reindeer-leg-b">
        <line x1="54" y1="34" x2="60" y2="49" stroke="#9c643d" strokeWidth="4.2" strokeLinecap="round" />
        <g transform="translate(60, 49)" className="reindeer-lower-b">
          <line x1="0" y1="0" x2="6" y2="14" stroke="#8b5834" strokeWidth="3.4" strokeLinecap="round" />
        </g>
      </g>
    </g>
  )
}

export function SantaLoader({ label }: { label: string }) {
  const [shownLabel, setShownLabel] = useState(label)
  const [pendingLabel, setPendingLabel] = useState(label)

  useEffect(() => {
    setPendingLabel(label)
  }, [label])

  // Lock page scroll while overlay is mounted
  useEffect(() => {
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prevOverflow
    }
  }, [])

  return createPortal(
    <div
      className="santa-overlay"
      style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
      role="status"
      aria-live="polite"
    >
      <div className="santa-stage flex w-[min(620px,94vw)] flex-col items-center">
        <svg viewBox="0 0 560 155" className="w-full drop-shadow-[0_12px_28px_rgba(0,0,0,0.55)]" fill="none" aria-hidden="true">
          {/* Sparkle & snow trail behind sleigh */}
          <g className="sparkle-1">
            <circle cx="76" cy="96" r="2.6" fill="#ffca55" />
            <path d="M52 106 L58 106 M55 103 L55 109" stroke="#fff8eb" strokeWidth="1.6" strokeLinecap="round" />
          </g>
          <g className="sparkle-2">
            <circle cx="66" cy="72" r="2.2" fill="#fff8eb" />
            <path d="M84 114 L90 114 M87 111 L87 117" stroke="#ffca55" strokeWidth="1.6" strokeLinecap="round" />
          </g>
          <g className="sparkle-3">
            <circle cx="94" cy="84" r="2" fill="#ffdf93" />
            <circle cx="42" cy="86" r="1.8" fill="#fff8eb" />
          </g>
          <g className="sparkle-4">
            <path d="M68 54 L74 54 M71 51 L71 57" stroke="#ffca55" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="106" cy="112" r="2.2" fill="#fff8eb" />
          </g>

          <g className="santa-rig">
            {/* Loose reins to both reindeer */}
            <path d="M214 70 Q272 86 332 68" stroke="#ffca55" strokeWidth="1.8" strokeOpacity="0.9" className="rein-sway" />
            <path d="M214 72 Q318 92 424 64" stroke="#ffca55" strokeWidth="1.8" strokeOpacity="0.9" className="rein-sway" />

            {/* Big gift sack & presents peeking out */}
            <rect x="116" y="45" width="16" height="16" rx="2" transform="rotate(-12 116 45)" fill="#2d7a4f" stroke="#ffca55" strokeWidth="1.2" />
            <rect x="132" y="40" width="15" height="16" rx="2" transform="rotate(8 132 40)" fill="#3b78eb" stroke="#ffca55" strokeWidth="1.2" />
            <path d="M104 82 C100 56, 124 46, 146 58 C156 64, 156 84, 146 90 L108 90 Z" fill="#8b4513" stroke="#ffca55" strokeWidth="1.4" />

            {/* Santa */}
            {/* Red coat torso */}
            <path d="M158 88 C158 64, 194 64, 196 88 Z" fill="#c92a2a" />
            {/* Black belt & gold buckle */}
            <rect x="159" y="79" width="36" height="5" rx="1.5" fill="#18120e" />
            <rect x="174" y="78" width="7" height="7" rx="1" fill="none" stroke="#ffca55" strokeWidth="1.8" />
            {/* Arm & mitten holding reins */}
            <path d="M188 70 L209 71" stroke="#c92a2a" strokeWidth="7" strokeLinecap="round" />
            <circle cx="212" cy="71" r="4.5" fill="#2b211a" stroke="#fff8eb" strokeWidth="1.2" />
            {/* Head, rosy cheeks, eyes */}
            <circle cx="177" cy="52" r="11" fill="#ffd1b3" />
            <circle cx="182" cy="53" r="2.3" fill="#ff7b7b" opacity="0.65" />
            <circle cx="181" cy="49.5" r="1.4" fill="#1a110b" />
            {/* Fluffy white beard & moustache */}
            <path d="M168 54 C166 68, 189 70, 189 55 Q182 59 175 55 Z" fill="#fffaf0" />
            <path d="M174 54 Q180 51 186 55 Q180 58 174 54 Z" fill="#ffffff" />
            {/* Red hat with white trim & pom-pom */}
            <path d="M165 46 C168 31, 186 30, 188 45 Z" fill="#c92a2a" />
            <path d="M165 44 Q157 38 153 45" stroke="#c92a2a" strokeWidth="6" strokeLinecap="round" />
            <circle cx="151" cy="46" r="4" fill="#fffaf0" />
            <rect x="164" y="42" width="25" height="5" rx="2.5" fill="#fffaf0" />

            {/* Curved deep-red sleigh with gold runners */}
            <path d="M90 116 Q155 126 226 106 Q236 102 238 94" stroke="#ffca55" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            <path d="M118 116 L124 102 M186 113 L192 100" stroke="#ffca55" strokeWidth="2.8" strokeLinecap="round" />
            <path d="M94 98 C92 78, 108 72, 120 84 L198 84 C212 84, 218 68, 226 68 C230 68, 232 74, 226 84 C220 96, 206 104, 190 104 L104 104 C98 104, 94 102, 94 98 Z" fill="#9e1c1c" stroke="#ffca55" strokeWidth="2" />

            {/* Back reindeer & lead reindeer with glowing red nose */}
            <Reindeer x={274} y={44} />
            <Reindeer x={374} y={39} lead />
          </g>
        </svg>

        <p
          className="santa-text mt-1 text-center text-sm font-semibold tracking-wide text-[#fff8eb]"
          onAnimationIteration={() => setShownLabel(pendingLabel)}
        >
          {shownLabel}
        </p>
      </div>
    </div>,
    document.body
  )
}
