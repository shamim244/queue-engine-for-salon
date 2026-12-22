"use client";

import React from "react";
import { Input } from "@/components/ui/input";
import {
  CUTOFF_TIME_PRESETS,
  describeExpiryRule,
  isNightShiftCutoff,
  normalizeClosingTime,
} from "./expiry-policy-helpers";
import { Clock, Moon, ShieldCheck } from "lucide-react";

interface ExpiryCutoffControlsProps {
  autoExpireEnabled: boolean;
  onAutoExpireChange: (enabled: boolean) => void;
  closingTime: string;
  onClosingTimeChange: (time: string) => void;
  timezone: string;
  disabled?: boolean;
  toggleLabel?: string;
  toggleDescription?: string;
}

export function ExpiryCutoffControls({
  autoExpireEnabled,
  onAutoExpireChange,
  closingTime,
  onClosingTimeChange,
  timezone,
  disabled = false,
  toggleLabel = "Auto-Expire Walk-In Queue Tokens at Closing Cutoff",
  toggleDescription = "Automatically clear unfinished walk-in tokens after business hours so tomorrow's queue starts fresh.",
}: ExpiryCutoffControlsProps) {
  const normalizedTime = normalizeClosingTime(closingTime);
  const nightShift = isNightShiftCutoff(normalizedTime);
  const previewText = describeExpiryRule({
    autoExpireEnabled,
    closingTime: normalizedTime,
    timezone,
  });

  return (
    <div className="space-y-4">
      {/* Enable / Disable Auto-Expiry Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-slate-800 bg-slate-950/60">
        <div className="space-y-1">
          <span className="text-sm font-semibold text-white block">{toggleLabel}</span>
          <p className="text-xs text-slate-400 leading-relaxed">{toggleDescription}</p>
        </div>

        <button
          type="button"
          aria-pressed={autoExpireEnabled}
          disabled={disabled}
          onClick={() => onAutoExpireChange(!autoExpireEnabled)}
          className={`min-h-[44px] px-4 rounded-xl text-xs font-bold border transition-all shrink-0 active:scale-95 disabled:opacity-50 ${
            autoExpireEnabled
              ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300 hover:bg-emerald-500/25"
              : "bg-slate-900 border-slate-700 text-slate-300 hover:text-white"
          }`}
        >
          {autoExpireEnabled ? "✓ Auto-Expire ON" : "✕ Auto-Expire OFF"}
        </button>
      </div>

      {/* Cutoff Time Presets + Custom HH:MM */}
      {autoExpireEnabled && (
        <div className="space-y-3 p-4 rounded-xl border border-slate-800 bg-slate-950/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              {nightShift ? (
                <Moon className="h-3.5 w-3.5 text-indigo-400" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-amber-400" />
              )}
              <span>Daily Closing Cutoff Time (24h HH:MM)</span>
            </label>
            {nightShift && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300">
                🌙 Night Shift Past-Midnight Mode
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {CUTOFF_TIME_PRESETS.map((preset) => {
              const selected = normalizedTime === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={selected}
                  onClick={() => onClosingTimeChange(preset.value)}
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold border transition-all active:scale-95 disabled:opacity-50 ${
                    selected
                      ? preset.isNightShift
                        ? "bg-indigo-500/20 border-indigo-400 text-indigo-200 shadow-sm"
                        : "bg-amber-500/20 border-amber-400 text-amber-200 shadow-sm"
                      : "bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
            <div className="space-y-1 sm:w-52">
              <label className="text-[11px] font-semibold text-slate-400 block">
                Custom Cutoff Time (HH:MM)
              </label>
              <Input
                type="time"
                value={normalizedTime}
                disabled={disabled}
                onChange={(e) => onClosingTimeChange(e.target.value)}
                className="min-h-[44px] bg-slate-900 border-slate-700 text-slate-100 font-mono text-sm"
                aria-label="Custom Cutoff Time"
              />
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed flex-1">
              Use <strong className="text-slate-200">23:59</strong> for standard same-day closing, or{" "}
              <strong className="text-indigo-300">01:00–03:00</strong> for late-night salons operating past midnight.
            </p>
          </div>
        </div>
      )}

      {/* Plain-English Policy Preview */}
      <div className="p-3.5 rounded-xl bg-blue-950/30 border border-blue-500/30 flex items-start gap-2.5 text-xs text-blue-100">
        <ShieldCheck className="h-4 w-4 text-blue-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-300 block">
            Plain-English Policy Preview
          </span>
          <p className="leading-relaxed text-slate-200">{previewText}</p>
        </div>
      </div>
    </div>
  );
}
