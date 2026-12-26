"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { getApiBaseUrl } from "@/lib/api";
import { Smartphone, Save, RefreshCw, KeyRound, AlertTriangle, CheckCircle2 } from "lucide-react";

type AppKey = "consumer" | "business" | "partner";

interface MobileAppConfig {
  app: AppKey;
  displayName: string;
  minVersionCode: number;
  latestVersionCode: number;
  maintenance: boolean;
  maintenanceMessage: string;
  announcement: {
    active: boolean;
    title: string;
    body: string;
    ctaUrl: string | null;
  };
  features: Record<string, boolean>;
  supportPhone: string;
  updatedAt: string;
}

const APP_LABELS: Record<AppKey, string> = {
  consumer: "Consumer App",
  business: "Business App",
  partner: "Partner App",
};

export default function AdminMobileConfigPage() {
  const [activeApp, setActiveApp] = useState<AppKey>("consumer");
  const [configs, setConfigs] = useState<Record<AppKey, MobileAppConfig> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const authHeaders = (): Record<string, string> => {
    const token = typeof window !== "undefined" ? localStorage.getItem("engine_session_token") : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const loadConfigs = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/admin/mobile/config`, {
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (data.success && data.configs) {
        setConfigs(data.configs);
      } else {
        setToast({ type: "err", text: data.message || "Failed to load mobile config." });
      }
    } catch {
      setToast({ type: "err", text: "Network error loading mobile config." });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfigs();
  }, []);

  const current = configs?.[activeApp];

  const updateCurrent = (patch: Partial<MobileAppConfig>) => {
    if (!configs || !current) return;
    setConfigs({ ...configs, [activeApp]: { ...current, ...patch } });
  };

  const saveConfig = async () => {
    if (!current) return;
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/admin/mobile/config/${activeApp}`, {
        method: "PUT",
        headers: authHeaders(),
        credentials: "include",
        body: JSON.stringify({
          displayName: current.displayName,
          minVersionCode: Number(current.minVersionCode) || 1,
          latestVersionCode: Number(current.latestVersionCode) || 1,
          maintenance: current.maintenance,
          maintenanceMessage: current.maintenanceMessage,
          announcement: current.announcement,
          features: current.features,
          supportPhone: current.supportPhone,
        }),
      });
      const data = await res.json();
      if (data.success && data.configs) {
        setConfigs(data.configs);
        setToast({ type: "ok", text: `${APP_LABELS[activeApp]} config saved & live cache refreshed.` });
      } else {
        setToast({ type: "err", text: data.message || "Save failed." });
      }
    } catch {
      setToast({ type: "err", text: "Network error saving config." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-400" />
            Mobile Apps — Remote Config & Flags
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Update banners, maintenance mode, feature toggles & minimum versions without a Play Store release.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/admin/mobile/keys"
            className="px-3 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-sm font-medium flex items-center gap-1.5"
          >
            <KeyRound className="h-4 w-4 text-amber-400" />
            API Keys & Clients
          </Link>
          <button
            type="button"
            onClick={loadConfigs}
            className="px-3 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-sm font-medium flex items-center gap-1.5"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`p-3 rounded-xl border text-sm flex items-center gap-2 ${
            toast.type === "ok"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/10 border-rose-500/30 text-rose-300"
          }`}
        >
          {toast.type === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {toast.text}
        </div>
      )}

      <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
        {(["consumer", "business", "partner"] as AppKey[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveApp(key)}
            className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors ${
              activeApp === key
                ? "bg-blue-600 text-white"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            {APP_LABELS[key]}
          </button>
        ))}
      </div>

      {loading || !current ? (
        <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-slate-400 text-sm">
          Loading mobile configuration...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
            <h2 className="text-sm font-semibold text-white">App Identity & Version Gate</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-slate-400 space-y-1">
                <span>Display Name</span>
                <input
                  value={current.displayName}
                  onChange={(e) => updateCurrent({ displayName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
                />
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>Support Phone</span>
                <input
                  value={current.supportPhone}
                  onChange={(e) => updateCurrent({ supportPhone: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
                />
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>Min Version Code (Force Update)</span>
                <input
                  type="number"
                  min={1}
                  value={current.minVersionCode}
                  onChange={(e) => updateCurrent({ minVersionCode: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
                />
              </label>
              <label className="text-xs text-slate-400 space-y-1">
                <span>Latest Version Code</span>
                <input
                  type="number"
                  min={1}
                  value={current.latestVersionCode}
                  onChange={(e) => updateCurrent({ latestVersionCode: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
                />
              </label>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-3">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-sm text-slate-200 font-medium">Maintenance Mode</span>
                <input
                  type="checkbox"
                  checked={current.maintenance}
                  onChange={(e) => updateCurrent({ maintenance: e.target.checked })}
                  className="h-4 w-4 accent-amber-500"
                />
              </label>
              <input
                value={current.maintenanceMessage}
                onChange={(e) => updateCurrent({ maintenanceMessage: e.target.value })}
                placeholder="Maintenance message shown to app users..."
                className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
              />
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Home Announcement Banner</h2>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={current.announcement.active}
                  onChange={(e) =>
                    updateCurrent({
                      announcement: { ...current.announcement, active: e.target.checked },
                    })
                  }
                  className="h-4 w-4 accent-emerald-500"
                />
                Active
              </label>
            </div>
            <input
              value={current.announcement.title}
              onChange={(e) =>
                updateCurrent({ announcement: { ...current.announcement, title: e.target.value } })
              }
              placeholder="Banner title"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
            />
            <textarea
              rows={2}
              value={current.announcement.body}
              onChange={(e) =>
                updateCurrent({ announcement: { ...current.announcement, body: e.target.value } })
              }
              placeholder="Short message"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
            />
            <input
              value={current.announcement.ctaUrl || ""}
              onChange={(e) =>
                updateCurrent({
                  announcement: { ...current.announcement, ctaUrl: e.target.value || null },
                })
              }
              placeholder="Optional https:// CTA link"
              className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
            />

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Feature Flags</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {Object.entries(current.features).map(([flag, val]) => (
                  <label
                    key={flag}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200 cursor-pointer"
                  >
                    <span className="truncate">{flag}</span>
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={(e) =>
                        updateCurrent({ features: { ...current.features, [flag]: e.target.checked } })
                      }
                      className="h-4 w-4 accent-blue-500"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-2 flex items-center justify-between gap-3">
            <span className="text-xs text-slate-500">
              Public Endpoint: <code>/api/v1/public/app-config?app={activeApp}</code> (cached 60s, auto-invalidated on save)
            </span>
            <button
              type="button"
              onClick={saveConfig}
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold text-sm flex items-center gap-2"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving..." : "Save Config"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
