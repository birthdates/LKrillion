"use client";

import Link from "next/link";
import CrewTab from "@/components/CrewTab";

export default function CrewPage() {
  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-[#050a14] px-4 py-8 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40" />

      <div className="w-full max-w-3xl flex flex-col gap-5 z-10">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-[#1b2c47] pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-[#081120] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-3xl sm:text-4xl tracking-[0.22em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            MY FLOTILLA
          </h1>
          <Link
            href="/leaderboards"
            className="px-3 py-1.5 bg-[#081120] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff]"
          >
            LEADERBOARDS
          </Link>
        </header>

        <CrewTab />
      </div>
    </main>
  );
}
