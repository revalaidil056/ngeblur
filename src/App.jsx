import { useCallback, useState } from "react";
import Navbar from "./components/Navbar";
import HomeView from "./components/HomeView";
import FaceBlurEditor from "./components/FaceBlurEditor";
import { cleanupLocalAnalysis } from "./lib/blurEngine";

export default function App() {
  const [view, setView] = useState("home"); // home | editor
  const [analysis, setAnalysis] = useState(null);

  const handleAnalyzed = useCallback((result) => {
    setAnalysis((prev) => {
      if (prev) cleanupLocalAnalysis(prev);
      return result;
    });
    setView("editor");
  }, []);

  const goHome = useCallback(() => {
    setAnalysis((prev) => {
      if (prev) cleanupLocalAnalysis(prev);
      return null;
    });
    setView("home");
  }, []);

  // Logo selalu kembali ke home. Di editor, minta konfirmasi karena hasil edit
  // yang belum diunduh akan hilang saat media dibersihkan.
  const handleHomeNav = useCallback(() => {
    if (view === "editor" && analysis) {
      const ok = window.confirm(
        "Kembali ke Beranda? Hasil edit yang belum diunduh akan hilang."
      );
      if (!ok) return;
    }
    goHome();
  }, [view, analysis, goHome]);

  const editorContext =
    view === "editor" && analysis
      ? analysis.media_type === "video"
        ? "VIDEO"
        : "FOTO"
      : null;

  return (
    <div className="min-h-screen bg-[#ECEEF1] text-[#14161A]">
      <Navbar onHome={handleHomeNav} context={editorContext} />

      {view === "home" && <HomeView onAnalyzed={handleAnalyzed} />}

      {view === "editor" && analysis && (
        <FaceBlurEditor analysis={analysis} onReset={goHome} />
      )}
    </div>
  );
}
