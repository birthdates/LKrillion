"use client";

import Link from "next/link";
import { useState } from "react";
import PixelGoogleIcon from "./PixelGoogleIcon";

export interface LKrillionSettings {
  lowPower: boolean;
  colorblind: boolean;
  answerCorrections: boolean;
  clearRejected: boolean;
  shareLink: boolean;
}

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: LKrillionSettings;
  onToggle: (key: keyof LKrillionSettings) => void;
  isLoggedIn: boolean;
}

function PixelToggle({
  checked,
  onClick,
  label,
}: {
  checked: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={`w-16 h-8 p-0.5 border flex items-center cursor-pointer transition-colors shrink-0 ${
        checked
          ? "border-[#4de3ff] bg-[#081726] justify-end shadow-[0_0_10px_rgba(77,227,255,0.28)]"
          : "border-[#2a3b59] bg-[#050a14] justify-start"
      }`}
    >
      <span
        className={`w-7 h-full flex items-center justify-center text-sm tracking-wider ${
          checked
            ? "bg-[#4de3ff] text-[#050a14]"
            : "bg-[#93a7c8] text-[#050a14]"
        }`}
      >
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}

export default function SettingsModal({
  open,
  onClose,
  settings,
  onToggle,
  isLoggedIn,
}: SettingsModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (!open) return null;

  const rows: {
    key: keyof LKrillionSettings;
    title: string;
    desc: string;
  }[] = [
    {
      key: "lowPower",
      title: "LOW-POWER MODE",
      desc: "Lighter graphics and fewer background animations.",
    },
    {
      key: "colorblind",
      title: "COLORBLIND MODE",
      desc: "Brighter text and more separated tier colors.",
    },
    {
      key: "answerCorrections",
      title: "ANSWER CORRECTIONS",
      desc: "Preview corrected answers before scoring. Off accepts them immediately.",
    },
    {
      key: "clearRejected",
      title: "CLEAR REJECTED ENTRIES",
      desc: "Empty the answer box after a failed attempt.",
    },
    {
      key: "shareLink",
      title: "SHARE LINK",
      desc: "Add an lkrillion.io link under shared results.",
    },
  ];

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await fetch("/api/account", { method: "DELETE" });
      window.location.href = "/";
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 overflow-y-auto py-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#081120] border border-[#2a3b59] p-6 relative shadow-[0_0_40px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-end mb-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 border border-[#2a3b59] bg-[#0c182c] text-[#7d93b8] hover:text-[#e8f1ff] hover:border-[#4de3ff] text-xl flex items-center justify-center cursor-pointer"
          >
            X
          </button>
        </div>

        <div className="flex flex-col gap-5">
          {rows.map((row) => {
            const active = settings[row.key];
            return (
              <div
                key={row.key}
                className="flex items-start justify-between gap-4"
              >
                <div className="min-w-0">
                  <div
                    className={`text-lg tracking-[0.15em] ${
                      active ? "text-[#4de3ff]" : "text-[#e8f1ff]"
                    }`}
                  >
                    {row.title}
                  </div>
                  <p className="text-base text-[#7d93b8] leading-snug mt-0.5">
                    {row.desc}
                  </p>
                </div>
                <PixelToggle
                  checked={active}
                  onClick={() => onToggle(row.key)}
                  label={row.title}
                />
              </div>
            );
          })}
        </div>

        <div className="mt-7 pt-4 border-t border-dashed border-[#2a3b59] flex flex-col gap-3">
          <Link
            href="/leaderboards"
            onClick={onClose}
            className="block w-full py-2.5 bg-[#081120] border border-[#2a3b59] hover:border-[#4de3ff] text-center text-base tracking-[0.2em] text-[#4de3ff]"
          >
            LEADERBOARDS →
          </Link>

          <p className="text-xs tracking-[0.2em] text-[#7d93b8] pt-1">
            ACCOUNT &amp; PURCHASES
          </p>

          {!isLoggedIn ? (
            <a
              href="/api/auth/google"
              className="group w-full py-3 bg-[#101d33] border-2 border-[#4de3ff] hover:border-[#ff5d8f] hover:bg-[#1b2c47] text-center text-lg tracking-[0.2em] text-[#e8f1ff] inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} color="currentColor" className="text-[#4de3ff] group-hover:text-[#ff5d8f] transition-colors" />
              <span>LOGIN WITH GOOGLE →</span>
            </a>
          ) : (
            <>
              <Link
                href="/account"
                onClick={onClose}
                className="block w-full py-3 bg-[#101d33] border border-[#2a3b59] hover:border-[#4de3ff] text-center text-lg tracking-[0.2em] text-[#e8f1ff]"
              >
                MY LKRILLION →
              </Link>

              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full py-2.5 bg-[#1a0b14] border border-[#ff5d8f]/50 hover:border-[#ff5d8f] text-sm tracking-[0.2em] text-[#ff5d8f] cursor-pointer"
                >
                  DELETE ACCOUNT &amp; DATA
                </button>
              ) : (
                <div className="border border-[#ff5d8f] bg-[#1a0b14] p-3 flex flex-col gap-2">
                  <p className="text-sm text-[#e8f1ff] text-center">
                    Permanently delete your profile, Daily &amp; Unlimited
                    history?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDeleteAccount}
                      className="flex-1 py-2 bg-[#ff5d8f] text-[#050a14] text-sm tracking-[0.18em] cursor-pointer disabled:opacity-50"
                    >
                      {deleting ? "DELETING..." : "CONFIRM DELETE"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="flex-1 py-2 bg-[#101d33] border border-[#2a3b59] text-[#7d93b8] text-sm tracking-[0.18em] cursor-pointer"
                    >
                      CANCEL
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
