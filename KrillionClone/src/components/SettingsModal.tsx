"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  LOCALE_META,
  LocalePreference,
  SUPPORTED_LOCALES,
} from "@/lib/i18n/config";
import { useI18n } from "@/lib/i18n/I18nProvider";
import KrillionSelect from "./KrillionSelect";
import PixelGoogleIcon from "./PixelGoogleIcon";
import { PixelVolumeSlider, useAudioVolume } from "./VolumeControl";

export interface LKrillionSettings {
  lowPower: boolean;
  colorblind: boolean;
  answerCorrections: boolean;
  clearRejected: boolean;
  shareLink: boolean;
  weatherSounds: boolean;
  ambientSounds: boolean;
  keyboardSounds: boolean;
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
          ? "border-lumen-cyan bg-[#081726] justify-end shadow-[0_0_10px_rgba(77,227,255,0.28)]"
          : "border-line-light bg-abyss justify-start"
      }`}
    >
      <span
        className={`w-7 h-full flex items-center justify-center text-sm tracking-wider ${
          checked
            ? "bg-lumen-cyan text-abyss"
            : "bg-[#93a7c8] text-abyss"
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
  const { t, preference, browserLocale, setLocalePreference, isSwitching } =
    useI18n();
  const { percent: volumePercent, setPercent: setVolumePercent, toggleMute } =
    useAudioVolume();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const rows: {
    key: keyof LKrillionSettings;
    title: string;
    desc: string;
  }[] = [
    {
      key: "lowPower",
      title: t("settings.lowPowerTitle"),
      desc: t("settings.lowPowerDesc"),
    },
    {
      key: "colorblind",
      title: t("settings.colorblindTitle"),
      desc: t("settings.colorblindDesc"),
    },
    {
      key: "answerCorrections",
      title: t("settings.answerCorrectionsTitle"),
      desc: t("settings.answerCorrectionsDesc"),
    },
    {
      key: "clearRejected",
      title: t("settings.clearRejectedTitle"),
      desc: t("settings.clearRejectedDesc"),
    },
    {
      key: "shareLink",
      title: t("settings.shareLinkTitle"),
      desc: t("settings.shareLinkDesc"),
    },
    {
      key: "weatherSounds",
      title: t("settings.weatherSoundsTitle"),
      desc: t("settings.weatherSoundsDesc"),
    },
    {
      key: "ambientSounds",
      title: t("settings.ambientSoundsTitle"),
      desc: t("settings.ambientSoundsDesc"),
    },
    {
      key: "keyboardSounds",
      title: t("settings.keyboardSoundsTitle"),
      desc: t("settings.keyboardSoundsDesc"),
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
      className="fixed inset-0 z-50 flex flex-col items-center justify-start overflow-y-auto px-4 py-8 sm:py-12 bg-black/75 backdrop-blur-sm select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md my-auto bg-surface/95 border border-line-light p-6 relative shadow-[0_0_50px_rgba(0,0,0,0.9)] backdrop-blur-md"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5 border-b border-line-light/70 pb-3">
          <span className="text-xl tracking-[0.22em] text-foam">
            {t("settings.title")}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("settings.closeAria")}
            className="w-8 h-8 border border-line-light bg-[#0c182c] text-drift hover:text-foam hover:border-lumen-cyan text-lg flex items-center justify-center cursor-pointer transition-colors"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-5">
          {/* Language Selector */}
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-line-light/40">
            <div className="min-w-0">
              <div className="text-lg tracking-[0.15em] text-lumen-cyan">
                {t("settings.languageTitle")}
              </div>
              <p className="text-base text-drift leading-snug mt-0.5">
                {t("settings.languageDesc")}
              </p>
            </div>
            <KrillionSelect<LocalePreference>
              ariaLabel={t("settings.languageTitle")}
              value={preference}
              disabled={isSwitching}
              onChange={(val) => {
                void setLocalePreference(val);
              }}
              options={[
                {
                  value: "auto",
                  label: t("settings.languageAuto", {
                    lang: LOCALE_META[browserLocale].nativeName,
                  }),
                  badge: "AUTO",
                },
                ...SUPPORTED_LOCALES.map((code) => ({
                  value: code,
                  label: LOCALE_META[code].nativeName,
                  badge: code.toUpperCase(),
                })),
              ]}
            />
          </div>

          {/* Master Volume Slider */}
          <div className="flex flex-col gap-2.5 pb-4 border-b border-line-light/40">
            <div className="min-w-0">
              <div
                className={`text-lg tracking-[0.15em] ${
                  volumePercent > 0 ? "text-lumen-cyan" : "text-foam"
                }`}
              >
                VOLUME
              </div>
              <p className="text-base text-drift leading-snug mt-0.5">
                Master volume for sound effects and ambience. Set to 0 to mute.
              </p>
            </div>
            <PixelVolumeSlider
              percent={volumePercent}
              onChange={setVolumePercent}
              onToggleMute={toggleMute}
              ariaLabel="Master volume"
            />
          </div>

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
                      active ? "text-lumen-cyan" : "text-foam"
                    }`}
                  >
                    {row.title}
                  </div>
                  <p className="text-base text-drift leading-snug mt-0.5">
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

        <div className="mt-7 pt-4 border-t border-dashed border-line-light flex flex-col gap-3">
          {!isLoggedIn ? (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="w-full py-2.5 bg-[#060c16] border border-[#1b2537] text-center text-base tracking-[0.2em] text-[#4d5f7a] cursor-not-allowed select-none opacity-60"
              >
                {t("nav.leaderboards")} →
              </button>
              <p className="text-sm text-drift text-center tracking-wide">
                {t("settings.mustLoginLeaderboards")}
              </p>
            </div>
          ) : (
            <Link
              href="/leaderboards"
              onClick={onClose}
              className="block w-full py-2.5 bg-surface border border-line-light hover:border-lumen-cyan text-center text-base tracking-[0.2em] text-lumen-cyan transition-colors"
            >
              {t("nav.leaderboards")} →
            </Link>
          )}

          <p className="text-xs tracking-[0.2em] text-drift pt-1">
            {t("settings.accountAndPurchases")}
          </p>

          {!isLoggedIn ? (
            <a
              href="/api/auth/google"
              className="group w-full py-3 bg-shallow border-2 border-lumen-cyan hover:border-lumen-pink hover:bg-line text-center text-lg tracking-[0.2em] text-foam inline-flex items-center justify-center gap-2.5 transition-colors"
            >
              <PixelGoogleIcon size={18} color="currentColor" className="text-lumen-cyan group-hover:text-lumen-pink transition-colors" />
              <span>{t("settings.loginWithGoogle")}</span>
            </a>
          ) : (
            <>
              <Link
                href="/account"
                onClick={onClose}
                className="block w-full py-3 bg-shallow border border-line-light hover:border-lumen-cyan text-center text-lg tracking-[0.2em] text-foam"
              >
                {t("nav.myLkrillion")}
              </Link>

              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full py-2.5 bg-[#1a0b14] border border-lumen-pink/50 hover:border-lumen-pink text-sm tracking-[0.2em] text-lumen-pink cursor-pointer"
                >
                  {t("settings.deleteAccount")}
                </button>
              ) : (
                <div className="border border-lumen-pink bg-[#1a0b14] p-3 flex flex-col gap-2">
                  <p className="text-sm text-foam text-center">
                    {t("settings.confirmDeletePrompt")}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDeleteAccount}
                      className="flex-1 py-2 bg-lumen-pink text-abyss text-sm tracking-[0.18em] cursor-pointer disabled:opacity-50"
                    >
                      {deleting ? t("settings.deleting") : t("settings.confirmDelete")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="flex-1 py-2 bg-shallow border border-line-light text-drift text-sm tracking-[0.18em] cursor-pointer"
                    >
                      {t("common.cancel")}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <div className="pt-2 text-center border-t border-line/50 mt-1">
            <Link
              href="/policy"
              onClick={onClose}
              className="text-xs tracking-[0.2em] text-drift hover:text-lumen-cyan transition-colors"
            >
              {t("nav.privacyPolicy")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
