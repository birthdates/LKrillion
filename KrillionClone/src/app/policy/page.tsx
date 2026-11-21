import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy · LKrillion",
  description: "Privacy policy and data practices for LKrillion.",
};

export default function PolicyPage() {
  return (
    <main className="flex-1 flex flex-col items-center min-h-screen bg-[#050a14] px-4 py-8 sm:py-12 relative select-none">
      <div className="crt-scanlines fixed inset-0 z-40 pointer-events-none" />

      <div className="w-full max-w-2xl flex flex-col gap-6 z-10 mx-auto">
        {/* Navigation Header */}
        <header className="flex items-center justify-between border-b border-[#1b2c47] pb-4">
          <Link
            href="/"
            className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff] transition-colors"
          >
            ← DAILY DIVE
          </Link>
          <h1
            className="text-2xl sm:text-3xl tracking-[0.22em] text-[#e8f1ff]"
            style={{ textShadow: "-2px 0 0 #4de3ff, 2px 0 0 #ff5d8f" }}
          >
            PRIVACY POLICY
          </h1>
          <Link
            href="/unlimited"
            className="px-3 py-1.5 bg-[#101d33] border border-[#1b2c47] hover:border-[#4de3ff] text-sm tracking-[0.2em] text-[#7d93b8] hover:text-[#e8f1ff] transition-colors"
          >
            UNLIMITED ∞
          </Link>
        </header>

        {/* Content Container */}
        <article className="bg-[#091222]/80 border border-[#2a3c5a] p-6 sm:p-8 shadow-[0_0_30px_rgba(0,0,0,0.5)] backdrop-blur-sm flex flex-col gap-6 text-[#c5d5ec] text-base leading-relaxed">
          <div>
            <p className="text-xs tracking-[0.2em] text-[#4de3ff] uppercase mb-1">
              Data &amp; Privacy Practices
            </p>
            <p className="text-sm text-[#7d93b8] tracking-wider">
              Last updated: November 2026
            </p>
          </div>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              1. NO ACCOUNT REQUIRED TO PLAY
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              You can dive into LKrillion completely anonymously. You do not need to
              create an account, provide an email address, or enter a real name to
              play the Daily Dive or explore Unlimited Mode.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              2. ANONYMOUS PLAYER IDENTIFICATION
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              The game distinguishes players using a random identifier generated for
              your browser session (<code className="text-[#4de3ff]">lkrillion_player_id</code>).
              This random ID contains no personal identifying information and cannot be
              used to identify who you are in real life. It simply enables the server to
              track your active round and daily streak without requiring an account.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              3. DATA STORED ON YOUR DEVICE
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              To make LKrillion fast and preserve your preferences across visits,
              the following data is stored locally in your browser&apos;s localStorage
              and cookies:
            </p>
            <ul className="list-disc list-inside text-sm text-[#9eb4d4] flex flex-col gap-1 pl-1">
              <li>
                <span className="text-[#e8f1ff]">Device &amp; Game Preferences:</span>{" "}
                Low-Power Mode, Colorblind Mode, Answer Corrections preview, Weather
                Sounds, Ambient Hydrophone audio, and Share Link settings.
              </li>
              <li>
                <span className="text-[#e8f1ff]">Active Game State:</span> Your current
                round progress and daily dive status.
              </li>
              <li>
                <span className="text-[#e8f1ff]">Player ID:</span> Your anonymous
                player cookie.
              </li>
            </ul>
            <p className="text-xs text-[#7d93b8] italic">
              Clearing your browser cookies or site data resets these local copies.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              4. DATA SENT TO OUR SERVERS &amp; HOW IT IS USED
            </h2>
            <div className="flex flex-col gap-2.5 text-sm text-[#9eb4d4]">
              <p>
                <span className="text-[#e8f1ff] font-semibold">Answer Scoring:</span>{" "}
                Every typed answer is sent to our server to be checked, normalized,
                and evaluated against our dictionary to determine its rarity tier
                (Plankton, Schooler, Rare, Deep Cut, Krillion). Routine guest answers
                are checked for scoring in real time.
              </p>
              <p>
                <span className="text-[#e8f1ff] font-semibold">Real Player Statistics:</span>{" "}
                Completed dive scores are recorded anonymously in our database to
                compute the live bell curve and empirical percentile comparisons
                (&ldquo;Better than X% of today&apos;s players&rdquo;).
              </p>
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              5. OPTIONAL GOOGLE ACCOUNT &amp; SYNC
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              If you choose to log in with a Google account, we store your Google User
              ID, email address, display name, and avatar URL solely to:
            </p>
            <ul className="list-disc list-inside text-sm text-[#9eb4d4] flex flex-col gap-1 pl-1">
              <li>Authenticate your account and sync your dive history across devices.</li>
              <li>Display your chosen player name on community leaderboards.</li>
              <li>Save up to 100 archived games to your private account history.</li>
            </ul>
            <p className="text-sm text-[#9eb4d4]">
              You can change your public display name at any time from your Account
              page, or permanently delete your account and all associated dive history.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              6. DATA SHARING &amp; ADVERTISING
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              We do not sell, rent, monetize, or trade any player data, scores, or
              account information to third parties. We do not run third-party
              behavioral advertising networks or cross-site tracking cookies.
            </p>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="text-lg tracking-[0.18em] text-[#4de3ff] border-b border-[#1b2c47] pb-1">
              7. YOUR DATA RIGHTS &amp; DELETION
            </h2>
            <p className="text-sm text-[#9eb4d4]">
              You maintain complete control over your data:
            </p>
            <ul className="list-disc list-inside text-sm text-[#9eb4d4] flex flex-col gap-1 pl-1">
              <li>
                <span className="text-[#e8f1ff]">Guest Players:</span> Clear your browser
                cookies/storage at any time to remove your anonymous player identifier.
              </li>
              <li>
                <span className="text-[#e8f1ff]">Logged-in Players:</span> Use the{" "}
                <span className="text-[#ff5d8f]">DELETE ACCOUNT &amp; DATA</span> button in
                Settings or Account to permanently purge your profile, saved games, and
                scores from our database.
              </li>
            </ul>
          </section>
        </article>

        {/* Footer */}
        <footer className="text-center text-sm text-[#7d93b8]/70 tracking-widest pb-6">
          <Link href="/" className="hover:text-[#4de3ff] transition-colors">
            ← BACK TO TODAY&apos;S DIVE
          </Link>
        </footer>
      </div>
    </main>
  );
}
