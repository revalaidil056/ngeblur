import BrandLogo from "./BrandLogo";

export default function Navbar({ onHome, context = null }) {
  return (
    <header className="sticky top-0 z-40 h-14 border-b border-[#CFD5DD] bg-[#ECEEF1]/95 backdrop-blur">
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
        <button
          type="button"
          onClick={onHome}
          className="inline-flex h-11 shrink-0 items-center rounded-lg text-[#14161A] cursor-pointer"
          aria-label="Kembali ke Beranda"
          title="Kembali ke Beranda"
        >
          <BrandLogo />
        </button>

        {context && (
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#4B525D]">
            {context}
          </span>
        )}
      </div>
    </header>
  );
}
