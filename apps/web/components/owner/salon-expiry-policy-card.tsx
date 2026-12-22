"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { Salon, SalonExpiryPolicy } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ExpiryCutoffControls } from "@/components/queue/expiry-rule-controls";
import {
  DEFAULT_CLOSING_TIME,
  DEFAULT_TIMEZONE,
  describeExpiryRule,
  formatClosingTimeLabel,
  getTimezoneDisplayLabel,
  getTimezoneOptions,
  getTimezoneShortName,
  isNightShiftCutoff,
  isValidClosingTime,
  normalizeClosingTime,
  resolveFallbackEffectivePolicy,
  resolveValidTimeZone,
} from "@/components/queue/expiry-policy-helpers";
import {
  Clock,
  Globe,
  RotateCcw,
  Save,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Sliders,
  ShieldCheck,
} from "lucide-react";

interface SalonExpiryPolicyCardProps {
  salon: Salon | null;
  onPolicyUpdated?: (updatedSalon?: Salon, effectivePolicy?: SalonExpiryPolicy) => void;
}

export function SalonExpiryPolicyCard({ salon, onPolicyUpdated }: SalonExpiryPolicyCardProps) {
  const initialEffective = resolveFallbackEffectivePolicy(salon);
  const initialOverride =
    salon?.expiryOverrideEnabled ?? initialEffective.source === "SALON_OVERRIDE";

  const [savedSource, setSavedSource] = useState<"PLATFORM_DEFAULT" | "SALON_OVERRIDE">(
    initialOverride ? "SALON_OVERRIDE" : "PLATFORM_DEFAULT"
  );
  const [mode, setMode] = useState<"PLATFORM_DEFAULT" | "SALON_OVERRIDE">(
    initialOverride ? "SALON_OVERRIDE" : "PLATFORM_DEFAULT"
  );
  const [platformDefaults, setPlatformDefaults] = useState({
    autoExpireEnabled: initialOverride ? true : initialEffective.autoExpireEnabled,
    closingTime: initialOverride ? DEFAULT_CLOSING_TIME : initialEffective.closingTime,
    timezone: initialOverride ? DEFAULT_TIMEZONE : initialEffective.timezone,
  });
  const [overrideTimezone, setOverrideTimezone] = useState<string>(
    resolveValidTimeZone(salon?.timezone || initialEffective.timezone)
  );
  const [overrideClosingTime, setOverrideClosingTime] = useState<string>(
    normalizeClosingTime(salon?.closingTime || initialEffective.closingTime)
  );
  const [overrideAutoExpireEnabled, setOverrideAutoExpireEnabled] = useState<boolean>(
    salon?.autoExpireEnabled ?? initialEffective.autoExpireEnabled
  );
  const [loadingPolicy, setLoadingPolicy] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(
    null
  );

  useEffect(() => {
    if (!salon?.id) return;
    let active = true;

    async function fetchPolicy() {
      setLoadingPolicy(true);
      try {
        const res = await api.salons.getExpiryPolicy(salon!.id);
        if (!active) return;

        const eff = res?.effectivePolicy || res?.effectiveExpiryPolicy;
        if (res?.platformDefaults) {
          setPlatformDefaults({
            autoExpireEnabled: res.platformDefaults.autoExpireEnabled !== false,
            closingTime: normalizeClosingTime(res.platformDefaults.closingTime),
            timezone: resolveValidTimeZone(res.platformDefaults.timezone),
          });
        }

        const isOverride =
          res?.salonOverride?.expiryOverrideEnabled ??
          (eff?.source === "SALON_OVERRIDE");
        const nextSource = isOverride ? "SALON_OVERRIDE" : "PLATFORM_DEFAULT";
        setSavedSource(nextSource);
        setMode(nextSource);

        setOverrideTimezone(
          resolveValidTimeZone(res?.salonOverride?.timezone || eff?.timezone || salon?.timezone)
        );
        setOverrideClosingTime(
          normalizeClosingTime(
            res?.salonOverride?.closingTime || eff?.closingTime || salon?.closingTime
          )
        );
        setOverrideAutoExpireEnabled(
          res?.salonOverride?.autoExpireEnabled ?? eff?.autoExpireEnabled ?? true
        );
      } catch {
        // Fallback smoothly to hydrated salon.effectiveExpiryPolicy
      } finally {
        if (active) setLoadingPolicy(false);
      }
    }

    fetchPolicy();
    return () => {
      active = false;
    };
  }, [salon?.id]);

  if (!salon) return null;

  const activeDisplayedPolicy: SalonExpiryPolicy =
    mode === "SALON_OVERRIDE"
      ? {
          autoExpireEnabled: overrideAutoExpireEnabled,
          closingTime: normalizeClosingTime(overrideClosingTime),
          timezone: resolveValidTimeZone(overrideTimezone),
          source: "SALON_OVERRIDE",
          isNightShiftCutoff: isNightShiftCutoff(overrideClosingTime),
        }
      : {
          autoExpireEnabled: platformDefaults.autoExpireEnabled,
          closingTime: platformDefaults.closingTime,
          timezone: platformDefaults.timezone,
          source: "PLATFORM_DEFAULT",
          isNightShiftCutoff: isNightShiftCutoff(platformDefaults.closingTime),
        };

  const applyServerResponse = (
    res: Awaited<ReturnType<typeof api.salons.updateExpiryPolicy>>,
    nextSource: "PLATFORM_DEFAULT" | "SALON_OVERRIDE",
    successMsg: string
  ) => {
    const eff = res?.effectivePolicy || res?.effectiveExpiryPolicy;
    if (res?.platformDefaults) {
      setPlatformDefaults({
        autoExpireEnabled: res.platformDefaults.autoExpireEnabled !== false,
        closingTime: normalizeClosingTime(res.platformDefaults.closingTime),
        timezone: resolveValidTimeZone(res.platformDefaults.timezone),
      });
    }
    setSavedSource(nextSource);
    setMode(nextSource);
    if (eff) {
      setOverrideTimezone(resolveValidTimeZone(eff.timezone));
      setOverrideClosingTime(normalizeClosingTime(eff.closingTime));
      setOverrideAutoExpireEnabled(eff.autoExpireEnabled !== false);
    }
    const countSuffix =
      typeof res?.updatedActiveTicketsCount === "number" && res.updatedActiveTicketsCount > 0
        ? ` Updated ${res.updatedActiveTicketsCount} active walk-in token${
            res.updatedActiveTicketsCount === 1 ? "" : "s"
          }.`
        : "";
    setFeedback({ type: "success", message: `${successMsg}${countSuffix}` });
    onPolicyUpdated?.(res?.salon, eff);
  };

  const handleUsePlatformDefault = async () => {
    setFeedback(null);
    if (savedSource === "PLATFORM_DEFAULT") {
      setMode("PLATFORM_DEFAULT");
      return;
    }
    setSaving(true);
    try {
      const res = await api.salons.updateExpiryPolicy(salon.id, {
        expiryOverrideEnabled: false,
      });
      applyServerResponse(
        res,
        "PLATFORM_DEFAULT",
        "Switched to Admin Platform Default expiry policy."
      );
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Failed to reset to Admin Platform Default.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSelectCustomOverride = () => {
    setFeedback(null);
    if (mode !== "SALON_OVERRIDE") {
      setMode("SALON_OVERRIDE");
    }
  };

  const handleSaveOverride = async () => {
    setFeedback(null);
    if (overrideAutoExpireEnabled && !isValidClosingTime(overrideClosingTime)) {
      setFeedback({
        type: "error",
        message: "Please enter a valid 24-hour HH:MM cutoff time (e.g. 02:00 or 23:59).",
      });
      return;
    }
    setSaving(true);
    try {
      const cleanTime = normalizeClosingTime(overrideClosingTime);
      const cleanTz = resolveValidTimeZone(overrideTimezone);
      const res = await api.salons.updateExpiryPolicy(salon.id, {
        expiryOverrideEnabled: true,
        timezone: cleanTz,
        closingTime: cleanTime,
        autoExpireEnabled: overrideAutoExpireEnabled,
      });
      applyServerResponse(
        res,
        "SALON_OVERRIDE",
        "Custom salon queue expiry & timezone saved."
      );
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Failed to save custom expiry policy.",
      });
    } finally {
      setSaving(false);
    }
  };

  const isSavedOverride = savedSource === "SALON_OVERRIDE";

  return (
    <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
      <CardHeader className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Clock className="h-5 w-5 text-amber-400 shrink-0" />
              <CardTitle className="text-base text-white">
                Queue Token Expiry &amp; Salon Timezone
              </CardTitle>
              <Badge
                variant={isSavedOverride ? "warning" : "blue"}
                className="text-[11px] font-bold"
              >
                {isSavedOverride ? "Custom Salon Override (Owner)" : "Platform Default (Admin)"}
              </Badge>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Control when walk-in queue tokens expire (including past-midnight Mumbai/Delhi night shifts) and choose your salon&apos;s local IANA timezone.
            </CardDescription>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={saving || loadingPolicy || !isSavedOverride}
            onClick={handleUsePlatformDefault}
            className="min-h-[44px] px-3.5 text-xs font-bold border-slate-700 bg-slate-950/70 text-slate-200 hover:bg-slate-800 gap-1.5 shrink-0 disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset to Admin Default</span>
          </Button>
        </div>

        {/* Non-blocking status feedback */}
        {feedback && (
          <div
            role="status"
            className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 text-xs font-semibold ${
              feedback.type === "success"
                ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-200"
                : "bg-rose-950/70 border-rose-500/40 text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-white -my-2 -mr-2"
              aria-label="Dismiss policy notice"
            >
              ✕
            </button>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-5">
        {/* Segmented Control: Platform Default vs Custom Salon Override */}
        <div
          role="group"
          aria-label="Queue expiry policy mode"
          className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1.5 rounded-2xl bg-slate-950 border border-slate-800"
        >
          <button
            type="button"
            disabled={saving}
            aria-pressed={mode === "PLATFORM_DEFAULT"}
            onClick={handleUsePlatformDefault}
            className={`min-h-[44px] px-4 py-2.5 rounded-xl text-left border transition-all flex items-center justify-between gap-2 ${
              mode === "PLATFORM_DEFAULT"
                ? "bg-blue-600/20 border-blue-500/60 text-white shadow-md"
                : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
            }`}
          >
            <div>
              <span className="text-xs font-bold block">Use Admin Platform Default</span>
              <span className="text-[11px] text-slate-400 block">
                {platformDefaults.autoExpireEnabled
                  ? `${formatClosingTimeLabel(platformDefaults.closingTime)} ${getTimezoneShortName(
                      platformDefaults.timezone
                    )}`
                  : "Auto-Expire Off"}{" "}
                · Managed by Platform
              </span>
            </div>
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${
                mode === "PLATFORM_DEFAULT" ? "text-blue-400" : "text-slate-600"
              }`}
            />
          </button>

          <button
            type="button"
            disabled={saving}
            aria-pressed={mode === "SALON_OVERRIDE"}
            onClick={handleSelectCustomOverride}
            className={`min-h-[44px] px-4 py-2.5 rounded-xl text-left border transition-all flex items-center justify-between gap-2 ${
              mode === "SALON_OVERRIDE"
                ? "bg-amber-500/15 border-amber-500/60 text-white shadow-md"
                : "bg-transparent border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
            }`}
          >
            <div>
              <span className="text-xs font-bold block">
                Custom Salon Override (e.g. Mumbai/Delhi Night Shift)
              </span>
              <span className="text-[11px] text-slate-400 block">
                Set custom cutoff time &amp; local branch timezone
              </span>
            </div>
            <Sliders
              className={`h-4 w-4 shrink-0 ${
                mode === "SALON_OVERRIDE" ? "text-amber-400" : "text-slate-600"
              }`}
            />
          </button>
        </div>

        {/* Mode 1: Platform Default Read-Only Summary */}
        {mode === "PLATFORM_DEFAULT" ? (
          <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-300">
                <Globe className="h-4 w-4 text-blue-400 shrink-0" />
                <span>
                  Timezone:{" "}
                  <strong className="text-white">
                    {getTimezoneDisplayLabel(platformDefaults.timezone)}
                  </strong>
                </span>
              </div>
              <Badge variant="outline" className="text-[11px] border-blue-500/40 text-blue-300">
                {platformDefaults.autoExpireEnabled
                  ? `Cutoff: ${formatClosingTimeLabel(platformDefaults.closingTime)} ${getTimezoneShortName(
                      platformDefaults.timezone
                    )}`
                  : "Auto-Expire Disabled"}
              </Badge>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {describeExpiryRule(activeDisplayedPolicy)}
            </p>
          </div>
        ) : (
          /* Mode 2: Custom Salon Override Controls */
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-2">
              <label
                htmlFor={`salon-timezone-${salon.id}`}
                className="text-xs font-bold text-slate-200 flex items-center gap-1.5"
              >
                <Globe className="h-3.5 w-3.5 text-emerald-400" />
                <span>Salon Local Timezone (IANA)</span>
              </label>
              <select
                id={`salon-timezone-${salon.id}`}
                value={overrideTimezone}
                disabled={saving}
                onChange={(e) => setOverrideTimezone(e.target.value)}
                className="w-full min-h-[44px] h-11 px-3 rounded-xl bg-slate-900 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              >
                {getTimezoneOptions(overrideTimezone).map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400">
                Defaults to India (IST +05:30). Select an international zone when expanding to UAE, Singapore, UK, US, or Australia.
              </p>
            </div>

            <ExpiryCutoffControls
              autoExpireEnabled={overrideAutoExpireEnabled}
              onAutoExpireChange={setOverrideAutoExpireEnabled}
              closingTime={overrideClosingTime}
              onClosingTimeChange={setOverrideClosingTime}
              timezone={overrideTimezone}
              disabled={saving}
            />

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-slate-400">
                {savedSource === "PLATFORM_DEFAULT"
                  ? "Unsaved draft — tap Save to activate your Custom Salon Override."
                  : "Active override updates walk-in token expiry timestamps right away."}
              </span>
              <Button
                type="button"
                disabled={saving}
                onClick={handleSaveOverride}
                className="min-h-[44px] px-5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs rounded-xl gap-2 shadow-lg shadow-amber-500/20 shrink-0"
              >
                {saving ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                <span>{saving ? "Saving Policy..." : "Save Custom Expiry Policy"}</span>
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
