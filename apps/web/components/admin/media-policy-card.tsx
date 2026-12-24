"use client";

import React, { useEffect, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { api, type MediaDeliveryPolicy } from "@/lib/api";
import { DEFAULT_MEDIA_POLICY, setLocalMediaPolicy } from "@/lib/media-policy";
import { Image as ImageIcon, ShieldCheck, Trash2, CheckCircle2, AlertTriangle, Loader2, Save } from "lucide-react";

function PolicyToggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
        checked ? "border-emerald-500 bg-emerald-500" : "border-slate-700 bg-slate-800"
      }`}
    >
      <span
        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}

export function MediaPolicyCard() {
  const [policy, setPolicy] = useState<MediaDeliveryPolicy>(DEFAULT_MEDIA_POLICY);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.admin
      .getSettings()
      .then((res) => {
        if (!active) return;
        const m = (res as any)?.media || (res as any)?.settings?.media;
        if (m) {
          const merged = { ...DEFAULT_MEDIA_POLICY, ...m };
          setPolicy(merged);
          setLocalMediaPolicy(merged);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const clamped: MediaDeliveryPolicy = {
        enableAvifDelivery: policy.enableAvifDelivery,
        enableWebpDelivery: policy.enableWebpDelivery,
        enableJxlCatalog: policy.enableJxlCatalog,
        clientPrecompressUploads: policy.clientPrecompressUploads,
        avifQuality: Math.min(80, Math.max(35, Number(policy.avifQuality) || 54)),
        webpQuality: Math.min(95, Math.max(50, Number(policy.webpQuality) || 82)),
      };
      await api.admin.updateSettings({ media: clamped });
      setPolicy(clamped);
      setLocalMediaPolicy(clamped);
      setStatusMessage("Media format policy updated and propagated across live routes.");
    } catch (err: any) {
      setErrorMessage(err?.message || "Failed to update media format policy.");
    } finally {
      setSaving(false);
    }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await api.admin.cleanupMediaTemp(15);
      const kb = ((res.reclaimedBytes || 0) / 1024).toFixed(1);
      setStatusMessage(`Temp sweep complete: removed ${res.removedTempFiles} stale temp file(s) (${kb} KB reclaimed).`);
    } catch (err: any) {
      setErrorMessage(err?.message || "Media temp cleanup failed.");
    } finally {
      setCleaning(false);
    }
  };

  return (
    <Card className="border-slate-800 bg-slate-900/60">
      <CardHeader className="pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-lg font-bold text-white flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-emerald-400" />
              <span>Image Format &amp; Upload Pipeline Controls</span>
            </CardTitle>
            <CardDescription className="text-slate-400 text-xs mt-1">
              Manage runtime delivery tiers (<strong>AVIF &rarr; WebP &rarr; JPG/PNG</strong> + <strong>JXL</strong> for catalogs) and zero-raw-waste transcoding.
            </CardDescription>
          </div>
          <Badge variant="outline" className="w-fit border-emerald-500/40 text-emerald-300 bg-emerald-500/10 text-[11px]">
            Zero Raw Upload Bloat
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading ? (
          <div className="text-xs text-slate-400 flex items-center gap-2 py-4">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>Loading media delivery policy...</span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* AVIF Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-800 bg-slate-950/70">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">AVIF Priority Delivery</span>
                    <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-300">Critical Tier</Badge>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Smallest payload (-68%). Turn OFF instantly if any client decoder issue occurs.
                  </p>
                </div>
                <PolicyToggle
                  checked={policy.enableAvifDelivery}
                  onChange={(checked) => setPolicy((p) => ({ ...p, enableAvifDelivery: checked }))}
                  label="Toggle AVIF Delivery"
                />
              </div>

              {/* WebP Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-800 bg-slate-950/70">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">WebP Stable Delivery</span>
                    <Badge variant="outline" className="text-[10px] border-emerald-500/40 text-emerald-300">Android + Flutter</Badge>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Universal mobile-safe tier with hardware decoding across Android &amp; Flutter.
                  </p>
                </div>
                <PolicyToggle
                  checked={policy.enableWebpDelivery}
                  onChange={(checked) => setPolicy((p) => ({ ...p, enableWebpDelivery: checked }))}
                  label="Toggle WebP Delivery"
                />
              </div>

              {/* JXL Catalog Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-800 bg-slate-950/70">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-white">JPEG XL (Catalog Showcase Only)</span>
                    <Badge variant="outline" className="text-[10px] border-sky-500/40 text-sky-300">Catalog Only</Badge>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Enables progressive <code>.jxl</code> strictly on catalog &amp; product showcases.
                  </p>
                </div>
                <PolicyToggle
                  checked={policy.enableJxlCatalog}
                  onChange={(checked) => setPolicy((p) => ({ ...p, enableJxlCatalog: checked }))}
                  label="Toggle JPEG XL Catalog Delivery"
                />
              </div>

              {/* Client-side Pre-Compression Toggle */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-800 bg-slate-950/70">
                <div>
                  <div className="text-sm font-semibold text-white">Client-Side Upload Pre-Compression</div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Shrinks consumer PNG/JPEG photos to WebP on user device before uploading over 3G/4G.
                  </p>
                </div>
                <PolicyToggle
                  checked={policy.clientPrecompressUploads}
                  onChange={(checked) => setPolicy((p) => ({ ...p, clientPrecompressUploads: checked }))}
                  label="Toggle Client Pre-Compression"
                />
              </div>
            </div>

            {/* Quality Tuning */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">AVIF Transcode Quality (35–80)</label>
                <Input
                  type="number"
                  min={35}
                  max={80}
                  value={policy.avifQuality}
                  onChange={(e) => setPolicy((p) => ({ ...p, avifQuality: Number(e.target.value) }))}
                  className="bg-slate-950 border-slate-800 text-white font-mono"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300 block">WebP Transcode Quality (50–95)</label>
                <Input
                  type="number"
                  min={50}
                  max={95}
                  value={policy.webpQuality}
                  onChange={(e) => setPolicy((p) => ({ ...p, webpQuality: Number(e.target.value) }))}
                  className="bg-slate-950 border-slate-800 text-white font-mono"
                />
              </div>
            </div>

            {statusMessage && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{statusMessage}</span>
              </div>
            )}
            {errorMessage && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                <span>Fallback Guarantee: JPG / PNG baseline remains active even if AVIF &amp; WebP are disabled.</span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCleanup}
                  disabled={cleaning || saving}
                  className="border-slate-700 text-slate-200 hover:bg-slate-800"
                >
                  {cleaning ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5 mr-1.5" />}
                  Sweep Temp Uploads
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSave}
                  disabled={saving || cleaning}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                  Save Image Policy
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
