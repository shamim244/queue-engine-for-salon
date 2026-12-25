"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ExternalLink, Save, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { resolveAuthorizedOwnerSlug } from "@/lib/owner-tenant";
import { api, type Salon } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export interface ToastNotice {
  type: "success" | "error";
  message: string;
}

export function useOwnerSalonData() {
  const searchParams = useSearchParams();
  const { user, salon: authSalon, branches, setSelectedSalon } = useAuth();
  const currentSlug = resolveAuthorizedOwnerSlug(
    user,
    authSalon,
    searchParams.get("salon"),
    branches
  );

  const [salon, setSalon] = useState<Salon | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      setToast({ message, type });
      setTimeout(() => setToast(null), 4000);
    },
    []
  );

  useEffect(() => {
    if (!currentSlug) {
      setLoading(false);
      return;
    }
    let active = true;
    async function load() {
      try {
        setLoading(true);
        const res = await api.salons.get(currentSlug);
        if (active && res?.salon) {
          setSalon(res.salon);
        }
      } catch (err: unknown) {
        if (active) {
          const msg =
            err instanceof Error ? err.message : "Failed to load salon details";
          showToast(msg, "error");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [currentSlug, showToast]);

  const saveSalonPatch = useCallback(
    async (
      patch: Partial<Salon>,
      successMessage = "Settings updated successfully!"
    ): Promise<Salon | null> => {
      if (!salon) return null;
      try {
        setSaving(true);
        const res = await api.salons.update(salon.id, patch);
        if (res?.salon) {
          setSalon(res.salon);
          setSelectedSalon(res.salon);
          showToast(successMessage, "success");
          return res.salon;
        }
        return null;
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : "Failed to save configuration";
        showToast(msg, "error");
        return null;
      } finally {
        setSaving(false);
      }
    },
    [salon, setSelectedSalon, showToast]
  );

  return {
    currentSlug,
    salon,
    setSalon,
    setSelectedSalon,
    loading,
    saving,
    toast,
    setToast,
    showToast,
    saveSalonPatch,
  };
}

interface OwnerStorefrontShellProps {
  currentSlug: string;
  title: string;
  badgeText: string;
  description: React.ReactNode;
  icon: React.ReactNode;
  loading: boolean;
  loadingText?: string;
  saving?: boolean;
  saveLabel?: string;
  onSave?: () => void;
  toast: ToastNotice | null;
  onDismissToast: () => void;
  children: React.ReactNode;
}

export function OwnerStorefrontShell({
  currentSlug,
  title,
  badgeText,
  description,
  icon,
  loading,
  loadingText = "Loading salon configuration...",
  saving = false,
  saveLabel = "Publish Changes",
  onSave,
  toast,
  onDismissToast,
  children,
}: OwnerStorefrontShellProps) {
  if (loading) {
    return (
      <div className="p-8 text-center space-y-4">
        <div className="w-8 h-8 border-4 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-sm text-slate-400">{loadingText}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-16">
      {toast && (
        <div
          role="status"
          className={`p-4 rounded-2xl border flex items-center justify-between shadow-xl transition-all ${
            toast.type === "success"
              ? "bg-emerald-950/90 border-emerald-600/50 text-emerald-200"
              : "bg-rose-950/90 border-rose-600/50 text-rose-200"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {toast.type === "success" ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            ) : (
              <Sparkles className="h-5 w-5 text-rose-400 shrink-0" />
            )}
            <span className="text-sm font-semibold">{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={onDismissToast}
            aria-label="Dismiss notification"
            className="text-xs opacity-70 hover:opacity-100 p-2 rounded transition-opacity"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              {icon}
              <span>{title}</span>
            </h1>
            <Badge
              variant="outline"
              className="border-amber-500/40 text-amber-400 bg-amber-500/10 text-xs"
            >
              {badgeText}
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-1">{description}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/s/${currentSlug}`}
            target="_blank"
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
            <span>View Live Storefront</span>
          </Link>

          {onSave && (
            <Button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="min-h-[44px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black gap-2 shadow-lg shadow-amber-500/20"
            >
              <Save className="h-4 w-4" />
              <span>{saving ? "Saving Changes..." : saveLabel}</span>
            </Button>
          )}
        </div>
      </div>

      {children}
    </div>
  );
}
