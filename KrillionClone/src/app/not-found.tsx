import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#050a14] flex flex-col items-center justify-center text-[#e8f1ff] p-4 text-center">
      <h2 className="text-4xl text-[#ff5d8f] mb-4">404 - LOST IN THE ABYSS</h2>
      <p className="text-lg text-[#7d93b8] mb-6">
        The coordinates you entered led to an empty trench.
      </p>
      <Link
        href="/"
        className="px-6 py-3 bg-[#081120] border-2 border-[#4de3ff] text-[#4de3ff] hover:bg-[#101d33] transition-colors"
      >
        RETURN TO SURFACE
      </Link>
    </div>
  );
}
