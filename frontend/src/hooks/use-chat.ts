"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Message, ApiChatMessage, Conversation } from "@/types/chat";
import { DocumentItem } from "@/types/document";
import { useAuth } from "@/hooks/use-auth";
import {
  sendChatMessage,
  fetchConversations,
  fetchConversation,
  updateConversationTitle,
  toggleConversationPin,
  deleteConversation as deleteConversationApi,
} from "@/lib/api";

/**
 * Custom React Hook: useChat
 * 
 * Encapsulates chat business logic, active message state, and PostgreSQL conversation management:
 * - Active session message management and controlled input state.
 * - Current conversation session tracking (`currentConversationId`).
 * - Conversation listing, selection, deletion, pinning, and renaming.
 * - In-flight backend request handling with race-condition prevention.
 * - Human-friendly sanitized error handling with retry support.
 * - Mobile sidebar visibility state.
 */
export function useChat() {
  const { isAuthenticated, user } = useAuth();

  // Active conversation history
  const [messages, setMessages] = useState<Message[]>([]);

  // Current active conversation ID (null indicates an unsaved new chat)
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);

  // Active selected document for RAG chat scoping (null indicates normal chat)
  const [selectedDocument, setSelectedDocument] = useState<DocumentItem | null>(null);

  // List of all user conversations retrieved from PostgreSQL
  const [conversations, setConversations] = useState<Conversation[]>([]);

  // Loading flag for fetching conversation lists
  const [isLoadingConversations, setIsLoadingConversations] = useState(false);

  // Current typed input
  const [input, setInput] = useState("");

  // Loading flag for in-flight LLM requests or conversation loads
  const [isLoading, setIsLoading] = useState(false);

  // User-facing error message (sanitized)
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sidebar open/closed state (open by default on desktop, closed on mobile)
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  }, []);

  // Toggle sidebar between open and full page view
  const toggleSidebar = useCallback(() => {
    setIsSidebarOpen((prev) => !prev);
  }, []);

  // Request token counter to guard against race conditions and stale async overwrites
  const requestIdRef = useRef<number>(0);

  /**
   * Fetches all conversations from PostgreSQL for the authenticated user.
   * Guarantees conversations state is always an array.
   */
  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) {
      setConversations([]);
      return;
    }

    try {
      setIsLoadingConversations(true);
      const list = await fetchConversations();
      setConversations(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      console.error("Failed to load conversations:", err);
      setConversations((prev) => (Array.isArray(prev) ? prev : []));
    } finally {
      setIsLoadingConversations(false);
    }
  }, [isAuthenticated]);

  // Load conversations on component mount or when auth state changes
  useEffect(() => {
    if (isAuthenticated) {
      loadConversations();
    } else {
      setConversations([]);
      setMessages([]);
      setCurrentConversationId(null);
      setSelectedDocument(null);
    }
  }, [loadConversations, isAuthenticated, user]);

  /**
   * Resets the active chat session:
   * Clears messages, active conversation ID, input text, errors, selected document, and closes mobile sidebar.
   */
  const handleNewChat = useCallback(() => {
    // Invalidate any in-flight async request
    requestIdRef.current += 1;
    setCurrentConversationId(null);
    setSelectedDocument(null);
    setMessages([]);
    setInput("");
    setErrorMessage(null);
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  }, []);

  /**
   * Deselects the active document, returning the chat to normal scope.
   */
  const deselectDocument = useCallback(() => {
    setSelectedDocument(null);
  }, []);

  /**
   * Dismisses any active error notification banner.
   */
  const dismissError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  /**
   * Selects an existing conversation, fetches its messages from PostgreSQL,
   * and loads them into active state.
   */
  const selectConversation = useCallback(
    async (conversationId: string) => {
      if (conversationId === currentConversationId && !isLoading) {
        if (typeof window !== "undefined" && window.innerWidth < 768) {
          setIsSidebarOpen(false);
        }
        return;
      }

      // Reset selected document when navigating to a different conversation
      setSelectedDocument(null);

      const reqId = ++requestIdRef.current;
      setErrorMessage(null);
      setIsLoading(true);
      setCurrentConversationId(conversationId);
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setIsSidebarOpen(false);
      }

      try {
        const detail = await fetchConversation(conversationId);

        // Guard against stale asynchronous response if user switched chats quickly
        if (requestIdRef.current !== reqId) return;

        // Map persisted database messages to UI Message interface
        const loadedMessages: Message[] = detail.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          provider: m.provider,
          sources: [],
          has_sufficient_context: null,
        }));

        setMessages(loadedMessages);
      } catch (err: unknown) {
        if (requestIdRef.current !== reqId) return;
        console.error("Failed to load conversation details:", err);
        const msg = "Could not load the requested conversation. Please try again.";
        setErrorMessage(msg);
        toast.error(msg);
      } finally {
        if (requestIdRef.current === reqId) {
          setIsLoading(false);
        }
      }
    },
    [currentConversationId, isLoading]
  );

  /**
   * Deletes a conversation from PostgreSQL and updates the local conversation list.
   * If the currently active conversation is deleted, resets the chat to a blank session.
   */
  const deleteConversation = useCallback(
    async (conversationId: string) => {
      try {
        // Optimistically update conversation list
        setConversations((prev) =>
          Array.isArray(prev) ? prev.filter((c) => c.id !== conversationId) : []
        );

        if (currentConversationId === conversationId) {
          handleNewChat();
        }

        await deleteConversationApi(conversationId);
        toast.success("Conversation deleted");
      } catch (err: unknown) {
        console.error("Failed to delete conversation:", err);
        const msg = "Failed to delete conversation from database.";
        setErrorMessage(msg);
        toast.error(msg);
        // Refresh list on error to ensure sync
        loadConversations();
      }
    },
    [currentConversationId, handleNewChat, loadConversations]
  );

  /**
   * Toggles the pinned status of a conversation.
   */
  const togglePin = useCallback(
    async (conversationId: string) => {
      // Find the target conversation
      const target = conversations.find((c) => c.id === conversationId);
      if (target && !target.pinned) {
        const pinnedCount = conversations.filter((c) => c.pinned).length;
        if (pinnedCount >= 7) {
          const msg = "You can pin up to 7 conversations. Please unpin one first.";
          setErrorMessage(msg);
          toast.warning(msg);
          return;
        }
      }

      try {
        const willPin = target ? !target.pinned : true;

        // Optimistically update pinned state
        setConversations((prev) =>
          Array.isArray(prev)
            ? prev.map((c) =>
                c.id === conversationId ? { ...c, pinned: !c.pinned } : c
              )
            : []
        );

        await toggleConversationPin(conversationId);
        toast.success(willPin ? "Conversation pinned" : "Conversation unpinned");
        // Refresh conversations to preserve updated order
        loadConversations();
      } catch (err: unknown) {
        console.error("Failed to toggle pin:", err);
        const errorWithResponse = err as { response?: { data?: { detail?: string } } };
        const detail = errorWithResponse?.response?.data?.detail || "Failed to update pinned status.";
        setErrorMessage(detail);
        toast.error(detail);
        loadConversations();
      }
    },
    [conversations, loadConversations]
  );

  /**
   * Renames a conversation's title.
   */
  const renameConversation = useCallback(
    async (conversationId: string, newTitle: string) => {
      const trimmed = newTitle.trim();
      if (!trimmed) return;

      try {
        // Optimistically update title
        setConversations((prev) =>
          Array.isArray(prev)
            ? prev.map((c) =>
                c.id === conversationId ? { ...c, title: trimmed } : c
              )
            : []
        );

        await updateConversationTitle(conversationId, trimmed);
        toast.success("Conversation renamed");
      } catch (err: unknown) {
        console.error("Failed to rename conversation:", err);
        const msg = "Failed to rename conversation.";
        setErrorMessage(msg);
        toast.error(msg);
        loadConversations();
      }
    },
    [loadConversations]
  );

  /**
   * Centralized API Request Executor:
   * Dispatches the chat payload to the backend, binds conversation_id and optional RAG scope,
   * appends the AI reply with provider and sources metadata, and updates conversation sessions in PostgreSQL.
   */
  const executeChatRequest = useCallback(
    async (conversation: Message[]) => {
      const reqId = ++requestIdRef.current;
      setErrorMessage(null);
      setIsLoading(true);

      // Snapshot the selected document at request start so mid-flight UI clicks do not mutate active payload
      const targetDoc =
        selectedDocument && selectedDocument.status === "completed"
          ? selectedDocument
          : null;
      const targetDocId = targetDoc?.id || null;
      const useRag = Boolean(targetDocId);

      try {
        // Map to backend schema: { role: "user" | "assistant", content: string }
        const apiPayload: ApiChatMessage[] = conversation.map((msg) => ({
          role: msg.role,
          content: msg.content,
        }));

        // Send request with active conversation ID (or null for new session) and optional RAG parameters
        const response = await sendChatMessage(
          apiPayload,
          currentConversationId,
          targetDocId,
          useRag
        );

        // Guard against stale response if user switched chats while generating
        if (requestIdRef.current !== reqId) return;

        // Add assistant response with provider badge and RAG sources metadata
        const assistantMessage: Message = {
          id: `assistant-${Date.now()}`,
          role: "assistant",
          content: response.content,
          provider: response.provider,
          sources: response.sources || [],
          has_sufficient_context: response.has_sufficient_context ?? null,
          document_id: targetDocId,
        };

        setMessages((prev) => [...prev, assistantMessage]);

        // If this was a new conversation, record the assigned ID
        if (response.conversation_id && !currentConversationId) {
          setCurrentConversationId(response.conversation_id);
        }

        // Refresh conversation list to show newly created or updated conversation
        loadConversations();
      } catch (err: unknown) {
        if (requestIdRef.current !== reqId) return;
        console.error("Chat API request error:", err);

        let userFriendlyError =
          "Failed to communicate with the AI backend. Please verify the server is running.";

        if (axios.isAxiosError(err)) {
          if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
            userFriendlyError =
              "The request timed out while waiting for the AI response. Please try again.";
          } else if (!err.response) {
            userFriendlyError =
              "Cannot connect to the backend server. Please verify that FastAPI is running on http://127.0.0.1:8000.";
          } else {
            const status = err.response.status;
            const detail = err.response.data?.detail;

            if (status === 429) {
              userFriendlyError =
                typeof detail === "string"
                  ? detail
                  : "Too many requests. Please wait a moment and try again.";
            } else if (status === 502 || status === 503 || status === 504) {
              userFriendlyError =
                typeof detail === "string"
                  ? detail
                  : "AI providers or backend services are temporarily unavailable. Please try again later.";
            } else if (status === 500) {
              userFriendlyError =
                typeof detail === "string" && !detail.includes("Traceback")
                  ? detail
                  : "An internal server error occurred while processing your request. Please check backend logs.";
            } else if (status === 422 || status === 400) {
              userFriendlyError =
                typeof detail === "string"
                  ? detail
                  : "The request could not be processed due to invalid message format.";
            } else if (status === 404) {
              if (typeof detail === "string" && detail.toLowerCase().includes("document")) {
                userFriendlyError = detail;
                // Deselect invalid or deleted document
                setSelectedDocument(null);
              } else {
                userFriendlyError =
                  "The current conversation was not found in the database. Starting a new chat session.";
                handleNewChat();
              }
            } else {
              userFriendlyError =
                typeof detail === "string"
                  ? detail
                  : `Backend returned an error (HTTP ${status}). Please try again.`;
            }
          }
        } else if (err instanceof Error) {
          userFriendlyError = err.message;
        }

        setErrorMessage(userFriendlyError);
        toast.error(userFriendlyError);
      } finally {
        if (requestIdRef.current === reqId) {
          setIsLoading(false);
        }
      }
    },
    [currentConversationId, selectedDocument, handleNewChat, loadConversations]
  );

  /**
   * Message Submission Handler:
   * Validates user input, adds user message to state, and initiates the API call.
   */
  const sendMessage = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();

      const trimmedText = input.trim();
      if (!trimmedText || isLoading) return;

      const activeDocId =
        selectedDocument && selectedDocument.status === "completed"
          ? selectedDocument.id
          : null;

      const newUserMessage: Message = {
        id: `user-${Date.now()}`,
        role: "user",
        content: trimmedText,
        document_id: activeDocId,
      };

      const updatedMessages = [...messages, newUserMessage];
      setMessages(updatedMessages);
      setInput("");

      executeChatRequest(updatedMessages);
    },
    [input, isLoading, messages, selectedDocument, executeChatRequest]
  );

  /**
   * Retry Handler:
   * Re-sends the active conversation history after a failed request.
   */
  const handleRetry = useCallback(() => {
    if (messages.length === 0 || isLoading) return;
    executeChatRequest(messages);
  }, [messages, isLoading, executeChatRequest]);

  return {
    messages,
    currentConversationId,
    conversations,
    isLoadingConversations,
    input,
    setInput,
    isLoading,
    errorMessage,
    isSidebarOpen,
    setIsSidebarOpen,
    toggleSidebar,
    sendMessage,
    handleRetry,
    handleNewChat,
    selectConversation,
    deleteConversation,
    togglePin,
    renameConversation,
    dismissError,
    selectedDocument,
    setSelectedDocument,
    deselectDocument,
  };
}
