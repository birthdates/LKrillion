"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import KrillionGame from "@/components/KrillionGame";
import PixelGoogleIcon from "@/components/PixelGoogleIcon";
import { useI18n } from "@/lib/i18n/I18nProvider";

interface ArchiveDiveItem {
  date: string;
  dayNumber: number;
  status: "unplayed" | "active" | "completed";
  score: number;
  depth: number;
}

function ArchiveContent() {
  const { t, formatter } = useI18n();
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
          {t("archive.backArchive")}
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
            {t("archive.backDaily")}
          </Link>
          <h1
            className="text-3xl tracking-[0.22em] text-foam"
            style={{ textShadow: "-2px 2px 0 #ff4d7d, 2px -2px 0 #4de3ff" }}
          >
            {t("archive.title")}
          </h1>
          <Link
            href="/unlimited"
            className="px-3 py-1.5 bg-shallow border border-line hover:border-lumen-cyan text-sm tracking-[0.2em] text-drift hover:text-foam"
          >
            {t("nav.unlimited")}
          </Link>
        </header>

        {loading ? (
          <div className="py-20 text-center text-2xl text-drift">
            {t("archive.loading")}
          </div>
        ) : needsAuth ? (
          <div className="bg-surface border border-lumen-pink p-8 text-center flex flex-col items-center gap-4">
            <div className="text-xl tracking-[0.18em] text-lumen-pink">
              {t("archive.accountRequired")}
            </div>
            <p className="text-sm text-drift max-w-md">
              {t("archive.accountRequiredDesc")}
            </p>
            <a
              href="/api/auth/google?returnTo=/archive"
              className="mt-2 px-6 py-3 bg-shallow border-2 border-lumen-pink text-foam font-bold text-base tracking-[0.2em] hover:bg-line inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} />
              <span>{t("archive.loginGoogle")}</span>
            </a>
          </div>
        ) : dives.length === 0 ? (
          <div className="bg-surface border border-line-muted p-8 text-center text-lg text-drift">
            {t("archive.empty")}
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
                    {t("archive.diveNumber", { day: d.dayNumber })}
                  </div>
                  <div className="text-sm text-drift tracking-widest">
                    {d.date}
                  </div>
                </div>

                {d.status === "completed" ? (
                  <div className="text-right">
                    <div className="text-lg text-lumen-cyan">
                      {formatter.number(d.score)} {t("game.pointsSuffix")} ·{" "}
                      {formatter.depth(d.depth, d.depth > 0)}
                    </div>
                    <div className="text-xs tracking-[0.2em] text-drift">
                      {t("archive.viewResults")}
                    </div>
                  </div>
                ) : d.status === "active" ? (
                  <div className="px-3.5 py-1.5 bg-shallow border border-lumen-pink text-sm tracking-[0.18em] text-lumen-pink">
                    {t("archive.resumeDive")}
                  </div>
                ) : (
                  <div className="px-3.5 py-1.5 bg-shallow border border-lumen-cyan text-sm tracking-[0.18em] text-lumen-cyan">
                    {t("archive.playDive")}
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

function ArchiveFallback() {
  const { t } = useI18n();
  return (
    <main className="flex-1 flex items-center justify-center min-h-screen bg-abyss text-2xl text-drift">
      {t("archive.loading")}
    </main>
  );
}

export default function ArchivePage() {
  return (
    <Suspense fallback={<ArchiveFallback />}>
      <ArchiveContent />
    </Suspense>
  );
}
