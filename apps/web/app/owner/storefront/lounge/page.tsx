"use client";

import React, { Suspense, useEffect, useState } from "react";
import { Save, Sun, Wifi } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  OwnerStorefrontShell,
  useOwnerSalonData,
} from "@/components/owner/storefront/owner-storefront-shell";

function OwnerLoungeSettingsContent() {
  const {
    currentSlug,
    salon,
    loading,
    saving,
    toast,
    setToast,
    saveSalonPatch,
  } = useOwnerSalonData();

  const [wifiSsid, setWifiSsid] = useState("");
  const [wifiPassword, setWifiPassword] = useState("");
  const [enableLoungeWifi, setEnableLoungeWifi] = useState(true);
  const [enableScreenWakeLock, setEnableScreenWakeLock] = useState(true);

  useEffect(() => {
    if (!salon) return;
    setWifiSsid(salon.wifiSsid || "");
    setWifiPassword(salon.wifiPassword || "");
    setEnableLoungeWifi(salon.enableLoungeWifi !== false);
    setEnableScreenWakeLock(salon.enableScreenWakeLock !== false);
  }, [salon]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await saveSalonPatch(
      {
        wifiSsid: wifiSsid.trim(),
        wifiPassword: wifiPassword.trim(),
        enableLoungeWifi,
        enableScreenWakeLock,
      },
      "Lounge Wi-Fi & queue feature controls saved!"
    );
  };

  return (
    <OwnerStorefrontShell
      currentSlug={currentSlug}
      title="Lounge & Wi-Fi Features"
      badgeText="Waiting Lounge"
      description={
        <>
          Configure guest Wi-Fi QR cards and mobile screen wake-lock behavior on{" "}
          <code className="text-amber-300 font-mono">/s/{currentSlug}/queue</code>.
        </>
      }
      icon={<Wifi className="h-6 w-6 text-blue-400" />}
      loading={loading}
      loadingText="Loading lounge settings..."
      saving={saving}
      saveLabel="Save Lounge Controls"
      onSave={() => handleSave()}
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      <form onSubmit={handleSave} className="space-y-6">
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Wifi className="h-5 w-5 text-blue-400" />
              <CardTitle className="text-base text-white">
                Queue &amp; Lounge Feature Controls
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Enable or disable customer-facing utilities on your live queue tracker based on your physical salon setup.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Wifi className="h-4 w-4 text-blue-400" />
                    <span>Lounge Guest Wi-Fi Card</span>
                  </h4>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Display your guest Wi-Fi details on the queue page. Turn OFF if your salon has no Wi-Fi.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEnableLoungeWifi((prev) => !prev)}
                  className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                    enableLoungeWifi
                      ? "bg-emerald-500/15 border-emerald-500/50 text-emerald-300"
                      : "bg-slate-900 border-slate-800 text-slate-500"
                  }`}
                >
                  {enableLoungeWifi ? "Wi-Fi: ENABLED" : "Wi-Fi: DISABLED"}
                </button>
              </div>

              {enableLoungeWifi && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">
                      Wi-Fi Network Name (SSID)
                    </label>
                    <Input
                      value={wifiSsid}
                      onChange={(e) => setWifiSsid(e.target.value)}
                      placeholder="e.g. Ramesh_Salon_Guest"
                      className="bg-slate-900 border-slate-800 text-xs h-11 sm:h-9"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-slate-300">
                      Wi-Fi Password
                    </label>
                    <Input
                      value={wifiPassword}
                      onChange={(e) => setWifiPassword(e.target.value)}
                      placeholder="e.g. Style2026"
                      className="bg-slate-900 border-slate-800 text-xs h-11 sm:h-9"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Sun className="h-4 w-4 text-amber-400" />
                  <span>Customer Screen Wake-Lock</span>
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Allows waiting customers to keep their phone screen awake while watching their live queue position.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEnableScreenWakeLock((prev) => !prev)}
                className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all shrink-0 ${
                  enableScreenWakeLock
                    ? "bg-amber-500/15 border-amber-500/50 text-amber-300"
                    : "bg-slate-900 border-slate-800 text-slate-500"
                }`}
              >
                {enableScreenWakeLock ? "Wake-Lock: ALLOWED" : "Wake-Lock: DISABLED"}
              </button>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={saving}
            className="min-h-[44px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black px-6 rounded-xl shadow-xl shadow-amber-500/20 gap-2"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving Changes..." : "Save Lounge Controls"}</span>
          </Button>
        </div>
      </form>
    </OwnerStorefrontShell>
  );
}

export default function OwnerStorefrontLoungePage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-500">
          Loading Lounge Settings...
        </div>
      }
    >
      <OwnerLoungeSettingsContent />
    </Suspense>
  );
}
