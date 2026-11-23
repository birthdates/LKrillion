"use client";

import { useEffect, useRef, useState } from "react";
import { getDescentAudio } from "@/lib/media/sfx";

const LOW_VOLUME_THRESHOLD = 50;
const SLIDER_TICKS = [25, 50, 75] as const;

export function PixelSpeakerIcon({
  percent,
  className = "w-5 h-5",
}: {
  percent: number;
  className?: string;
}) {
  if (percent <= 0) {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="currentColor"
        shapeRendering="crispEdges"
        className={className}
      >
        <path d="M3 7h4l5-4v14l-5-4H3V7zm11 0h2v2h-2V7zm4 0h2v2h-2V7zm-2 2h2v2h-2V9zm-2 2h2v2h-2v-2zm4 0h2v2h-2v-2z" />
      </svg>
    );
  }

  if (percent <= LOW_VOLUME_THRESHOLD) {
    return (
      <svg
        viewBox="0 0 20 20"
        fill="currentColor"
        shapeRendering="crispEdges"
        className={className}
      >
        <path d="M3 7h4l5-4v14l-5-4H3V7zm11 2h2v2h-2V9z" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 20 20"
      fill="currentColor"
      shapeRendering="crispEdges"
      className={className}
    >
      <path d="M3 7h4l5-4v14l-5-4H3V7zm11 2h2v2h-2V9zm3-3h2v8h-2V6z" />
    </svg>
  );
}

interface PixelVolumeSliderProps {
  percent: number;
  onChange: (nextPercent: number) => void;
  onToggleMute: () => void;
  ariaLabel?: string;
  compact?: boolean;
}

export function PixelVolumeSlider({
  percent,
  onChange,
  onToggleMute,
  ariaLabel = "Master volume",
  compact = false,
}: PixelVolumeSliderProps) {
  const isMuted = percent <= 0;

  return (
    <div className="flex items-center gap-2.5 w-full select-none">
      <button
        type="button"
        onClick={onToggleMute}
        aria-label={isMuted ? "Unmute audio" : "Mute audio"}
        title={isMuted ? "Unmute" : "Mute"}
        className={`shrink-0 border flex items-center justify-center cursor-pointer transition-colors ${
          compact ? "w-7 h-7" : "w-8 h-8"
        } ${
          isMuted
            ? "bg-abyss border-line-light text-drift hover:border-lumen-cyan hover:text-foam"
            : "bg-[#081726] border-lumen-cyan/70 text-lumen-cyan hover:border-lumen-cyan"
        }`}
      >
        <PixelSpeakerIcon
          percent={percent}
          className={compact ? "w-4 h-4" : "w-4 h-4"}
        />
      </button>

      <div className="relative flex-1 h-7 flex items-center touch-none">
        {/* Track */}
        <div className="relative w-full h-3 bg-abyss border border-line-light overflow-hidden">
          {/* Active fill */}
          <div
            className="h-full bg-lumen-cyan transition-[width] duration-75 shadow-[0_0_8px_rgba(77,227,255,0.45)]"
            style={{ width: `${percent}%` }}
          />
          {/* Subtle pixel tick dividers */}
          {SLIDER_TICKS.map((tick) => (
            <span
              key={tick}
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-surface/60 pointer-events-none"
              style={{ left: `${tick}%` }}
            />
          ))}
        </div>

        {/* Crisp square pixel thumb */}
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-5 border transition-colors ${
            isMuted
              ? "bg-[#93a7c8] border-line-light"
              : "bg-foam border-lumen-cyan shadow-[0_0_8px_rgba(77,227,255,0.6)]"
          }`}
          style={{ left: `${percent}%` }}
        />

        {/* Accessible native range overlay for smooth desktop & mobile dragging */}
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={percent}
          aria-label={ariaLabel}
          aria-valuetext={isMuted ? "Muted" : `${percent}%`}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer m-0"
        />
      </div>

      <span
        className={`shrink-0 font-mono-ui text-right tracking-wider ${
          compact ? "w-10 text-xs" : "w-11 text-sm"
        } ${isMuted ? "text-drift" : "text-lumen-cyan"}`}
      >
        {isMuted ? "MUTE" : `${percent}%`}
      </span>
    </div>
  );
}

export function useAudioVolume(): {
  percent: number;
  setPercent: (nextPercent: number) => void;
  toggleMute: () => void;
} {
  const [percent, setPercentState] = useState<number>(100);

  useEffect(() => {
    const audio = getDescentAudio();
    const initial = audio.loadSavedVolume();
    setPercentState(Math.round(initial * 100));

    return audio.subscribeVolume((vol) => {
      setPercentState(Math.round(vol * 100));
    });
  }, []);

  const setPercent = (nextPercent: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(nextPercent)));
    const audio = getDescentAudio();
    void audio.unlock();
    audio.setVolume(clamped / 100);
  };

  const toggleMute = () => {
    const audio = getDescentAudio();
    void audio.unlock();
    audio.toggleMute();
  };

  return { percent, setPercent, toggleMute };
}

export default function VolumeControl({
  ariaLabel = "Audio volume",
}: {
  ariaLabel?: string;
}) {
  const { percent, setPercent, toggleMute } = useAudioVolume();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`w-9 h-9 bg-[#2c3b50]/90 border flex items-center justify-center cursor-pointer transition-colors ${
          open
            ? "border-lumen-cyan text-lumen-cyan"
            : "border-line hover:border-lumen-cyan text-drift-light"
        }`}
      >
        <PixelSpeakerIcon percent={percent} className="w-5 h-5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Volume control"
          className="absolute right-11 top-0 w-56 sm:w-64 bg-surface/95 backdrop-blur-md border border-line-light px-3 py-2.5 shadow-[0_8px_32px_rgba(0,0,0,0.85)] z-50"
        >
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-xs tracking-[0.2em] text-foam uppercase">
              VOLUME
            </span>
            <span className="text-[10px] tracking-[0.15em] text-drift uppercase">
              {percent === 0 ? "MUTED" : "MASTER"}
            </span>
          </div>
          <PixelVolumeSlider
            percent={percent}
            onChange={setPercent}
            onToggleMute={toggleMute}
            ariaLabel={ariaLabel}
            compact
          />
        </div>
      )}
    </div>
  );
}
