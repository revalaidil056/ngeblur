const MENU = [
  { id: "foto", label: "Blur Foto", action: "photo" },
  { id: "video", label: "Blur Video", action: "video" },
  { id: "link", label: "Dari Link", action: "link" },
];

export default function Navbar({ active, onHome, onBlurPhoto, onBlurVideo, onFromLink }) {
  const handlers = {
    photo: onBlurPhoto,
    video: onBlurVideo,
    link: onFromLink,
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-[#E2E6ED]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onHome}
          className="flex items-center gap-2.5 shrink-0 text-[#22252A]"
          aria-label="Kembali ke beranda FaceBlur"
        >
          <span className="w-8 h-8 rounded-lg bg-[#EBF2FE] text-[#4688F1] flex items-center justify-center">
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="9" strokeDasharray="3 3" />
              <circle cx="9.5" cy="10" r="1" fill="currentColor" stroke="none" />
              <circle cx="14.5" cy="10" r="1" fill="currentColor" stroke="none" />
              <path d="M9 14.5c1.6 1.2 4.4 1.2 6 0" strokeLinecap="round" />
            </svg>
          </span>
          <span className="text-base font-bold tracking-tight">FaceBlur</span>
        </button>

        <nav
          className="flex items-center gap-4 sm:gap-7 text-[11px] sm:text-xs font-semibold uppercase tracking-[0.08em] overflow-x-auto no-scrollbar"
          aria-label="Menu utama"
        >
          {MENU.map((item) => {
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={handlers[item.action]}
                aria-current={isActive ? "page" : undefined}
                className={`whitespace-nowrap py-1 border-b-2 transition-colors ${
                  isActive
                    ? "text-[#4688F1] border-[#4688F1]"
                    : "text-[#5F6672] border-transparent hover:text-[#22252A]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="w-0 sm:w-20 shrink-0" aria-hidden="true" />
      </div>
    </header>
  );
}
