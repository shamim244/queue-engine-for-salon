"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { getWsBaseUrl, getAuthToken } from "./api";
import type { Ticket } from "./api";
export type ConnectionStatus = "connected" | "connecting" | "reconnecting" | "offline";

export interface QueueSocketEvent {
  type:
    | "TICKET_CREATED"
    | "TICKET_SUMMONED"
    | "TICKET_CALLED"
    | "TICKET_SEATED"
    | "CUSTOMER_SEATED"
    | "TICKET_COMPLETED"
    | "TICKET_SOFT_BUMPED"
    | "TICKET_BUMPED"
    | "TICKET_CANCELLED"
    | "TICKET_EXPIRED"
    | "TICKET_UPDATED"
    | "QUEUE_UPDATED"
    | "QUEUE_RECALCULATED"
    | "QUEUE_RESET"
    | "EMERGENCY_HALT"
    | "PONG"
    | "HEARTBEAT_ACK";
  ticket?: Ticket;
  timestamp?: number | string;
  message?: string;
  salonId?: string;
}

export function useSalonSocket(
  salonId: string | null | undefined,
  onEvent?: (event: QueueSocketEvent) => void
) {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [status, setStatus] = useState<ConnectionStatus>(() => (salonId ? "connecting" : "offline"));
  const [reconnectAttempts, setReconnectAttempts] = useState(0);
  const [lastPing, setLastPing] = useState<number | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const activeSalonIdRef = useRef<string | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartbeatIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const watchdogIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const lastSeenRef = useRef<number>(Date.now());
  const connectingStartedAtRef = useRef<number | null>(null);
  const lastProbeAtRef = useRef<number>(0);
  const lastVisibilityHandleAtRef = useRef<number>(0);
  const eventDebounceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const isUnmountedRef = useRef(false);
  const callbackRef = useRef(onEvent);
  const connectRef = useRef<() => void>(() => {});

  useEffect(() => {
    callbackRef.current = onEvent;
  }, [onEvent]);

  const dispatchCoalescedEvent = useCallback((event: QueueSocketEvent) => {
    if (isUnmountedRef.current || !callbackRef.current) return;
    const key = event.type || "QUEUE_UPDATED";
    const existing = eventDebounceTimersRef.current.get(key);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      eventDebounceTimersRef.current.delete(key);
      if (!isUnmountedRef.current && callbackRef.current) {
        callbackRef.current(event);
      }
    }, 250);
    eventDebounceTimersRef.current.set(key, timer);
  }, []);

  const cleanupTimers = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    if (heartbeatIntervalRef.current) {
      clearInterval(heartbeatIntervalRef.current);
      heartbeatIntervalRef.current = null;
    }
    if (watchdogIntervalRef.current) {
      clearInterval(watchdogIntervalRef.current);
      watchdogIntervalRef.current = null;
    }
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
    for (const timer of eventDebounceTimersRef.current.values()) {
      clearTimeout(timer);
    }
    eventDebounceTimersRef.current.clear();
  }, []);

  const activateFallback = useCallback(() => {
    if (isUnmountedRef.current || !salonId) return;

    setIsConnected(false);
    setIsConnecting(false);
    setStatus("reconnecting");
    connectingStartedAtRef.current = null;

    if (socketRef.current) {
      try {
        socketRef.current.onclose = null;
        socketRef.current.onerror = null;
        socketRef.current.onmessage = null;
        socketRef.current.onopen = null;
        socketRef.current.close();
      } catch {}
      socketRef.current = null;
    }

    if (!pollingIntervalRef.current) {
      console.log("[WebSocket Fallback] Switching to resilient HTTP polling sync (3.5s interval)");
      if (callbackRef.current && !isUnmountedRef.current) {
        callbackRef.current({ type: "QUEUE_UPDATED", salonId });
      }
      pollingIntervalRef.current = setInterval(() => {
        // Zero Server Waste: pause background HTTP polling ticks when browser tab is hidden/screen is off
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          return;
        }
        if (callbackRef.current && !isUnmountedRef.current) {
          callbackRef.current({ type: "QUEUE_UPDATED", salonId });
        }
      }, 3500);
    }

    // Socket leak prevention: do not repeatedly spawn hanging sockets every 30s over tunnel.
    // Background probing is primarily handled on network 'online' and tab focus/visibility events,
    // plus a conservative 5-minute backoff probe.
    if (!reconnectTimeoutRef.current) {
      reconnectTimeoutRef.current = setTimeout(() => {
        reconnectTimeoutRef.current = null;
        if (!isUnmountedRef.current && (typeof navigator === "undefined" || navigator.onLine)) {
          connectRef.current();
        }
      }, 300000); // 5-minute backoff
    }
  }, [salonId]);

  const send = useCallback((data: any) => {
    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      try {
        const payload = typeof data === "string" ? data : JSON.stringify(data);
        socketRef.current.send(payload);
        lastSeenRef.current = Date.now();
        return true;
      } catch (err) {
        console.warn("[WebSocket] Send failed:", err);
        return false;
      }
    }
    return false;
  }, []);

  const connect = useCallback(() => {
    if (!salonId || typeof window === "undefined" || isUnmountedRef.current) {
      setStatus("offline");
      setIsConnected(false);
      setIsConnecting(false);
      return;
    }

    // Check device online status
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      setIsConnected(false);
      setIsConnecting(false);
      return;
    }

    // If socket is already open for this exact salonId, keep it
    if (
      socketRef.current &&
      socketRef.current.readyState === WebSocket.OPEN &&
      activeSalonIdRef.current === salonId
    ) {
      setIsConnected(true);
      setIsConnecting(false);
      setStatus("connected");
      return;
    }

    // Clear any pending reconnect timer
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }

    // Close previous socket safely
    if (socketRef.current) {
      try {
        socketRef.current.onclose = null;
        socketRef.current.onerror = null;
        socketRef.current.onmessage = null;
        socketRef.current.onopen = null;
        socketRef.current.close();
      } catch {}
      socketRef.current = null;
    }

    const isBackgroundProbe = pollingIntervalRef.current !== null;
    if (!isBackgroundProbe) {
      setIsConnecting(true);
      setStatus(reconnectAttemptsRef.current > 0 ? "reconnecting" : "connecting");
    }

    const authToken = getAuthToken();
    const wsUrl = `${getWsBaseUrl()}?salonId=${encodeURIComponent(salonId)}`;
    connectingStartedAtRef.current = Date.now();
    activeSalonIdRef.current = salonId;

    try {
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      ws.onopen = () => {
        if (isUnmountedRef.current) {
          ws.close();
          return;
        }
        if (pollingIntervalRef.current) {
          clearInterval(pollingIntervalRef.current);
          pollingIntervalRef.current = null;
        }
        setIsConnected(true);
        setIsConnecting(false);
        setStatus("connected");
        reconnectAttemptsRef.current = 0;
        setReconnectAttempts(0);
        connectingStartedAtRef.current = null;
        lastSeenRef.current = Date.now();

        // Send subscribe and join room payload
        send({ type: "JOIN_SALON", salonId, action: "subscribe", token: authToken || undefined });
      };

      ws.onmessage = (event) => {
        lastSeenRef.current = Date.now();
        try {
          const raw = event.data;
          const data = typeof raw === "string" ? JSON.parse(raw) : raw;
          if (data && (data.type === "PONG" || data.type === "HEARTBEAT_ACK")) {
            setLastPing(Date.now());
            return;
          }
          if (data && data.type === "PING") {
            try {
              ws.send(JSON.stringify({ type: "PONG", timestamp: Date.now() }));
            } catch {}
            setLastPing(Date.now());
            return;
          }
          if (callbackRef.current && data) {
            dispatchCoalescedEvent(data);
          }
        } catch {
          // Non-JSON message or raw ping/pong response
          setLastPing(Date.now());
        }
      };

      ws.onerror = (err) => {
        console.warn("[WebSocket] Error occurred:", err);
        activateFallback();
      };

      ws.onclose = () => {
        connectingStartedAtRef.current = null;

        if (isUnmountedRef.current || !salonId) return;

        reconnectAttemptsRef.current += 1;
        setReconnectAttempts(reconnectAttemptsRef.current);

        // If WebSockets cannot connect (e.g. reverse proxy / Cloudflare Tunnel only forwards HTTP),
        // activate smooth HTTP polling fallback so the page never loops or hangs in a reconnect state.
        activateFallback();
      };
    } catch (e) {
      console.error("[WebSocket] Connection initialization failed:", e);
      connectingStartedAtRef.current = null;

      reconnectAttemptsRef.current += 1;
      setReconnectAttempts(reconnectAttemptsRef.current);

      activateFallback();
    }
  }, [salonId, send, activateFallback]);

  connectRef.current = connect;

  useEffect(() => {
    isUnmountedRef.current = false;
    connect();

    // 1. Automatic Heartbeat (Every 12 seconds, ping server)
    heartbeatIntervalRef.current = setInterval(() => {
      if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
        try {
          socketRef.current.send(JSON.stringify({ type: "PING", timestamp: Date.now() }));
        } catch {}
      }
    }, 12000);

    // 2. Rural 3G/4G-friendly Watchdog (Check every 500ms, 4500ms handshake threshold, paused when hidden)
    watchdogIntervalRef.current = setInterval(() => {
      if (isUnmountedRef.current || !salonId) return;
      if (typeof document !== "undefined" && document.hidden) return;

      const ws = socketRef.current;
      const now = Date.now();

      // Case A: Stuck in CONNECTING state for >= 4500ms (e.g. tunnel/proxy has no WS server)
      if (ws && ws.readyState === WebSocket.CONNECTING) {
        if (connectingStartedAtRef.current && now - connectingStartedAtRef.current >= 4500) {
          console.warn("[WebSocket Watchdog] Handshake timed out (>=4500ms), switching to silent HTTP polling fallback");
          activateFallback();
        }
        return;
      }

      // Don't hammer reconnect if polling fallback is active
      if (pollingIntervalRef.current) return;

      // Case B: Socket is dead or closed, but no reconnect is scheduled
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (!reconnectTimeoutRef.current) {
          activateFallback();
        }
        return;
      }

      // Case C: Silent connection with no traffic for > 45s
      if (ws.readyState === WebSocket.OPEN && now - lastSeenRef.current > 45000) {
        console.warn("[WebSocket Watchdog] Idle silence detected (>45s), probing connection...");
        try {
          ws.send(JSON.stringify({ type: "PING", timestamp: now }));
        } catch {}
      }
    }, 500);

    // 3. Tab Visibility & Device Network Listeners (coalesced with 3000ms cooldown)
    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        const now = Date.now();
        if (now - lastVisibilityHandleAtRef.current < 3000) {
          return;
        }
        lastVisibilityHandleAtRef.current = now;

        const ws = socketRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: "PING", timestamp: now }));
          } catch {}
          return;
        }

        // If a connection handshake is already actively in progress, do not abort or duplicate it
        if (ws && ws.readyState === WebSocket.CONNECTING) {
          return;
        }

        // When in fallback polling mode, trigger an immediate HTTP sync when the user returns to the tab
        if (pollingIntervalRef.current && callbackRef.current && !isUnmountedRef.current && salonId) {
          dispatchCoalescedEvent({ type: "QUEUE_UPDATED", salonId });
        }

        // Socket leak & storm prevention: only probe WebSocket once every 15s in polling fallback mode
        if (pollingIntervalRef.current && now - lastProbeAtRef.current < 15000) {
          return;
        }
        lastProbeAtRef.current = now;
        connect();
      }
    };

    const handleOnline = () => {
      console.log("[WebSocket] Network restored (online event)");
      reconnectAttemptsRef.current = 0;
      setReconnectAttempts(0);
      lastProbeAtRef.current = Date.now();
      connect();
    };

    const handleOffline = () => {
      console.log("[WebSocket] Network lost (offline event)");
      setStatus("offline");
      setIsConnected(false);
      setIsConnecting(false);
    };

    if (typeof window !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      window.addEventListener("focus", handleVisibilityChange);
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      isUnmountedRef.current = true;
      cleanupTimers();

      if (typeof window !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("focus", handleVisibilityChange);
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      }

      if (socketRef.current) {
        try {
          socketRef.current.onclose = null;
          socketRef.current.onerror = null;
          socketRef.current.onmessage = null;
          socketRef.current.onopen = null;
          socketRef.current.close();
        } catch {}
        socketRef.current = null;
      }
    };
  }, [salonId, connect, activateFallback, cleanupTimers, dispatchCoalescedEvent]);

  return {
    isConnected,
    isConnecting,
    status,
    reconnectAttempts,
    reconnect: connect,
    send,
    lastPing,
  };
}
