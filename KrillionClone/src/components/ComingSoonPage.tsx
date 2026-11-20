import Link from "next/link";

export default function ComingSoonPage({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <main className="flex-1 flex flex-col items-center justify-center min-h-screen bg-[#050a14] px-4 text-center relative">
      <div className="crt-scanlines fixed inset-0 z-40" />
      <div className="bg-[#081120] border border-[#2a3b59] p-8 max-w-md w-full z-10">
        <p className="text-sm tracking-[0.25em] text-[#4de3ff] mb-2">
          LKRILLION
        </p>
        <h1 className="text-4xl text-[#e8f1ff] tracking-wider mb-3">{title}</h1>
        <p className="text-lg text-[#7d93b8] mb-6">{subtitle}</p>
        <Link
          href="/"
          className="inline-block px-6 py-2.5 bg-[#101d33] border border-[#4de3ff] text-lg tracking-[0.2em] text-[#e8f1ff] hover:bg-[#1b2c47]"
        >
          ← BACK TO DAILY DIVE
        </Link>
      </div>
    </main>
  );
}
