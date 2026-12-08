import { useCallback, useEffect, useRef, useState } from "react";
import { HubConnectionBuilder, LogLevel } from "@microsoft/signalr";

// Server -> client event emitted by CheckinHub.
export const CHECKIN_EVENT = "CheckinEvent";

const DEFAULT_HUB_URL =
  import.meta.env.VITE_CHECKIN_HUB_URL ||
  "https://localhost:7164/hubs/checkin-monitor";

/**
 * Live check-in feed for one event (BR-395 / BR-397).
 *
 * The hub validates ownership server-side before adding the connection to
 * `event_monitor_{eventId}`, so a rejected join surfaces through `onError`
 * rather than silently streaming another organizer's data.
 *
 * The returned `status` lets callers fall back to polling only while the
 * socket is not connected, instead of polling unconditionally.
 */
export default function useCheckinMonitorSocket({
  eventId,
  enabled = true,
  onEvent,
  onError,
}) {
  const [status, setStatus] = useState("idle"); // idle | connecting | connected | reconnecting | disconnected

  // Keep the latest callbacks in refs so a new inline arrow function from the
  // caller does not tear down and rebuild the connection on every render.
  const onEventRef = useRef(onEvent);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onEventRef.current = onEvent;
    onErrorRef.current = onError;
  }, [onEvent, onError]);

  const joinGroup = useCallback(async (connection, id) => {
    try {
      await connection.invoke("JoinEventMonitorGroup", id);
      return true;
    } catch (error) {
      onErrorRef.current?.(error);
      return false;
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    // Status changes are deferred to a microtask: the effect body itself must
    // not call setState synchronously (it would cascade an extra render).
    const report = (next) => {
      Promise.resolve().then(() => {
        if (!disposed) setStatus(next);
      });
    };

    if (!enabled || !eventId) {
      report("idle");
      return () => {
        disposed = true;
      };
    }

    const token = localStorage.getItem("accessToken");
    if (!token) {
      // Nothing to authenticate with; let the caller use polling.
      report("disconnected");
      return () => {
        disposed = true;
      };
    }

    const connection = new HubConnectionBuilder()
      .withUrl(DEFAULT_HUB_URL, {
        accessTokenFactory: () => localStorage.getItem("accessToken") || "",
      })
      .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
      .configureLogging(LogLevel.None)
      .build();

    connection.on(CHECKIN_EVENT, (payload) => {
      onEventRef.current?.(payload);
    });

    connection.onreconnecting(() => report("reconnecting"));

    connection.onreconnected(() => {
      report("connected");
      // SignalR does not restore group membership after a reconnect.
      joinGroup(connection, eventId);
    });

    connection.onclose(() => report("disconnected"));

    report("connecting");

    connection
      .start()
      .then(async () => {
        if (disposed) return;
        // A rejected join (not the event owner) must not look like a live feed.
        const joined = await joinGroup(connection, eventId);
        if (disposed) return;
        report(joined ? "connected" : "disconnected");
      })
      .catch(() => report("disconnected"));

    return () => {
      disposed = true;
      connection.stop().catch(() => {
        // The socket may already be closed; nothing left to clean up.
      });
    };
  }, [eventId, enabled, joinGroup]);

  return { status };
}
