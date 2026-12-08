"use client";

import React from "react";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { ChatContainer } from "@/components/chat/chat-container";
import { GuestLanding } from "@/components/landing/guest-landing";

/**
 * Main Application Entry Page:
 * - Shows cyber-styled loading state during initial session hydration.
 * - Renders the interactive GuestLanding page (up to 3 free chats) when unauthenticated.
 * - Renders the full authenticated ChatContainer once logged in.
 */
export default function Page() {
  const { isAuthenticated, isLoading } = useAuth();

  // Prevent UI flicker during initial auth hydration
  if (isLoading) {
    return (
      <div className="flex h-[100dvh] w-full items-center justify-center bg-[#07080d]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-cyan-400" />
          <p className="text-xs text-zinc-500 font-medium tracking-wide">
            Initializing session...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <GuestLanding />;
  }

  return <ChatContainer />;
}
