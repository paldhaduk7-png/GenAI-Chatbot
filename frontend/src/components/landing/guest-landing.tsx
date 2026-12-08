"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import axios from "axios";
import { toast } from "sonner";
import {
  ArrowUp,
  BookOpen,
  Code2,
  FileText,
  Lightbulb,
  Lock,
  Paperclip,
  PenLine,
  RotateCcw,
} from "lucide-react";
import { Message, ApiChatMessage } from "@/types/chat";
import { sendGuestChatMessage } from "@/lib/api";
import { ChatMessage } from "@/components/chat/chat-message";
import { TypingIndicator } from "@/components/chat/typing-indicator";

const MAX_GUEST_CHATS = 3;
const GUEST_COUNT_STORAGE_KEY = "genai_guest_chat_count";

const STARTER_PROMPTS = [
  {
    label: "Help me write",
    icon: PenLine,
    prompt: "Help me write a polite, clear email to reschedule a meeting.",
  },
  {
    label: "Brainstorm ideas",
    icon: Lightbulb,
    prompt: "Give me 5 practical daily habits to stay focused and productive.",
  },
  {
    label: "Explain anything",
    icon: BookOpen,
    prompt: "Explain how compound interest works with a simple real-life example.",
  },
  {
    label: "Code & debug",
    icon: Code2,
    prompt: "Write a clean Python function to validate an email address and explain it.",
  },
  {
    label: "Summarize & analyze",
    icon: FileText,
    prompt: "What are the key takeaways to look for when reviewing a long report?",
  },
];

function readStoredGuestCount(): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem(GUEST_COUNT_STORAGE_KEY);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(MAX_GUEST_CHATS, Math.floor(parsed));
    }
  } catch {
    // Ignore storage access errors
  }
  return 0;
}

function saveStoredGuestCount(count: number): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      GUEST_COUNT_STORAGE_KEY,
      String(Math.min(MAX_GUEST_CHATS, Math.max(0, count)))
    );
  } catch {
    // Ignore storage access errors
  }
}

/**
 * GuestLanding Component:
 * ChatGPT / Claude-inspired landing and 3-message preview chat for unauthenticated visitors.
 * - Centered hero + prompt box + starter pills before first message.
 * - Fixed top navbar (never scrolls out of view) + isolated scroll container for messages.
 * - Enforces 3 free guest messages, then prompts Sign In / Create Account.
 */
