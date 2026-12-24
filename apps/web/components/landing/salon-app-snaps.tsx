"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { SmartPicture } from "@/components/ui/smart-picture";
import {
  Tv,
  Ticket,
  Armchair,
  Scissors,
  Calendar,
  UserCheck,
  Maximize2,
  ExternalLink,
  Smartphone,
  Monitor,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { SalonBackgroundPattern } from "./salon-vector-art";
import type { SectionProps } from "./types";

interface AppScreenSnap {
  id: string;
  code: string;
  label: string;
  shortLabel: string;
  route: string;
  title: string;
  tagline: string;
  desktopImage: string;
  mobileImage?: string;
  alt: string;
  icon: React.ComponentType<{ className?: string }>;
  highlights: string[];
  deviceHint: string;
}

const APP_SNAPS: AppScreenSnap[] = [
  {
    id: "tv",
    code: "01",
    label: "Live TV Mirror",
    shortLabel: "TV Mirror",
    route: "/s/ramesh-barber/tv",
    title: "Airport Departure Lounge TV",
    tagline:
      "Runs on any Android TV or Firestick via Chrome. Shows Now Serving chairs, masked walk-in queues, live clock, and Door QR.",
    desktopImage: "/landing/snaps/tv-lounge.png",
    alt: "Live TV Mirror screen on /s/ramesh-barber/tv showing Waiting Guests and Next in Line",
    icon: Tv,
    highlights: ["Masked phone numbers (+9198***10)", "Client Web Audio dual-tone chimes"],
    deviceHint: "65″ Smart TV / Firestick",
  },
  {
    id: "queue",
    code: "02",
    label: "Customer Pocket Ticket",
    shortLabel: "Pocket Ticket",
    route: "/s/ramesh-barber/queue",
    title: "Live Web Ticket + Arrival Window",
    tagline:
      "Issued in 1 scan with zero app download. Tracks live people ahead, arrival clock time, vibration chime alerts, and barber switch.",
    desktopImage: "/landing/snaps/queue-live.png",
    mobileImage: "/landing/snaps/queue-mobile.png",
    alt: "Customer Pocket Ticket #101 live screen on /s/ramesh-barber/queue",
    icon: Ticket,
    highlights: ["Offline 3G localStorage resilience", "1-Tap Pause Spot & Add-on Services"],
    deviceHint: "Android Chrome (360px+)",
  },
  {
    id: "station",
    code: "03",
    label: "Stylist Chair Pad",
    shortLabel: "Chair Station",
    route: "/s/ramesh-barber/station",
    title: "Live Active Barber Chair Console",
    tagline:
      "Each stylist operates their own isolated chair pad to summon guests with 1 tap, track elapsed service minutes, add combos, and settle UPI checkout.",
    desktopImage: "/landing/snaps/staff-station.png",
    alt: "Logged-in Stylist Chair Station console showing live chair controls on /s/ramesh-barber/station",
    icon: Armchair,
    highlights: ["Oversized wet-hand touch buttons", "Zero collision across active chairs"],
    deviceHint: "Mirror Tablet / Stylist Phone",
  },
  {
    id: "services",
    code: "04",
    label: "Services Menu",
    shortLabel: "Services",
    route: "/s/ramesh-barber/services",
    title: "Sub-50ms Services & Add-On Rate Card",
    tagline:
      "Filterable service catalog displaying transparent prices and exact chair durations — cached in browser RAM and server memory for instant 3G opens.",
    desktopImage: "/landing/snaps/services-menu.png",
    alt: "Salon full service catalog screen on /s/ramesh-barber/services",
    icon: Scissors,
    highlights: ["60s backend TTL + SWR client cache", "Direct queue & booking CTAs"],
    deviceHint: "Dedicated SEO Storefront",
  },
  {
    id: "book",
    code: "05",
    label: "Advance Slot Booking",
    shortLabel: "Book Slot",
    route: "/s/ramesh-barber/book",
    title: "3-Step Scheduled Appointment Wizard",
    tagline:
      "Lets VIP and wedding clients lock guaranteed chair slots by stylist, date, and dynamic advance deposit policy before arriving.",
    desktopImage: "/landing/snaps/booking-flow.png",
    alt: "3-step Advance Slot Booking stepper and service picker on /s/ramesh-barber/book",
    icon: Calendar,
    highlights: ["Live chair buffer interleaving", "Instant coupon & slot lock"],
    deviceHint: "Mobile & Desktop Booking",
  },
  {
    id: "me",
    code: "06",
    label: "Customer Pass (/me)",
    shortLabel: "Pass /me",
    route: "/me",
    title: "Customer Loyalty Passes & Receipt Vault",
    tagline:
      "Unified personal pass hub showing active salon queue tickets, stamp reward cards, digital receipts, and upcoming slot bookings.",
    desktopImage: "/landing/snaps/customer-me.png",
    alt: "Authenticated Customer Pass dashboard and loyalty cards on /me",
    icon: UserCheck,
    highlights: ["Loyalty stamp tracker & vouchers", "Cross-salon digital receipt archive"],
    deviceHint: "Authenticated Guest Portal",
  },
];

export const SalonAppSnapsShowcase: React.FC<SectionProps> = ({ config }) => {
  const [activeId, setActiveId] = useState<string>("tv");
  const [deviceView, setDeviceView] = useState<"desktop" | "mobile">("desktop");
  const [inspectOpen, setInspectOpen] = useState(false);

  const activeSnap = APP_SNAPS.find((s) => s.id === activeId) ?? APP_SNAPS[0];
  const displayImage =
    deviceView === "mobile" && activeSnap.mobileImage
      ? activeSnap.mobileImage
      : activeSnap.desktopImage;

  return (
    <section
      id="app-snaps"
      className="relative overflow-hidden bg-zinc-950/65 py-16 sm:py-24 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.14} className="absolute inset-0 z-0 pointer-events-none" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 space-y-8">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div className="max-w-2xl">
            <Badge
              variant="outline"
              className="mb-3 px-3.5 py-1 text-xs border-emerald-500/40 text-emerald-300 bg-emerald-500/10 font-mono"
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5" />
              Real Production Screenshots • Live Operational Pages
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Live Service Screens across every corner of{" "}
              <span className="text-amber-400">your salon.</span>
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-300 leading-relaxed">
              Every operational screen running live for{" "}
              <span className="text-white font-semibold">{config.brandName || "SalonView"}</span>: inspect real workspaces across{" "}
              <code className="text-amber-300">/tv</code>, <code className="text-amber-300">/queue</code>,{" "}
              <code className="text-amber-300">/station</code>, <code className="text-amber-300">/services</code>,{" "}
              <code className="text-amber-300">/book</code>, and <code className="text-amber-300">/me</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link href={activeSnap.route}>
              <Button className="min-h-[44px] rounded-xl bg-amber-500 px-5 text-zinc-950 font-black hover:bg-amber-400 shadow-lg shadow-amber-500/15">
                Open Live {activeSnap.label}
                <ExternalLink className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Interactive Screen Switcher + Browser / Android Framed Spotlight */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Screen Selector Tabs (Guaranteed clickable 48px+ touch targets) */}
          <div className="lg:col-span-4 space-y-2">
            {APP_SNAPS.map((snap) => {
              const Icon = snap.icon;
              const isSelected = snap.id === activeId;
              return (
                <button
                  key={snap.id}
                  type="button"
                  onClick={() => {
                    setActiveId(snap.id);
                    if (!snap.mobileImage) setDeviceView("desktop");
                  }}
                  className={`w-full min-h-[56px] rounded-2xl border p-3 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? "border-amber-400 bg-zinc-900/95 shadow-lg shadow-amber-500/10"
                      : "border-zinc-800 bg-zinc-950/80 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? "bg-amber-500/20 border-amber-400/50 text-amber-300"
                          : "bg-zinc-900 border-zinc-800 text-zinc-400"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-white truncate">
                        {snap.label}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate">
                        {snap.route}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-bold shrink-0 ${
                      isSelected
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-zinc-900 text-zinc-500"
                    }`}
                  >
                    {snap.code}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right Framed Live Preview Window */}
          <div className="lg:col-span-8 rounded-3xl border border-zinc-800 bg-zinc-900/80 backdrop-blur-md p-4 sm:p-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="text-xs font-mono font-bold text-emerald-300">
                    {activeSnap.route}
                  </span>
                  <span className="text-xs text-zinc-500">•</span>
                  <span className="text-xs text-zinc-400">{activeSnap.deviceHint}</span>
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-white mt-0.5">
                  {activeSnap.title}
                </h3>
              </div>

              <div className="flex items-center gap-2">
                {activeSnap.mobileImage && (
                  <div className="inline-flex rounded-xl border border-zinc-700 bg-zinc-950 p-1">
                    <button
                      type="button"
                      onClick={() => setDeviceView("desktop")}
                      className={`min-h-[34px] rounded-lg px-2.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        deviceView === "desktop"
                          ? "bg-amber-500 text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Monitor className="h-3.5 w-3.5" />
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeviceView("mobile")}
                      className={`min-h-[34px] rounded-lg px-2.5 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        deviceView === "mobile"
                          ? "bg-amber-500 text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      <Smartphone className="h-3.5 w-3.5" />
                      Mobile
                    </button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setInspectOpen(true)}
                  className="min-h-[38px] rounded-xl border-zinc-700 bg-zinc-950 text-xs font-bold text-amber-300 hover:border-amber-400"
                >
                  <Maximize2 className="mr-1.5 h-3.5 w-3.5" />
                  Inspect Live Screen
                </Button>
              </div>
            </div>

            {/* Browser Window Frame or Sleek Android Phone Frame */}
            <motion.div
              key={`${activeSnap.id}-${deviceView}`}
              initial={{ opacity: 0.78 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.14 }}
              className="relative rounded-2xl border border-zinc-700/80 bg-zinc-950/95 shadow-inner overflow-hidden"
            >
              {/* Browser Top Chrome Header */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2 border-b border-zinc-800/90 bg-zinc-900/90 text-[11px] font-mono text-zinc-400">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                </div>
                <span className="truncate text-zinc-300">salonview.in{activeSnap.route}</span>
                <span className="text-emerald-400 font-bold shrink-0">LIVE</span>
              </div>

              {deviceView === "mobile" && activeSnap.mobileImage ? (
                <div className="py-5 px-4 flex justify-center bg-gradient-to-b from-zinc-900/70 to-zinc-950">
                  <div className="w-full max-w-[270px] rounded-[2rem] border-[4px] border-zinc-700 bg-zinc-950 shadow-2xl overflow-hidden">
                    <div className="h-4 bg-zinc-900 flex items-center justify-center border-b border-zinc-800">
                      <span className="h-1.5 w-12 rounded-full bg-zinc-700" />
                    </div>
                    <SmartPicture
                      src={displayImage}
                      alt={activeSnap.alt}
                      role="catalog"
                      loading="lazy"
                      decoding="async"
                      className="w-full h-auto max-h-[400px] object-cover object-top"
                    />
                  </div>
                </div>
              ) : (
                <SmartPicture
                  src={displayImage}
                  alt={activeSnap.alt}
                  role="catalog"
                  loading="lazy"
                  decoding="async"
                  className="w-full aspect-[16/10] object-cover object-top"
                />
              )}
            </motion.div>

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-zinc-300 leading-relaxed max-w-xl">{activeSnap.tagline}</p>
              <div className="flex flex-wrap gap-2 shrink-0">
                {activeSnap.highlights.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-950 border border-zinc-800 px-2.5 py-1 text-[10px] font-mono text-emerald-300"
                  >
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Full-Screen Gallery Cards Grid (All 6 Live Routes Crisp & Scannable) */}
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2"
          aria-label="All 6 live service screen previews"
        >
          {APP_SNAPS.map((snap) => {
            const isSelected = activeId === snap.id;
            return (
              <button
                key={`gallery-${snap.id}`}
                type="button"
                onClick={() => {
                  setActiveId(snap.id);
                  if (!snap.mobileImage) setDeviceView("desktop");
                }}
                className={`group text-left rounded-2xl border overflow-hidden transition-all cursor-pointer bg-zinc-900/90 ${
                  isSelected
                    ? "border-amber-400 ring-2 ring-amber-400/30 shadow-lg shadow-amber-500/15"
                    : "border-zinc-800 hover:border-amber-500/40"
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-zinc-950">
                  <img
                    src={snap.desktopImage}
                    alt={`${snap.label} preview`}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                  />
                  <span className="absolute top-1.5 left-1.5 rounded bg-zinc-950/90 border border-zinc-700/80 px-1.5 py-0.5 text-[9px] font-mono font-bold text-amber-300">
                    {snap.code}
                  </span>
                </div>
                <div className="p-2.5">
                  <div className="text-xs font-extrabold text-white truncate">{snap.shortLabel}</div>
                  <div className="text-[10px] font-mono text-zinc-400 truncate">{snap.route}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fullscreen Screenshot Inspector Modal */}
      <Dialog open={inspectOpen} onOpenChange={setInspectOpen}>
        <DialogContent className="border-zinc-700 bg-zinc-950 text-zinc-50 max-w-4xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-extrabold text-white">
              {activeSnap.title} ({activeSnap.route})
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-300">
              {activeSnap.tagline}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-3 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
            <img
              src={displayImage}
              alt={activeSnap.alt}
              loading="lazy"
              decoding="async"
              className="w-full max-h-[70vh] object-contain"
            />
          </div>
          <DialogFooter className="mt-4 flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setInspectOpen(false)}
              className="border-zinc-700 text-zinc-200 hover:bg-zinc-900"
            >
              Close
            </Button>
            <Link href={activeSnap.route} onClick={() => setInspectOpen(false)}>
              <Button className="bg-amber-500 text-zinc-950 font-black hover:bg-amber-400">
                Launch {activeSnap.route} Now
                <ExternalLink className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
};
