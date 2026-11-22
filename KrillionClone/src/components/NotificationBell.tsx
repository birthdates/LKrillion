"use client";

import React, { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { playSfx } from "@/lib/media/sfx";

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkUrl: string | null;
  readAt: number | null;
  expiresAt: number;
  createdAt: number;
}

interface NotificationBellProps {
  isLoggedIn: boolean;
}

export function NotificationBell({ isLoggedIn }: NotificationBellProps) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastUnreadRef = useRef<number | null>(null);

  const fetchNotifications = async () => {
    if (!isLoggedIn) return;
    try {
      const res = await fetch("/api/notifications");
      if (res.ok) {
        const data = await res.json();
        const count = data.unreadCount || 0;
        if (lastUnreadRef.current !== null && count > lastUnreadRef.current) {
          playSfx("bell_ding");
        }
        lastUnreadRef.current = count;
        setNotifications(data.notifications || []);
        setUnreadCount(count);
      }
    } catch {
      // Non-critical background fetch failure
    }
  };

  useEffect(() => {
    if (!isLoggedIn) return;
    fetchNotifications();

    // Poll every 45s for live transmissions
    const timer = setInterval(fetchNotifications, 45000);
    return () => clearInterval(timer);
  }, [isLoggedIn]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const markAllRead = async () => {
    if (unreadCount === 0) return;
    setIsLoading(true);
    try {
      const res = await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => ({ ...n, readAt: n.readAt || Date.now() }))
        );
        setUnreadCount(0);
      }
    } catch {
      // Ignored
    } finally {
      setIsLoading(false);
    }
  };

  const markSingleRead = async (id: string) => {
    try {
      await fetch("/api/notifications/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId: id }),
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: Date.now() } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignored
    }
  };

  if (!isLoggedIn) return null;

  return (
    <div className="relative inline-block" ref={containerRef}>
      <button
        onClick={() => {
          playSfx("bell_ding");
          setIsOpen(!isOpen);
          if (!isOpen) fetchNotifications();
        }}
        title="Transmissions"
        aria-label="Transmissions & Notifications"
        className="w-9 h-9 rounded bg-[#081120]/90 border border-[#1b2c47] hover:border-[#4de3ff] flex items-center justify-center transition-colors relative group focus:outline-none focus:ring-1 focus:ring-[#4de3ff]"
      >
        {/* Pixel Bell SVG */}
        <svg
          className="w-4 h-4 text-[#7d93b8] group-hover:text-[#4de3ff] transition-colors"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M12 2a2 2 0 0 0-2 2c0 .34.07.67.2.96C6.54 6.08 4 9.75 4 14v4l-2 2v1h20v-1l-2-2v-4c0-4.25-2.54-7.92-6.2-9.04.13-.29.2-.62.2-.96a2 2 0 0 0-2-2zm-2 20a2 2 0 0 0 4 0h-4z" />
        </svg>

        {/* Unread badge count */}
        {unreadCount > 0 && (
          <span className="w-4 h-4 rounded-full bg-[#ff5d8f] text-[10px] text-black font-mono font-bold flex items-center justify-center absolute -top-1.5 -right-1.5 shadow-[0_0_8px_#ff5d8f] animate-pulse">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* Retro CRT Dropdown Menu */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 md:w-96 bg-[#081120]/95 backdrop-blur-md border border-[#1b2c47] rounded shadow-[0_8px_32px_rgba(0,0,0,0.85)] z-50 overflow-hidden text-left font-mono animate-in fade-in slide-in-from-top-2 duration-150">
          {/* Header */}
          <div className="px-3 py-2.5 bg-[#0a172a] border-b border-[#1b2c47] flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs text-[#4de3ff] tracking-widest font-semibold uppercase">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4de3ff] animate-ping" />
              Transmissions
            </div>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                disabled={isLoading}
                className="text-[10px] text-[#7d93b8] hover:text-[#4de3ff] underline uppercase tracking-wider transition-colors disabled:opacity-50"
              >
                Mark all read
              </button>
            )}
          </div>

          {/* Notifications List */}
          <div className="max-h-80 overflow-y-auto divide-y divide-[#1b2c47]/50 scrollbar-thin scrollbar-thumb-[#1b2c47]">
            {notifications.length === 0 ? (
              <div className="py-8 px-4 text-center">
                <div className="text-[#3b5275] text-2xl mb-2">📡</div>
                <div className="text-[11px] text-[#7d93b8] uppercase tracking-wider">
                  No transmissions
                </div>
                <div className="text-[10px] text-[#3b5275] mt-1">
                  All quiet in the trench.
                </div>
              </div>
            ) : (
              notifications.map((n) => {
                const isUnread = !n.readAt;
                const formattedTime = new Date(n.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                });

                const content = (
                  <div
                    onClick={() => isUnread && markSingleRead(n.id)}
                    className={`p-3 transition-colors hover:bg-[#101d33] cursor-pointer flex gap-2.5 items-start ${
                      isUnread ? "bg-[#0b1b36]/40" : "bg-transparent opacity-75"
                    }`}
                  >
                    {/* Icon */}
                    <div className="text-sm mt-0.5 shrink-0">
                      {n.type === "duel_challenge" && "⚔"}
                      {n.type === "duel_completed" && "🏆"}
                      {n.type === "duel_expired" && "⏱"}
                      {!["duel_challenge", "duel_completed", "duel_expired"].includes(n.type) && "⚡"}
                    </div>

                    {/* Body */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <span
                          className={`text-xs font-semibold truncate ${
                            isUnread ? "text-[#e2e8f0]" : "text-[#94a3b8]"
                          }`}
                        >
                          {n.title}
                        </span>
                        <span className="text-[9px] text-[#475569] shrink-0 font-sans">
                          {formattedTime}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#7d93b8] leading-snug line-clamp-2">
                        {n.body}
                      </p>
                    </div>

                    {/* Unread dot */}
                    {isUnread && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#ff5d8f] shrink-0 mt-1.5 shadow-[0_0_4px_#ff5d8f]" />
                    )}
                  </div>
                );

                if (n.linkUrl) {
                  return (
                    <Link
                      key={n.id}
                      href={n.linkUrl}
                      onClick={() => setIsOpen(false)}
                      className="block"
                    >
                      {content}
                    </Link>
                  );
                }

                return <div key={n.id}>{content}</div>;
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