export function GuestLanding() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [guestCount, setGuestCount] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setGuestCount(readStoredGuestCount());
  }, []);

  // Scroll only inside the dedicated chat feed container (never scroll the outer window/header)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isLoading]);

  const remaining = Math.max(0, MAX_GUEST_CHATS - guestCount);
  const isLimitReached = remaining <= 0;
  const hasMessages = messages.length > 0;

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isLoading) return;

      if (guestCount >= MAX_GUEST_CHATS) {
        setErrorMessage(
          "Free guest limit reached (3 messages). Sign in or create an account to continue."
        );
        return;
      }

      const userMessage: Message = {
        id: `guest-user-${Date.now()}`,
        role: "user",
        content: trimmed,
      };

      const nextMessages = [...messages, userMessage];
      setMessages(nextMessages);
      setInput("");
      setErrorMessage(null);
      setIsLoading(true);

      try {
        const apiPayload: ApiChatMessage[] = nextMessages.map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const response = await sendGuestChatMessage(apiPayload);

        const assistantMessage: Message = {
          id: `guest-assistant-${Date.now()}`,
          role: "assistant",
          content: response.content,
          provider: response.provider,
          sources: [],
        };

        setMessages((prev) => [...prev, assistantMessage]);

        const updatedCount = guestCount + 1;
        setGuestCount(updatedCount);
        saveStoredGuestCount(updatedCount);
      } catch (err: unknown) {
        let friendly =
          "Could not reach the AI server. Please try again in a moment.";

        if (axios.isAxiosError(err)) {
          if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
            friendly = "The request timed out. Please try again.";
          } else if (!err.response) {
            friendly =
              "Cannot connect to the backend server. Please verify FastAPI is running.";
          } else if (err.response.status === 403) {
            friendly =
              typeof err.response.data?.detail === "string"
                ? err.response.data.detail
                : "Free guest limit reached (3 messages). Please sign in to continue.";
            setGuestCount(MAX_GUEST_CHATS);
            saveStoredGuestCount(MAX_GUEST_CHATS);
          } else if (err.response.status === 429) {
            friendly =
              typeof err.response.data?.detail === "string"
                ? err.response.data.detail
                : "Guest rate limit reached. Sign in for higher limits.";
          } else if (typeof err.response.data?.detail === "string") {
            friendly = err.response.data.detail;
          }
        }

        setErrorMessage(friendly);
        toast.error(friendly);
      } finally {
        setIsLoading(false);
      }
    },
    [guestCount, isLoading, messages]
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitPrompt(input);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitPrompt(input);
    }
  };

  const handleLockedPdfClick = () => {
    toast.info("Please sign in to upload and analyze PDF documents.");
  };

  const handleResetView = () => {
    setMessages([]);
    setErrorMessage(null);
  };

  const renderInputBox = () => (
    <form
      onSubmit={handleFormSubmit}
      className="w-full rounded-3xl border border-white/12 bg-[#121624]/95 p-3 shadow-[0_8px_40px_rgba(0,0,0,0.55)] backdrop-blur-xl transition-colors focus-within:border-cyan-500/50"
    >
      <textarea
        rows={hasMessages ? 1 : 2}
        value={input}
        disabled={isLoading}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Message PD AI..."
        className="max-h-40 w-full resize-none bg-transparent px-2 pt-1 pb-2 text-base text-zinc-100 placeholder-zinc-500 focus:outline-none sm:text-[15px]"
      />
      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleLockedPdfClick}
            title="Sign in to upload & chat with PDFs"
            aria-label="Upload PDF (requires login)"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-cyan-500/40 hover:bg-cyan-500/10 hover:text-cyan-200 cursor-pointer"
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>Attach PDF</span>
            <Lock className="h-3 w-3 text-zinc-500" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!input.trim() || isLoading}
          aria-label="Send message"
          className="flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-white text-zinc-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-400 cursor-pointer active:scale-95"
        >
          <ArrowUp className="h-4 w-4 stroke-[2.5]" />
        </button>
      </div>
    </form>
  );

  const renderLimitBanner = () => (
    <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-cyan-500/30 bg-[#101526]/95 p-5 shadow-[0_0_35px_rgba(0,210,255,0.12)] sm:flex-row">
      <div className="flex items-start gap-3 text-left">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/30 bg-cyan-500/10 text-cyan-400">
          <Lock className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm font-semibold text-white">
            You&apos;ve used all {MAX_GUEST_CHATS} free guest chats
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Sign in or create a free account to continue chatting, save history, and upload PDFs for RAG.
          </p>
        </div>
      </div>
      <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
        <Link
          href="/login"
          className="flex-1 sm:flex-initial text-center rounded-full border border-white/15 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.1]"
        >
          Sign In
        </Link>
        <Link
          href="/register"
          className="flex-1 sm:flex-initial text-center rounded-full bg-white px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-300"
        >
          Create Account
        </Link>
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#07080d] text-[#ececec] font-sans">
      {/* Subtle Ambient Background */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 h-[420px] w-[720px] rounded-full bg-cyan-500/[0.07] blur-[140px]" />
      <div className="pointer-events-none absolute -bottom-40 right-0 h-[420px] w-[420px] rounded-full bg-purple-600/[0.08] blur-[150px]" />

      {/* Fixed Top Navigation Bar */}
      <header className="relative z-30 flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#07080d]/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:px-6">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={handleResetView}
            className="flex items-center gap-2 text-left cursor-pointer shrink-0"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-cyan-500/30 bg-[#0d1326] p-1">
              <Image
                src="/icon.png"
                alt="PD AI Logo"
                width={22}
                height={22}
                className="h-5 w-5 object-contain"
                priority
              />
            </div>
            <span className="text-sm sm:text-base font-semibold tracking-tight text-white">
              PD <span className="text-cyan-400">AI</span>
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {hasMessages && !isLimitReached && (
            <button
              type="button"
              onClick={handleResetView}
              aria-label="New chat"
              title="New chat"
              className="inline-flex h-9 w-9 sm:h-auto sm:w-auto items-center justify-center gap-1.5 rounded-full border border-white/10 sm:px-3 sm:py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.06] cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
              <span className="hidden sm:inline">New chat</span>
            </button>
          )}
          <Link
            href="/login"
            className="rounded-full border border-white/15 bg-transparent px-3 py-1.5 sm:px-4 text-xs font-semibold text-zinc-100 transition hover:bg-white/[0.08]"
          >
            Sign In
          </Link>
          <Link
            href="/register"
            className="rounded-full bg-white px-3 py-1.5 sm:px-4 text-xs font-semibold text-zinc-950 transition hover:bg-cyan-300"
          >
            Get Started
          </Link>
        </div>
      </header>

      {/* Main Content */}
      {!hasMessages ? (
        /* Centered ChatGPT / Claude-Style Hero Landing */
        <main className="relative z-10 flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8">
          <div className="w-full max-w-2xl space-y-6">
            <div className="space-y-2.5 text-center">
              <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                Ask anything. Analyze any PDF.
              </h1>
              <p className="mx-auto max-w-lg text-sm text-zinc-400">
                Your AI assistant for everyday questions, writing, coding, and PDF analysis.
              </p>
            </div>

            {errorMessage && (
              <div className="rounded-xl border border-red-900/50 bg-red-950/40 px-4 py-2.5 text-xs text-red-200">
                {errorMessage}
              </div>
            )}

            {isLimitReached ? renderLimitBanner() : renderInputBox()}

            {/* Compact Starter Suggestion Pills: 2-column app grid on mobile, centered pills on desktop */}
            {!isLimitReached && (
              <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:flex-wrap sm:items-center sm:justify-center">
                {STARTER_PROMPTS.map((item, idx) => {
                  const Icon = item.icon;
                  const isLastOdd = idx === STARTER_PROMPTS.length - 1 && STARTER_PROMPTS.length % 2 === 1;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      disabled={isLoading}
                      onClick={() => submitPrompt(item.prompt)}
                      className={`inline-flex min-h-[42px] items-center justify-center sm:justify-start gap-2 rounded-2xl sm:rounded-full border border-white/10 bg-[#0e121f]/85 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-cyan-500/40 hover:bg-[#141a2e] hover:text-white active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                        isLastOdd ? "col-span-2 sm:col-span-1" : ""
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      ) : (
        /* Active Guest Chat View (Header stays fixed at top, feed scrolls cleanly inside) */
        <main className="relative z-10 flex flex-1 flex-col min-h-0 overflow-hidden">
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-4 py-6"
          >
            <div className="mx-auto max-w-3xl space-y-5">
              {messages.map((msg) => (
                <ChatMessage key={msg.id} message={msg} />
              ))}
              {isLoading && <TypingIndicator />}
            </div>
          </div>

          <div className="shrink-0 border-t border-white/[0.06] bg-[#07080d]/95 px-3 sm:px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl">
            <div className="mx-auto max-w-3xl space-y-3">
              {errorMessage && (
                <div className="rounded-xl border border-red-900/50 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-200">
                  {errorMessage}
                </div>
              )}

              {isLimitReached ? renderLimitBanner() : renderInputBox()}

              <div className="text-center text-[11px] text-zinc-500">
                PD AI can make mistakes. Sign in to save chats and analyze PDFs.
              </div>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
