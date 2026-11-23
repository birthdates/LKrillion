"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import KrillionGame from "@/components/KrillionGame";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";

interface ArchiveDiveItem {
  date: string;
  dayNumber: number;
  status: "unplayed" | "active" | "completed";
  score: number;
  depth: number;
}

function ArchiveContent() {
  const searchParams = useSearchParams();
  const selectedDate = searchParams.get("date");

  const [dives, setDives] = useState<ArchiveDiveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(false);

  useEffect(() => {
    if (selectedDate) return;
    setLoading(true);
    fetch("/api/archive", { cache: "no-store" })
      .then((r) => {
        if (r.status === 401) {
          setNeedsAuth(true);
          return { dives: [] };
        }
        return r.ok ? r.json() : { dives: [] };
      })
      .then((d: { dives?: ArchiveDiveItem[]; requiresAuth?: boolean }) => {
        if (d.requiresAuth) {
          setNeedsAuth(true);
        } else {
          setDives(d.dives ?? []);
        }
      })
      .finally(() => setLoading(false));
  }, [selectedDate]);

  if (selectedDate) {
    return (
      <div className="relative flex-1 flex flex-col">
        <Link
          href="/archive"
          className="fixed top-4 left-16 z-50 px-3 py-1.5 bg-surface/90 border border-line hover:border-lumen-cyan text-xs tracking-[0.2em] text-drift-light hover:text-foam"
        >
          ← ARCHIVE
        </Link>
        <KrillionGame initialDate={selectedDate} />
      </div>
    );
  }

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-abyss px-4 py-8 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-2xl flex flex-col gap-6 z-10">
        <header className="flex items-center justify-between border-b border-line pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-foam"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            ARCHIVE ⟲
          </h1>
          <Link
            href="/unlimited"
            className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            UNLIMITED ∞
          </Link>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-drift">
            loading archive...
          </div>
        ) : needsAuth ? (
          <div className="bg-surface border border-lumen-pink p-8 text-center flex flex-col items-center gap-4">
            <div className="text-xl tracking-[0.18em] text-lumen-pink">
              ACCOUNT REQUIRED
            </div>
            <p className="text-sm text-drift max-w-md">
              Past daily dives are stored in the historical deep-sea archive vault.
              Sign in with your Google account to access, play, and resume archived dives.
            </p>
            <a
              href="/api/auth/google?returnTo=/archive"
              className="mt-2 px-6 py-3 bg-shallow border-2 border-lumen-pink text-foam font-bold text-base tracking-[0.2em] hover:bg-line inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} />
              <span>LOGIN WITH GOOGLE TO PLAY ARCHIVE ⟲</span>
            </a>
          </div>
        ) : dives.length === 0 ? (
          <div className="bg-surface border border-line-muted p-8 text-center text-lg text-drift">
            No dives in the archive yet.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {dives.map((d) => (
              <Link
                key={d.date}
                href={`/archive?date=${encodeURIComponent(d.date)}`}
                className="bg-surface border border-line-muted hover:border-lumen-cyan p-4 flex items-center justify-between gap-4 transition-colors"
              >
                <div>
                  <div className="text-xl tracking-[0.18em] text-foam">
                    DIVE #{d.dayNumber}
                  </div>
                  <div className="text-sm text-drift tracking-widest">
                    {d.date}
                  </div>
                </div>

                {d.status === "completed" ? (
                  <div className="text-right">
                    <div className="text-lg text-lumen-cyan">
                      {d.score} PTS ·{" "}
                      {d.depth > 0 ? `-${d.depth.toLocaleString()}m` : "0m"}
                    </div>
                    <div className="text-xs tracking-[0.2em] text-drift">
                      VIEW RESULTS →
                    </div>
                  </div>
                ) : d.status === "active" ? (
                  <div className="px-3.5 py-1.5 bg-shallow border border-lumen-pink text-sm tracking-[0.18em] text-lumen-pink">
                    RESUME DIVE →
                  </div>
                ) : (
                  <div className="px-3.5 py-1.5 bg-shallow border border-lumen-cyan text-sm tracking-[0.18em] text-lumen-cyan">
                    PLAY DIVE →
                  </div>
                )}
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

export default function ArchivePage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 flex items-center justify-center min-h-screen bg-abyss text-2xl text-drift">
          loading archive...
        </main>
      }
    >
      <ArchiveContent />
    </Suspense>
  );
}
