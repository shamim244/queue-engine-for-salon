"use client";

import React from "react";
import type { Ticket } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getTicketExpiryInfo, isTerminalTicketStatus } from "./queue-helpers";
import { Bookmark, Clock, History } from "lucide-react";

interface TicketExpiryBadgesProps {
  ticket: Partial<Ticket> | null | undefined;
  nowMs?: number;
  salonTimezone?: string | null;
  showExpiryTime?: boolean;
  compact?: boolean;
  highContrast?: boolean;
  className?: string;
}

export function TicketExpiryBadges({
  ticket,
  nowMs,
  salonTimezone,
  showExpiryTime = false,
  compact = false,
  highContrast = false,
  className = "",
}: TicketExpiryBadgesProps) {
  if (!ticket) return null;

  const {
    isPinned,
    isCarriedOver,
    carryOverCount,
    isExpired,
    isUrgent,
    formattedExpiryTime,
    countdownLabel,
  } = getTicketExpiryInfo(ticket, nowMs, salonTimezone);

  const hasAnyBadge =
    isCarriedOver || isPinned || isExpired || (showExpiryTime && Boolean(formattedExpiryTime));
  if (!hasAnyBadge) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {isCarriedOver && (
        <Badge
          variant="outline"
          className={
            highContrast
              ? "bg-indigo-500/25 border-indigo-400 text-indigo-200 font-black text-[10px] tracking-wider uppercase px-2 py-0.5"
              : "bg-indigo-500/15 border-indigo-500/40 text-indigo-300 font-bold text-[10px] px-2 py-0.5 gap-1"
          }
        >
          <History className="h-3 w-3 shrink-0" />
          <span>
            {highContrast ? "CARRIED OVER" : carryOverCount > 1 ? `Carried Over ×${carryOverCount}` : "Carried Over"}
          </span>
        </Badge>
      )}

      {isPinned && (
        <Badge
          variant="outline"
          className={
            highContrast
              ? "bg-emerald-500/25 border-emerald-400 text-emerald-200 font-black text-[10px] tracking-wider uppercase px-2 py-0.5"
              : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-bold text-[10px] px-2 py-0.5 gap-1"
          }
        >
          <Bookmark className="h-3 w-3 shrink-0" />
          <span>{highContrast ? "KEPT" : compact ? "Kept" : "Pinned · No Expiry"}</span>
        </Badge>
      )}

      {isExpired && (
        <Badge
          variant="outline"
          className="bg-rose-500/15 border-rose-500/40 text-rose-300 font-bold text-[10px] px-2 py-0.5"
        >
          EXPIRED
        </Badge>
      )}

      {!isPinned && !isExpired && showExpiryTime && formattedExpiryTime && (
        <Badge
          variant="outline"
          className={`text-[10px] font-semibold px-2 py-0.5 gap-1 ${
            isUrgent
              ? "bg-amber-500/15 border-amber-500/40 text-amber-300"
              : "bg-slate-900 border-slate-700 text-slate-300"
          }`}
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span>
            {`Expires ${formattedExpiryTime}${!compact && countdownLabel ? ` (${countdownLabel})` : ""}`}
          </span>
        </Badge>
      )}
    </div>
  );
}

interface KeepTicketToggleButtonProps {
  ticket: Ticket;
  onToggle: (ticket: Ticket) => void;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
}

export function KeepTicketToggleButton({
  ticket,
  onToggle,
  loading = false,
  disabled = false,
  compact = false,
  className = "",
}: KeepTicketToggleButtonProps) {
  if (isTerminalTicketStatus(ticket.status)) return null;

  const isPinned = Boolean(ticket.doNotExpire);

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={loading || disabled}
      aria-pressed={isPinned}
      onClick={() => onToggle(ticket)}
      title={
        isPinned
          ? "Kept for tomorrow (do not expire). Tap to restore same-day expiry."
          : "Keep for tomorrow (prevent end-of-day expiry)."
      }
      className={`min-h-[44px] px-3 text-xs font-bold gap-1.5 rounded-xl transition-all active:scale-95 ${
        isPinned
          ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/30"
          : "bg-slate-900/80 border-slate-700 text-slate-300 hover:border-indigo-400/60 hover:text-indigo-200 hover:bg-indigo-950/30"
      } ${className}`}
    >
      <Bookmark className={`h-3.5 w-3.5 shrink-0 ${isPinned ? "fill-emerald-400 text-emerald-400" : ""}`} />
      <span>{isPinned ? (compact ? "Kept" : "Kept · No Expiry") : compact ? "Keep" : "Keep / Don't Expire"}</span>
    </Button>
  );
}
