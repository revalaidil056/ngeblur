import { useId } from "react";

// Logo inline (tanpa file gambar eksternal): bingkai rounded-square terang,
// 4 sudut viewfinder gelap, dan siluet kepala berambut gelap dengan elips
// wajah yang di-blur halus.
export default function BrandLogo({ className = "" }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const blurId = `ngb-blur-${uid}`;
  const clipId = `ngb-clip-${uid}`;

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <svg
        viewBox="0 0 32 32"
        className="h-8 w-8 shrink-0"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <filter id={blurId} x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="1.15" />
          </filter>
          <clipPath id={clipId}>
            <rect x="1" y="1" width="30" height="30" rx="8.5" />
          </clipPath>
        </defs>

        <rect
          x="1"
          y="1"
          width="30"
          height="30"
          rx="8.5"
          fill="#FFFFFF"
          stroke="#E2E6ED"
          strokeWidth="1.5"
        />

        <g clipPath={`url(#${clipId})`}>
          <g
            fill="none"
            stroke="#22252A"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 9.4V6.9c0-.5.4-.9.9-.9h2.5" />
            <path d="M22.6 6h2.5c.5 0 .9.4.9.9v2.5" />
            <path d="M6 22.6v2.5c0 .5.4.9.9.9h2.5" />
            <path d="M22.6 26h2.5c.5 0 .9-.4.9-.9v-2.5" />
          </g>

          <ellipse
            cx="16"
            cy="16.7"
            rx="4.2"
            ry="5.1"
            fill="#E7C7AD"
            filter={`url(#${blurId})`}
          />

          <path
            d="M10.9 18.4c-1-1.5-1.5-3.2-1.5-5.2C9.4 8.8 12.1 6 16 6s6.6 2.8 6.6 7.2c0 2-.5 3.7-1.5 5.2-.3-1.6-.9-2.9-1.6-3.9-1.1.8-2.4 1.2-3.9 1.2-1.4 0-2.7.4-3.7 1.2-.5.5-.9 1-1 1.5Z"
            fill="#22252A"
          />

        </g>
      </svg>

      <span className="font-display text-[17px] font-bold lowercase leading-none tracking-[-0.035em] text-[#22252A]">
        ngeblur
      </span>
    </span>
  );
}
