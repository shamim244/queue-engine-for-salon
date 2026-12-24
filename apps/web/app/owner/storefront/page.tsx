"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Clock,
  ExternalLink,
  Eye,
  MapPin,
  Megaphone,
  MessageCircle,
  Phone,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Store,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  OwnerStorefrontShell,
  useOwnerSalonData,
} from "@/components/owner/storefront/owner-storefront-shell";

const STANDARD_AMENITIES = [
  "Air Conditioned",
  "High-Speed Wi-Fi",
  "Complimentary Chai",
  "Artisan Coffee & Tea",
  "UPI & Cards Accepted",
  "100% Sanitized Tools",
  "Kids & Family Friendly",
  "Parking Available",
  "Valet Parking",
  "Comfortable Waiting Lounge",
  "Premium Grooming Products",
  "Private VIP Suites",
];

function OwnerBrandStorefrontContent() {
  const {
    currentSlug,
    salon,
    loading,
    saving,
    toast,
    setToast,
    saveSalonPatch,
  } = useOwnerSalonData();

  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [about, setAbout] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const [announcementActive, setAnnouncementActive] = useState(false);
  const [amenities, setAmenities] = useState<string[]>([]);
  const [customAmenity, setCustomAmenity] = useState("");

  useEffect(() => {
    if (!salon) return;
    setName(salon.name || "");
    setTagline(salon.tagline || "");
    setAbout(salon.about || "");
    setAnnouncement(salon.announcement || "");
    setAnnouncementActive(Boolean(salon.announcementActive));
    setAmenities(
      salon.amenities && salon.amenities.length > 0
        ? salon.amenities
        : [
            "Air Conditioned",
            "High-Speed Wi-Fi",
            "Complimentary Chai",
            "UPI & Cards Accepted",
            "100% Sanitized Tools",
          ]
    );
  }, [salon]);

  const toggleAmenity = (item: string) => {
    setAmenities((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  };

  const handleAddCustomAmenity = () => {
    const trimmed = customAmenity.trim();
    if (trimmed && !amenities.includes(trimmed)) {
      setAmenities((prev) => [...prev, trimmed]);
      setCustomAmenity("");
    }
  };

  const handleRemoveAmenity = (item: string) => {
    setAmenities((prev) => prev.filter((a) => a !== item));
  };

  const handleSaveStorefront = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await saveSalonPatch(
      {
        name: name.trim(),
        tagline: tagline.trim(),
        about: about.trim(),
        announcement: announcement.trim(),
        announcementActive,
        amenities,
      },
      "Brand & landing page storefront updated!"
    );
  };

  const liveStorefrontUrl = `/s/${currentSlug}`;

  return (
    <OwnerStorefrontShell
      currentSlug={currentSlug}
      title="Brand & Landing Storefront"
      badgeText="Public Brand Presence"
      description={
        <>
          Customize your public homepage headline, story, announcements, and amenities on{" "}
          <code className="text-amber-300 font-mono">/s/{currentSlug}</code>.
        </>
      }
      icon={<Store className="h-6 w-6 text-amber-400" />}
      loading={loading}
      loadingText="Loading storefront brand settings..."
      saving={saving}
      saveLabel="Publish Brand Changes"
      onSave={() => handleSaveStorefront()}
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      <form onSubmit={handleSaveStorefront} className="space-y-6">
        {/* Live Preview Summary */}
        <Card className="border border-amber-500/30 bg-gradient-to-br from-slate-900 via-slate-900 to-amber-950/20 shadow-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
                <Eye className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <span>Interactive Live Preview</span>
                  <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                    Real-Time Mirror
                  </span>
                </h2>
                <p className="text-[11px] text-slate-400">
                  Visualizing how customers see your storefront on{" "}
                  <code className="text-amber-300 font-mono">/s/{currentSlug}</code>
                </p>
              </div>
            </div>
            <Link
              href={liveStorefrontUrl}
              target="_blank"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
            >
              <ExternalLink className="h-3 w-3 text-blue-400" />
              <span>Open in Tab</span>
            </Link>
          </div>

          <div className="p-4 sm:p-6 space-y-4">
            {announcementActive && announcement && (
              <div className="p-3 rounded-xl bg-gradient-to-r from-amber-500/20 via-amber-500/10 to-transparent border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2.5">
                <Megaphone className="h-4 w-4 text-amber-400 shrink-0" />
                <span className="font-medium truncate">{announcement}</span>
              </div>
            )}

            <div className="rounded-2xl bg-slate-950/70 border border-slate-800 p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="warning" className="text-[10px] px-2 py-0.5">
                    ⭐ 4.9 RATED SALON
                  </Badge>
                  <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Accepting Walk-ins
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-black text-white truncate">
                  {name || "Your Salon Name"}
                </h3>
                <p className="text-xs sm:text-sm text-amber-300/90 font-medium truncate">
                  {tagline || "Authentic Grooming, Haircut & Luxury Spa"}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-400">
                  {salon?.address && (
                    <span className="flex items-center gap-1 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                      <MapPin className="h-3 w-3 text-amber-400" />
                      <span className="truncate max-w-[180px]">{salon.address}</span>
                    </span>
                  )}
                  {salon?.operatingHours && (
                    <span className="flex items-center gap-1 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                      <Clock className="h-3 w-3 text-blue-400" />
                      <span>{salon.operatingHours.split("|")[0]}</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap md:flex-col gap-2 shrink-0">
                {salon?.phone && (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" />
                    <span>Call {salon.phone}</span>
                  </div>
                )}
                {salon?.whatsappPhone && (
                  <div className="px-3 py-1.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-semibold flex items-center gap-1.5">
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>WhatsApp Chat</span>
                  </div>
                )}
                {salon?.googleMapsUrl && (
                  <div className="px-3 py-1.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-400 text-xs font-semibold flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>Map Directions</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </Card>

        {/* Top Announcement Banner */}
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-amber-400" />
                <CardTitle className="text-base text-white">
                  Top Announcement Banner
                </CardTitle>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-300">
                <input
                  type="checkbox"
                  checked={announcementActive}
                  onChange={(e) => setAnnouncementActive(e.target.checked)}
                  className="rounded border-slate-700 bg-slate-800 text-amber-500 focus:ring-amber-500 w-4 h-4 cursor-pointer"
                />
                <span>Show on Landing Page</span>
              </label>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Display a promotion banner across the top of your salon&apos;s digital storefront.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              value={announcement}
              onChange={(e) => setAnnouncement(e.target.value)}
              placeholder="e.g. 🎉 Festive Offer: Free hot towel beard steam with any haircut combo this week!"
              className="bg-slate-950 border-slate-800"
            />
            {announcementActive && announcement && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  <strong>Preview:</strong> {announcement}
                </span>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Brand Identity & Tagline */}
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-400" />
              <CardTitle className="text-base text-white">
                Brand Identity &amp; Tagline
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-slate-400">
              The headline and value proposition shown in the storefront hero section.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300">
                  Salon Business Name <span className="text-rose-400">*</span>
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ramesh Traditional Barber"
                  className="bg-slate-950 border-slate-800"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300">
                  Tagline / Brand Punchline
                </label>
                <Input
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="e.g. Authentic Traditional Barbering & Grooming Excellence"
                  className="bg-slate-950 border-slate-800"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* About Us & Salon Story */}
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <CardTitle className="text-base text-white">
                About Us &amp; Salon Story
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Share your craftsmanship, cleanliness standards, and salon story with visitors.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <textarea
              rows={4}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="e.g. Serving the community with hygienic tools and master craftsmanship..."
              className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/50 resize-y"
            />
          </CardContent>
        </Card>

        {/* Salon Amenities & Reassurances */}
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-amber-400" />
              <CardTitle className="text-base text-white">
                Salon Amenities &amp; Reassurances
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Select or add comfort features to showcase on your landing page.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {STANDARD_AMENITIES.map((item) => {
                const selected = amenities.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleAmenity(item)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                      selected
                        ? "bg-amber-500/15 border-amber-500/60 text-amber-300 shadow-sm"
                        : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5 text-amber-400" />}
                    <span>{item}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-slate-800 flex items-center gap-2">
              <Input
                value={customAmenity}
                onChange={(e) => setCustomAmenity(e.target.value)}
                placeholder="Add custom amenity (e.g. Free Head Massage with Bleach)"
                className="bg-slate-950 border-slate-800 text-xs"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddCustomAmenity();
                  }
                }}
              />
              <Button
                type="button"
                onClick={handleAddCustomAmenity}
                variant="outline"
                className="border-slate-700 shrink-0 gap-1 text-xs min-h-[40px]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add</span>
              </Button>
            </div>

            <div className="space-y-1.5 pt-1">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                Currently Selected ({amenities.length}):
              </span>
              <div className="flex flex-wrap gap-1.5">
                {amenities.map((item) => (
                  <Badge
                    key={item}
                    variant="outline"
                    className="border-slate-700 bg-slate-900 text-slate-300 text-xs py-1 px-2.5 flex items-center gap-1.5"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveAmenity(item)}
                      className="text-slate-500 hover:text-rose-400 transition-colors"
                    >
                      ✕
                    </button>
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-end gap-3 pt-2">
          <Link
            href={liveStorefrontUrl}
            target="_blank"
            className="min-h-[44px] inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
            <span>Preview Public Storefront</span>
          </Link>

          <Button
            type="submit"
            disabled={saving}
            className="min-h-[44px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black px-6 py-2.5 rounded-xl shadow-xl shadow-amber-500/20 gap-2"
          >
            <Save className="h-4 w-4" />
            <span>
              {saving ? "Publishing Changes..." : "Publish Brand Changes"}
            </span>
          </Button>
        </div>
      </form>
    </OwnerStorefrontShell>
  );
}

export default function OwnerStorefrontPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-500">
          Loading Storefront Configuration...
        </div>
      }
    >
      <OwnerBrandStorefrontContent />
    </Suspense>
  );
}
