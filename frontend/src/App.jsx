import { useCallback, useState } from "react";
import Navbar from "./components/Navbar";
import HomeView from "./components/HomeView";
import UploadDropzone from "./components/UploadDropzone";
import FaceBlurEditor from "./components/FaceBlurEditor";
import { cleanupLocalAnalysis } from "./lib/blurEngine";

export default function App() {
  const [view, setView] = useState("home"); // home | upload | editor
  const [mode, setMode] = useState("image"); // image | video
  const [linkOpen, setLinkOpen] = useState(false);
  const [presetStyle, setPresetStyle] = useState("gaussian");
  const [analysis, setAnalysis] = useState(null);

  const clearAnalysis = useCallback(() => {
    setAnalysis((prev) => {
      if (prev) cleanupLocalAnalysis(prev);
      return null;
    });
  }, []);

  const handleAnalyzed = useCallback((result) => {
    setAnalysis((prev) => {
      if (prev) cleanupLocalAnalysis(prev);
      return result;
    });
    setView("editor");
  }, []);

  const goHome = useCallback(() => {
    clearAnalysis();
    setLinkOpen(false);
    setView("home");
  }, [clearAnalysis]);

  const openUpload = useCallback(
    (nextMode, options = {}) => {
      clearAnalysis();
      setMode(nextMode);
      setLinkOpen(Boolean(options.linkOpen));
      if (options.style) setPresetStyle(options.style);
      setView("upload");
    },
    [clearAnalysis]
  );

  const handleBackToUpload = useCallback(() => {
    clearAnalysis();
    setView("upload");
  }, [clearAnalysis]);

  const navActive = view === "home" ? "" : mode === "image" ? "foto" : linkOpen ? "link" : "video";

  return (
    <div className="min-h-screen bg-white text-[#22252A]">
      <Navbar
        active={view === "home" ? "home" : navActive}
        onHome={goHome}
        onBlurPhoto={() => openUpload("image")}
        onBlurVideo={() => openUpload("video")}
        onFromLink={() => openUpload("video", { linkOpen: true })}
      />

      {view === "home" && (
        <HomeView
          onPhoto={() => openUpload("image")}
          onVideo={() => openUpload("video")}
          onStyle={(style) => openUpload("image", { style })}
          onLink={() => openUpload("video", { linkOpen: true })}
        />
      )}

      {view === "upload" && (
        <UploadDropzone
          mode={mode}
          linkOpen={linkOpen}
          onLinkOpenChange={setLinkOpen}
          presetStyle={presetStyle}
          onAnalyzed={handleAnalyzed}
          onBackHome={goHome}
        />
      )}

      {view === "editor" && analysis && (
        <FaceBlurEditor
          analysis={analysis}
          initialStyle={presetStyle}
          onReset={handleBackToUpload}
          onHome={goHome}
        />
      )}
    </div>
  );
}
