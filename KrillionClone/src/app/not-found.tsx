import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-abyss flex flex-col items-center justify-center text-foam p-4 text-center">
      <h2 className="text-4xl text-lumen-pink mb-4">404 - LOST IN THE ABYSS</h2>
      <p className="text-lg text-drift mb-6">
        The coordinates you entered led to an empty trench.
      </p>
      <Link
        href="/"
        className="px-6 py-3 bg-surface border-2 border-lumen-cyan text-lumen-cyan hover:bg-shallow transition-colors"
      >
        RETURN TO SURFACE
      </Link>
    </div>
  );
}
