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
          className="fixed top-4 left-16 z-50 px-3 py-1.5 bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] text-xs tracking-[0.2em] text-[#9eb4d4] hover:text-[#e8f1ff]"
        >
          ← ARCHIVE
        </Link>
        <KrillionGame initialDate={selectedDate} />
      </div>
    );
  }

  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-[#050a14] px-4 py-8 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-2xl flex flex-col gap-6 z-10">
        <header className="flex items-center justify-between border-b border-[#1b2c47] pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            ARCHIVE ⟲
          </h1>
          <Link
            href="/unlimited"
            className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            UNLIMITED ∞
          </Link>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-[#7d93b8]">
            loading archive...
          </div>
        ) : needsAuth ? (
          <div className="bg-[#081120] border border-[#ff5d8f] p-8 text-center flex flex-col items-center gap-4">
            <div className="text-xl tracking-[0.18em] text-[#ff5d8f]">
              ACCOUNT REQUIRED
            </div>
            <p className="text-sm text-[#7d93b8] max-w-md">
              Past daily dives are stored in the historical deep-sea archive vault.
              Sign in with your Google account to access, play, and resume archived dives.
            </p>
            <a
              href="/api/auth/google?returnTo=/archive"
              className="mt-2 px-6 py-3 bg-[#101d33] border-2 border-[#ff5d8f] text-[#e8f1ff] font-bold text-base tracking-[0.2em] hover:bg-[#1b2c47] inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} />
              <span>LOGIN WITH GOOGLE TO PLAY ARCHIVE ⟲</span>
            </a>
          </div>
        ) : dives.length === 0 ? (
          <div className="bg-[#081120] border border-[#2a3b59] p-8 text-center text-lg text-[#7d93b8]">
            No dives in the archive yet.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {dives.map((d) => (
              <Link
                key={d.date}
                href={`/archive?date=${encodeURIComponent(d.date)}`}
                className="bg-[#081120] border border-[#2a3b59] hover:border-[#4de3ff] p-4 flex items-center justify-between gap-4 transition-colors"
              >
                <div>
                  <div className="text-xl tracking-[0.18em] text-[#e8f1ff]">
                    DIVE #{d.dayNumber}
                  </div>
                  <div className="text-sm text-[#7d93b8] tracking-widest">
                    {d.date}
                  </div>
                </div>

                {d.status === "completed" ? (
                  <div className="text-right">
                    <div className="text-lg text-[#4de3ff]">
                      {d.score} PTS ·{" "}
                      {d.depth > 0 ? `-${d.depth.toLocaleString()}m` : "0m"}
                    </div>
                    <div className="text-xs tracking-[0.2em] text-[#7d93b8]">
                      VIEW RESULTS →
                    </div>
                  </div>
                ) : d.status === "active" ? (
                  <div className="px-3.5 py-1.5 bg-[#101d33] border border-[#ff5d8f] text-sm tracking-[0.18em] text-[#ff5d8f]">
                    RESUME DIVE →
                  </div>
                ) : (
                  <div className="px-3.5 py-1.5 bg-[#101d33] border border-[#4de3ff] text-sm tracking-[0.18em] text-[#4de3ff]">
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
        <main className="flex-1 flex items-center justify-center min-h-screen bg-[#050a14] text-2xl text-[#7d93b8]">
          loading archive...
        </main>
      }
    >
      <ArchiveContent />
    </Suspense>
  );
}
