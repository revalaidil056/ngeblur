function ShowcaseScene({ variant }) {
  const isAfter = variant === "after";
  const blurId = `face-blur-${variant}`;

  return (
    <svg
      viewBox="0 0 520 300"
      role="img"
      aria-label={isAfter ? "Contoh foto sesudah wajah diburamkan" : "Contoh foto sebelum wajah diburamkan"}
      className="block w-full h-auto"
    >
      <defs>
        <filter id={blurId} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <clipPath id={`frame-${variant}`}>
          <rect x="0" y="0" width="520" height="300" rx="0" />
        </clipPath>
      </defs>

      <g clipPath={`url(#frame-${variant})`}>
        <rect width="520" height="300" fill="#EBF2FE" />
        <circle cx="420" cy="52" r="92" fill="#FFFFFF" opacity="0.65" />
        <circle cx="70" cy="270" r="120" fill="#DCE8FD" />

        {/* Latar jauh */}
        <rect x="0" y="218" width="520" height="82" fill="#D8E5FC" />
        <rect x="40" y="170" width="52" height="70" rx="6" fill="#C7D9F9" />
        <rect x="420" y="150" width="64" height="90" rx="6" fill="#C7D9F9" />

        {/* Orang kiri */}
        <g>
          <path d="M96 300c4-62 34-92 78-92s74 30 78 92Z" fill="#4688F1" />
          <rect x="158" y="168" width="32" height="46" rx="14" fill="#E7B48F" />
          <circle cx="174" cy="146" r="40" fill="#F1C3A1" />
          <path d="M134 142c0-30 18-48 40-48s40 18 40 48c-10-14-22-20-40-20s-30 6-40 20Z" fill="#3A3E46" />
          {!isAfter && (
            <>
              <circle cx="160" cy="146" r="4" fill="#22252A" />
              <circle cx="188" cy="146" r="4" fill="#22252A" />
              <path d="M162 164c7 6 17 6 24 0" stroke="#B87555" strokeWidth="4" strokeLinecap="round" fill="none" />
            </>
          )}
          {isAfter && (
            <ellipse cx="174" cy="150" rx="34" ry="42" fill="#D9A98B" filter={`url(#${blurId})`} />
          )}
        </g>

        {/* Orang kanan */}
        <g>
          <path d="M278 300c4-58 32-88 74-88s70 30 74 88Z" fill="#8FB5F7" />
          <rect x="337" y="174" width="30" height="44" rx="14" fill="#D9A07A" />
          <circle cx="352" cy="150" r="38" fill="#EBB894" />
          <path d="M314 146c2-30 18-46 38-46s36 16 38 46c-8-12-20-18-38-18s-30 6-38 18Z" fill="#2F3238" />
          {!isAfter && (
            <>
              <circle cx="339" cy="150" r="4" fill="#22252A" />
              <circle cx="365" cy="150" r="4" fill="#22252A" />
              <path d="M341 167c7 5 15 5 22 0" stroke="#B87555" strokeWidth="4" strokeLinecap="round" fill="none" />
            </>
          )}
          {isAfter && (
            <g>
              <ellipse cx="352" cy="154" rx="33" ry="40" fill="#D9A07A" filter={`url(#${blurId})`} />
              <rect x="326" y="132" width="52" height="44" rx="8" fill="#F1C3A1" opacity="0" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}

function ShowcaseCard({ variant, label, className }) {
  const isAfter = variant === "after";
  return (
    <div
      className={`relative rounded-2xl overflow-hidden border border-[#E2E6ED] bg-white shadow-[0_1px_2px_rgba(34,37,42,0.04)] ${className}`}
    >
      <span
        className={`absolute top-3 left-3 z-10 text-[11px] font-semibold tracking-wide px-3 py-1 rounded-full ${
          isAfter ? "bg-[#4688F1] text-white" : "bg-[#22252A] text-white"
        }`}
      >
        {label}
      </span>
      <ShowcaseScene variant={variant} />
    </div>
  );
}

const QUICK_LINKS = [
  { label: "Gaussian Blur", style: "gaussian" },
  { label: "Pikselasi Wajah", style: "pixelate" },
  { label: "Kotak Hitam", style: "blackbox" },
];

export default function HomeView({ onPhoto, onVideo, onStyle, onLink }) {
  return (
    <main className="bg-white">
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-2 gap-12 lg:gap-14 items-center">
        {/* Kolom kiri */}
        <div className="min-w-0">
          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#4688F1] bg-[#EBF2FE] rounded-full px-3 py-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4688F1]" />
            Tanpa daftar akun
          </span>

          <h1 className="mt-5 text-4xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight leading-[1.08] text-[#22252A]">
            Blur Wajah Gratis &amp; Menjaga{" "}
            <span className="text-[#4688F1]">Privasi</span>
          </h1>

          <p className="mt-5 text-base sm:text-lg leading-relaxed text-[#5F6672] max-w-xl">
            Deteksi dan blur wajah otomatis di foto dan video. Blur semua wajah atau pilih
            wajah tertentu. File asli tetap di perangkat; blur dirender di browser Anda.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row flex-wrap gap-3">
            <button
              type="button"
              onClick={onPhoto}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#4688F1] hover:bg-[#3373DC] text-white text-sm sm:text-base font-semibold transition-colors min-h-[48px]"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <rect x="3" y="4" width="18" height="16" rx="3" />
                <circle cx="8.5" cy="9.5" r="1.5" />
                <path d="M21 16l-5-5-6 6-3-3-4 4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Blur Wajah di Foto
            </button>
            <button
              type="button"
              onClick={onVideo}
              className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-white border border-[#4688F1] text-[#4688F1] hover:bg-[#EBF2FE] text-sm sm:text-base font-semibold transition-colors min-h-[48px]"
            >
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <rect x="3" y="5" width="13" height="14" rx="3" />
                <path d="M16 10l5-3v10l-5-3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Blur Wajah di Video
            </button>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm">
            <span className="text-[#5F6672]">Gaya cepat:</span>
            {QUICK_LINKS.map((item) => (
              <button
                key={item.style}
                type="button"
                onClick={() => onStyle(item.style)}
                className="text-[#5F6672] underline decoration-[#E2E6ED] underline-offset-4 hover:text-[#4688F1] hover:decoration-[#4688F1] transition-colors py-1"
              >
                {item.label}
              </button>
            ))}
            <span className="hidden sm:inline text-[#E2E6ED]" aria-hidden="true">
              |
            </span>
            <button
              type="button"
              onClick={onLink}
              className="inline-flex items-center gap-1.5 text-[#4688F1] font-medium hover:text-[#3373DC] transition-colors py-1"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M10 13a5 5 0 0 0 7.07 0l2.12-2.12a5 5 0 0 0-7.07-7.07L11 4.93" strokeLinecap="round" />
                <path d="M14 11a5 5 0 0 0-7.07 0L4.81 13.12a5 5 0 0 0 7.07 7.07L13 19.07" strokeLinecap="round" />
              </svg>
              Dari Link Sosmed
            </button>
          </div>
        </div>

        {/* Kolom kanan: showcase bertumpuk */}
        <div className="relative min-w-0">
          <div className="relative mx-auto max-w-[520px]">
            <div
              className="absolute -top-8 -right-6 w-44 h-44 rounded-full bg-[#EBF2FE] pointer-events-none"
              aria-hidden="true"
            />
            <div
              className="absolute -bottom-10 -left-8 w-36 h-36 rounded-full bg-[#F5F6FA] pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative pt-2">
              <ShowcaseCard
                variant="before"
                label="Sebelum"
                className="w-[88%] -rotate-2"
              />
              <ShowcaseCard
                variant="after"
                label="Sesudah"
                className="w-[88%] ml-auto -mt-6 sm:-mt-10 rotate-2"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Ringkasan kemampuan */}
      <section className="border-t border-[#E2E6ED] bg-[#F5F6FA]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <div>
            <h2 className="font-semibold text-[#22252A]">Tiga gaya sensor</h2>
            <p className="mt-1.5 text-[#5F6672] leading-relaxed">
              Gaussian Blur, Pikselasi Wajah, dan Kotak Hitam dengan slider kekuatan.
            </p>
          </div>
          <div>
            <h2 className="font-semibold text-[#22252A]">Pilih wajah tertentu</h2>
            <p className="mt-1.5 text-[#5F6672] leading-relaxed">
              Klik wajah di preview atau thumbnail untuk menyalakan dan mematikan blur. Ada juga blur manual.
            </p>
          </div>
          <div>
            <h2 className="font-semibold text-[#22252A]">File tetap di perangkat</h2>
            <p className="mt-1.5 text-[#5F6672] leading-relaxed">
              File asli tidak diunggah. Hanya frame resolusi rendah yang dipakai sementara di memori server untuk deteksi wajah; blur dirender di browser.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
