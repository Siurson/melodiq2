import { useState, useRef, useEffect, useCallback } from "react";

const API = import.meta.env.VITE_API_URL || "http://localhost:8001";

// ─── Helpers ─────────────────────────────────────────────────────────────────
function fmtTime(s) {
  if (!s || isNaN(s)) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

// ─── Icons ────────────────────────────────────────────────────────────────────
const Icon = ({ d, size = 20, fill = "currentColor", stroke = "none", strokeWidth = 0 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth={strokeWidth}>
    <path d={d} />
  </svg>
);

const PlayIcon = ({ size }) => <Icon size={size} d="M8 5v14l11-7z" />;
const PauseIcon = ({ size }) => <Icon size={size} d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />;
const SearchIcon = ({ size }) => (
  <svg width={size || 20} height={size || 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
  </svg>
);
const DownloadIcon = ({ size }) => <Icon size={size} d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />;
const CheckIcon = ({ size }) => <Icon size={size} d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />;
const SkipFwdIcon = ({ size }) => <Icon size={size} d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z" />;
const SkipBckIcon = ({ size }) => <Icon size={size} d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />;
const VolumeIcon = ({ size }) => <Icon size={size} d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" />;
const MusicIcon = ({ size }) => <Icon size={size} d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z" />;
const LoaderIcon = ({ size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="spin">
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
  </svg>
);

// ─── App ─────────────────────────────────────────────────────────────────────
export default function App() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState("");

  const [currentTrack, setCurrentTrack] = useState(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [loading, setLoading] = useState(false);

  const [downloads, setDownloads] = useState({}); // videoId -> status
  const [queue, setQueue] = useState([]);
  const [queueIndex, setQueueIndex] = useState(0);

  const audioRef = useRef(null);
  const searchTimeout = useRef(null);

  // ── Audio setup ──────────────────────────────────────────────────────────
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setProgress(audio.currentTime);
    const onDur = () => setDuration(audio.duration);
    const onEnd = () => handleNext();
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onWait = () => setLoading(true);
    const onCanPlay = () => setLoading(false);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("durationchange", onDur);
    audio.addEventListener("ended", onEnd);
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("waiting", onWait);
    audio.addEventListener("canplay", onCanPlay);
    return () => {
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("durationchange", onDur);
      audio.removeEventListener("ended", onEnd);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("waiting", onWait);
      audio.removeEventListener("canplay", onCanPlay);
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  // ── Play track ───────────────────────────────────────────────────────────
  const playTrack = useCallback((track, trackQueue = null, idx = 0) => {
    if (trackQueue) { setQueue(trackQueue); setQueueIndex(idx); }
    setCurrentTrack(track);
    setLoading(true);
    setProgress(0);
    setDuration(0);
    const audio = audioRef.current;
    audio.src = `${API}/api/stream/${track.id}`;
    audio.load();
    audio.play().catch(console.error);
  }, []);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    playing ? audio.pause() : audio.play();
  };

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    const next = (queueIndex + 1) % queue.length;
    setQueueIndex(next);
    playTrack(queue[next]);
  }, [queue, queueIndex, playTrack]);

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;
    const prev = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(prev);
    playTrack(queue[prev]);
  }, [queue, queueIndex, playTrack]);

  const seek = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = (e.clientX - rect.left) / rect.width;
    const time = pct * duration;
    audioRef.current.currentTime = time;
    setProgress(time);
  };

  // ── Search ───────────────────────────────────────────────────────────────
  const doSearch = useCallback(async (q) => {
    if (!q.trim()) { setResults([]); return; }
    setSearching(true);
    setSearchErr("");
    try {
      const res = await fetch(`${API}/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Search failed");
      setResults(data.results || []);
    } catch (e) {
      setSearchErr(e.message);
    } finally {
      setSearching(false);
    }
  }, []);

  const handleQueryChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => doSearch(val), 500);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    clearTimeout(searchTimeout.current);
    doSearch(query);
  };

  // ── Download ─────────────────────────────────────────────────────────────
  const download = async (track) => {
    setDownloads(d => ({ ...d, [track.id]: "pending" }));
    try {
      const res = await fetch(`${API}/api/download/${track.id}`, { method: "POST" });
      const { job_id } = await res.json();
      // Poll status
      const poll = setInterval(async () => {
        const sr = await fetch(`${API}/api/download/status/${job_id}`);
        const st = await sr.json();
        setDownloads(d => ({ ...d, [track.id]: st.status }));
        if (st.status === "done" || st.status === "error") clearInterval(poll);
      }, 1500);
    } catch {
      setDownloads(d => ({ ...d, [track.id]: "error" }));
    }
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  const progPct = duration ? (progress / duration) * 100 : 0;
  const hasResults = results.length > 0;

  return (
    <div className="app">
      <audio ref={audioRef} preload="auto" />

      {/* ── Sidebar ── */}
      <aside className="sidebar">
        <div className="logo">
          <MusicIcon size={28} />
          <span>melodiq</span>
        </div>
        <nav className="nav">
          <button className="nav-item active">Odkryj</button>
          <button className="nav-item" onClick={() => { setResults([]); setQuery(""); }}>Biblioteka</button>
        </nav>
        <div className="sidebar-footer">
          <span>Podłączono z Navidrome</span>
          <span className="dot green" />
        </div>
      </aside>

      {/* ── Main ── */}
      <main className="main">
        {/* Search bar */}
        <form className="search-form" onSubmit={handleSearchSubmit}>
          <div className="search-wrap">
            <SearchIcon size={18} />
            <input
              className="search-input"
              type="text"
              placeholder="Szukaj artysty, tytułu, albumu…"
              value={query}
              onChange={handleQueryChange}
              autoFocus
            />
            {searching && <LoaderIcon size={18} />}
          </div>
        </form>

        {/* Error */}
        {searchErr && <div className="error-msg">⚠ {searchErr}</div>}

        {/* Empty state */}
        {!hasResults && !searching && !query && (
          <div className="empty-state">
            <div className="empty-icon"><MusicIcon size={64} /></div>
            <h2>Zacznij od wyszukania</h2>
            <p>Wpisz tytuł, artystę lub cokolwiek innego.<br />Muzyka zostanie pobrana i zagrana od razu.</p>
          </div>
        )}

        {/* Results grid */}
        {hasResults && (
          <section className="results">
            <h2 className="section-title">Wyniki dla „{query}"</h2>
            <div className="track-list">
              {results.map((track, i) => {
                const isActive = currentTrack?.id === track.id;
                const dlStatus = downloads[track.id];
                return (
                  <div
                    key={track.id}
                    className={`track-row${isActive ? " active" : ""}`}
                    onClick={() => playTrack(track, results, i)}
                  >
                    <div className="track-num">
                      {isActive && playing
                        ? <span className="bars"><span /><span /><span /></span>
                        : <span className="num-text">{i + 1}</span>
                      }
                    </div>
                    <div className="track-thumb">
                      <img src={track.thumbnail} alt="" loading="lazy" />
                      <div className="thumb-play">{isActive && playing ? <PauseIcon size={16} /> : <PlayIcon size={16} />}</div>
                    </div>
                    <div className="track-info">
                      <span className="track-title">{track.title}</span>
                      <span className="track-artist">{track.uploader}</span>
                    </div>
                    <span className="track-dur">{track.duration}</span>
                    <button
                      className={`dl-btn${dlStatus === "done" ? " done" : dlStatus === "downloading" || dlStatus === "pending" ? " busy" : ""}`}
                      onClick={e => { e.stopPropagation(); if (!dlStatus || dlStatus === "error") download(track); }}
                      title="Pobierz do Navidrome"
                    >
                      {dlStatus === "done"
                        ? <CheckIcon size={16} />
                        : dlStatus === "downloading" || dlStatus === "pending"
                        ? <LoaderIcon size={16} />
                        : <DownloadIcon size={16} />
                      }
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* ── Player bar ── */}
      {currentTrack && (
        <div className="player">
          <div className="player-track">
            <img className="player-thumb" src={currentTrack.thumbnail} alt="" />
            <div className="player-meta">
              <span className="player-title">{currentTrack.title}</span>
              <span className="player-artist">{currentTrack.uploader}</span>
            </div>
            <button
              className={`dl-btn-player${downloads[currentTrack.id] === "done" ? " done" : ""}`}
              onClick={() => { if (!downloads[currentTrack.id] || downloads[currentTrack.id] === "error") download(currentTrack); }}
            >
              {downloads[currentTrack.id] === "done"
                ? <CheckIcon size={16} />
                : downloads[currentTrack.id] === "downloading" || downloads[currentTrack.id] === "pending"
                ? <LoaderIcon size={16} />
                : <DownloadIcon size={16} />
              }
            </button>
          </div>

          <div className="player-center">
            <div className="controls">
              <button className="ctrl-btn" onClick={handlePrev}><SkipBckIcon size={20} /></button>
              <button className="play-btn" onClick={togglePlay}>
                {loading ? <LoaderIcon size={22} /> : playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
              </button>
              <button className="ctrl-btn" onClick={handleNext}><SkipFwdIcon size={20} /></button>
            </div>
            <div className="progress-wrap">
              <span className="time">{fmtTime(progress)}</span>
              <div className="progress-bar" onClick={seek}>
                <div className="progress-fill" style={{ width: `${progPct}%` }} />
                <div className="progress-thumb" style={{ left: `${progPct}%` }} />
              </div>
              <span className="time">{fmtTime(duration)}</span>
            </div>
          </div>

          <div className="player-right">
            <VolumeIcon size={18} />
            <input
              className="volume-slider"
              type="range" min="0" max="1" step="0.01"
              value={volume}
              onChange={e => setVolume(+e.target.value)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
