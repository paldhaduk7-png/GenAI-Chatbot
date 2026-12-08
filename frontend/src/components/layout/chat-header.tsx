"use client";

import React from "react";
import { Menu, Share2, SquarePen } from "lucide-react";
import { toast } from "sonner";

interface ChatHeaderProps {
  onToggleSidebar: () => void;
  isSidebarOpen: boolean;
  onNewChat?: () => void;
  title?: string;
}

/**
 * ChatHeader Component:
 * - Mobile-first top bar inspired by ChatGPT & Claude mobile apps:
 *   - Left: Menu button to open/toggle sidebar + active conversation title or "PD AI".
 *   - Right: Quick "New chat" icon button (for mobile convenience) + "Share" pill button.
 */
export function ChatHeader({
  onToggleSidebar,
  isSidebarOpen,
  onNewChat,
  title = "PD",
}: ChatHeaderProps) {
  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      toast.success("Conversation link copied to clipboard!");
    } else {
      toast.error("Clipboard access not available.");
    }
  };

  const hasCustomTitle = Boolean(
    title && title !== "PD" && title !== "AI Conversation"
  );

  return (
    <header className="flex h-13 sm:h-12 items-center justify-between bg-[#07080d]/85 backdrop-blur-xl px-2.5 sm:px-4 pt-[env(safe-area-inset-top)] text-[#ececec] shrink-0 border-b border-white/[0.06] z-20">
      <div className="flex items-center gap-1.5 min-w-0">
        {/* Sidebar toggle button: always visible on mobile, and on desktop when sidebar is closed */}
        {!isSidebarOpen && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="flex h-10 w-10 sm:h-8 sm:w-auto sm:px-2 items-center justify-center sm:justify-start gap-1.5 rounded-xl text-sm font-semibold text-zinc-200 hover:bg-white/10 hover:text-white active:scale-95 transition cursor-pointer shrink-0"
            title="Open sidebar"
            aria-label="Open sidebar"
          >
            <Menu className="h-5 w-5 sm:h-4 sm:w-4 text-zinc-300 shrink-0" />
            <span className="hidden sm:inline truncate max-w-[360px]">
              {hasCustomTitle ? title : "PD AI"}
            </span>
          </button>
        )}

        {/* Mobile active title / brand label when sidebar is closed */}
        {!isSidebarOpen && (
          <span className="sm:hidden truncate max-w-[175px] text-sm font-semibold text-zinc-100">
            {hasCustomTitle ? title : "PD AI"}
          </span>
        )}

        {/* When sidebar is open and there is an active conversation title, show the title text */}
        {isSidebarOpen && hasCustomTitle && (
          <span className="truncate max-w-[190px] sm:max-w-[400px] text-sm font-semibold text-zinc-200 px-2 py-1">
            {title}
          </span>
        )}
      </div>

      {/* Right Actions: Quick New Chat + Share */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {onNewChat && (
          <button
            type="button"
            onClick={onNewChat}
            className="flex h-9 w-9 sm:h-8 sm:w-auto sm:px-2.5 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:border-cyan-500/40 hover:text-white active:scale-95 transition cursor-pointer"
            title="New chat"
            aria-label="New chat"
          >
            <SquarePen className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-cyan-400" />
            <span className="hidden md:inline">New</span>
          </button>
        )}

        <button
          type="button"
          onClick={handleShare}
          className="flex h-9 w-9 sm:h-8 sm:w-auto sm:px-3 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:border-cyan-500/40 hover:text-white active:scale-95 transition cursor-pointer shadow-[0_0_12px_rgba(0,210,255,0.06)]"
          title="Share conversation"
          aria-label="Share conversation"
        >
          <Share2 className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-cyan-400" />
          <span className="hidden sm:inline">Share</span>
        </button>
      </div>
    </header>
  );
}
