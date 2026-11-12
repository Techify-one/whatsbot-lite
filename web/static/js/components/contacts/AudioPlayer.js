import { h } from 'preact';
import { useState, useEffect, useRef } from 'preact/hooks';
import htm from 'htm';

const html = htm.bind(h);

const SPEEDS = [1, 1.5, 2];

// `trailing` is the message time (+ status ticks) of the bubble. It sits on the same
// row as the duration, bottom-right, so the bubble has no empty line below the player.
export function AudioPlayer({ src, isLocalBlob, trailing = null }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);

  const audioSrc = isLocalBlob ? src : '/' + src;

  // A long conversation holds hundreds of players and each one used to request
  // its file at once just to learn the duration. The sources are only attached
  // once the player is near the viewport, so the request happens on demand.
  // Adding a <source> to an idle <audio> starts loading it, and it stays
  // attached afterwards. Browsers without IntersectionObserver load right away.
  const wrapRef = useRef(null);
  const [near, setNear] = useState(isLocalBlob || typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (near) return;
    const el = wrapRef.current;
    if (!el) { setNear(true); return; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    const onMeta = () => setDuration(a.duration || 0);
    const onTime = () => setCurrentTime(a.currentTime || 0);
    const onEnd = () => { setPlaying(false); setCurrentTime(0); };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('ended', onEnd);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    // If metadata already loaded
    if (a.readyState >= 1) onMeta();
    return () => {
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('ended', onEnd);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
    };
  }, []);

  function togglePlay() {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); } else { a.play(); }
  }

  function cycleSpeed() {
    const next = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(next);
    if (audioRef.current) audioRef.current.playbackRate = SPEEDS[next];
  }

  function seek(e) {
    const a = audioRef.current;
    if (!a || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    a.currentTime = (x / rect.width) * duration;
  }

  function fmt(s) {
    if (!s || !isFinite(s)) return '0:00';
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const speed = SPEEDS[speedIdx];

  return html`
    <div ref=${wrapRef} class="flex items-center gap-[8px] ${trailing ? '' : 'mb-1'}" style="min-width:240px">
      <audio ref=${audioRef} preload="metadata">
        ${near ? html`
          <source src="${audioSrc}" type="audio/wav" />
          <source src="${audioSrc}" type="audio/ogg" />
          <source src="${audioSrc}" type="audio/mpeg" />
        ` : null}
      </audio>

      <!-- Play/Pause -->
      <button type="button" onClick=${togglePlay}
        class="w-[32px] h-[32px] flex items-center justify-center rounded-full shrink-0 text-wa-teal hover:text-[#06a884] transition-colors">
        ${playing ? html`
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <rect x="3" y="2" width="4" height="12" rx="1" />
            <rect x="9" y="2" width="4" height="12" rx="1" />
          </svg>
        ` : html`
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2.5v11l9-5.5-9-5.5z" />
          </svg>
        `}
      </button>

      <!-- Progress bar -->
      <div class="flex-1 flex flex-col gap-[2px] min-w-0">
        <div class="relative h-[4px] bg-[#d9d9d9] rounded-full cursor-pointer group" onClick=${seek}>
          <div class="absolute left-0 top-0 h-full bg-wa-teal rounded-full transition-[width] duration-100"
            style="width: ${progress}%"></div>
          <div class="absolute top-1/2 -translate-y-1/2 w-[12px] h-[12px] bg-wa-teal rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
            style="left: calc(${progress}% - 6px)"></div>
        </div>
        <div class="flex justify-between items-end">
          <span class="text-[11px] text-wa-secondary">${fmt(playing ? currentTime : duration)}</span>
          ${trailing ? html`<span class="text-[11px] leading-[15px] whitespace-nowrap text-wa-secondary flex items-center gap-[3px]">${trailing}</span>` : null}
        </div>
      </div>

      <!-- Speed button -->
      <button type="button" onClick=${cycleSpeed}
        class="text-[11px] font-medium px-[6px] py-[2px] rounded-full shrink-0 transition-colors
          ${speed === 1 ? 'text-wa-secondary bg-[#e9edef]' : 'text-white bg-wa-teal'}">
        ${speed}x
      </button>
    </div>
  `;
}
