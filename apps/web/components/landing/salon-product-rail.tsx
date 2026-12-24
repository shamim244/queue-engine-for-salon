"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { SmartPicture } from "@/components/ui/smart-picture";
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Eye,
  Armchair,
  Smartphone,
  QrCode,
  Tv,
  IndianRupee,
  ExternalLink,
  GripHorizontal,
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

interface HardwareItem {
  id: string;
  tag: string;
  zone: string;
  title: string;
  description: string;
  image: string;
  alt: string;
  icon: React.ComponentType<{ className?: string }>;
  specs: string[];
  roiStat: string;
  routeHref: string;
  routeLabel: string;
}

const HARDWARE_ITEMS: HardwareItem[] = [
  {
    id: "chair-bay",
    tag: "Stylist Hardware",
    zone: "STATION BAY",
    title: "Hydraulic Chair Bay",
    description:
      "Every physical styling chair runs an isolated client-side service timer from anchor timestamp without polling your server every second.",
    image: "/landing/hero_salon_station_2_5d.jpg",
    alt: "Hydraulic Chair Bay inside live Indian barber station",
    icon: Armchair,
    specs: ["Live Elapsed Timer", "Zero Idle Bay Gaps"],
    roiStat: "+35% Daily Chair Output",
    routeHref: "/s/ramesh-barber/station",
    routeLabel: "Inspect Chair Station",
  },
  {
    id: "mirror-touchpad",
    tag: "Mirror Display",
    zone: "MIRROR ZONE",
    title: "Mirror Stylist Touchpad",
    description:
      "Oversized 48px touch controls let wet or glove-wearing barbers tap 'Call Next' and fire a dual-tone Web Audio chime straight from Chrome.",
    image: "/landing/barber_station_mirror_touchpad.jpg",
    alt: "Mirror Stylist Touchpad showing active queue controls",
    icon: Smartphone,
    specs: ["PIN-Protected Access", "Client AudioContext Chime"],
    roiStat: "Zero Wash-Hand Friction",
    routeHref: "/s/ramesh-barber/station",
    routeLabel: "Try Touchpad Demo",
  },
  {
    id: "door-qr-stand",
    tag: "Entrance Counter",
    zone: "WALK-IN ENTRY",
    title: "Acrylic Door QR Stand",
    description:
      "Zero app installs. Guests scan with default camera, choose hair or beard service in 8 seconds, and receive a cached offline web ticket.",
    image: "/landing/salon_operational_pipeline_isometric.jpg",
    alt: "Acrylic Door QR Stand at salon entrance reception",
    icon: QrCode,
    specs: ["Instant Mobile Check-In", "Offline Token Cache (3G)"],
    roiStat: "92% Walkout Capture",
    routeHref: "/s/ramesh-barber/queue",
    routeLabel: "Try Door QR Queue",
  },
  {
    id: "lounge-tv",
    tag: "Waiting Area",
    zone: "LOUNGE DISPLAY",
    title: "Waiting Lounge 65″ OLED Departure TV",
    description:
      "Turns any smart TV or Firestick into an airport departure board that keeps waiting customers calm while masking phone numbers.",
    image: "/landing/salon_lounge_departure_tv.jpg",
    alt: "Waiting Lounge 65 inch OLED Departure TV board",
    icon: Tv,
    specs: ["Real-Time 4-Chair Status Display", "Customer Phone Privacy Masking"],
    roiStat: "Cuts Desk Inquiries 100%",
    routeHref: "/s/ramesh-barber/tv",
    routeLabel: "Open Live /tv View",
  },
  {
    id: "upi-counter",
    tag: "Billing Desk",
    zone: "BILLING STATION",
    title: "0% Fee NPCI Soundbox Counter",
    description:
      "Acrylic billing stand rendering dynamic exact-amount UPI QR codes straight onto browser canvas — payments settle 100% directly into your bank.",
    image: "/landing/salon_counter_upi_stand.jpg",
    alt: "0% Fee NPCI Soundbox Counter UPI QR payment desk",
    icon: IndianRupee,
    specs: ["Dynamic Exact-Amount UPI QR", "Zero Commission / Escrow"],
    roiStat: "₹0 Payment Gateway Fees",
    routeHref: "/s/ramesh-barber/services",
    routeLabel: "Explore Live Services",
  },
];

export const SalonProductRail: React.FC<SectionProps> = ({ config }) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [selectedItem, setSelectedItem] = useState<HardwareItem | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const slideRailBy = (direction: -1 | 1) => {
    const el = scrollContainerRef.current;
    const nextIdx = Math.max(0, Math.min(HARDWARE_ITEMS.length - 1, activeIndex + direction));
    setActiveIndex(nextIdx);
    if (el) {
      el.scrollBy({
        left: direction * 355,
        behavior: "smooth",
      });
    }
  };

  return (
    <section
      id="hardware-rail"
      className="relative overflow-hidden bg-zinc-950/60 py-16 sm:py-24 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.14} className="absolute inset-0 z-0 pointer-events-none" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header + Tactile Rail Controls */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <Badge
              variant="outline"
              className="mb-3 px-3.5 py-1 text-xs border-amber-500/40 text-amber-300 bg-amber-500/10 font-mono"
            >
              Interactive Rail Gallery • 1D Tactile Salon Track
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Salon Hardware &amp; Station Rail
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-300 leading-relaxed">
              Slide across every suspended salon module powering{" "}
              <span className="text-white font-semibold">{config.brandName || "SalonView"}</span>. No proprietary kiosks needed — everything mounts onto your existing Android tablets, phones, and Firestick TVs.
            </p>
          </div>

          <div className="flex items-center gap-3 self-start lg:self-auto">
            <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-zinc-400 mr-1">
              <GripHorizontal className="h-4 w-4 text-amber-400" />
              Drag track or use arrows
            </span>
            <Button
              type="button"
              variant="outline"
              onClick={() => slideRailBy(-1)}
              aria-label="Slide Rail Left"
              className="min-h-[44px] rounded-xl border-zinc-700 bg-zinc-900/90 px-3.5 text-zinc-100 hover:border-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4 mr-1" />
              <span className="text-xs font-bold">Slide Rail Left</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => slideRailBy(1)}
              aria-label="Slide Rail Right"
              className="min-h-[44px] rounded-xl border-zinc-700 bg-zinc-900/90 px-3.5 text-zinc-100 hover:border-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <span className="text-xs font-bold">Slide Rail Right</span>
              <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </div>

        {/* Continuous Brushed Brass & Aluminum Overhead Track Bar */}
        <div className="relative pt-5">
          <div className="relative h-3 w-full rounded-full bg-gradient-to-r from-zinc-800 via-amber-500/45 to-zinc-800 border border-zinc-700/80 shadow-inner mb-6">
            <div className="absolute inset-x-0 top-0.5 h-px bg-white/25" />
          </div>

          {/* 1D Horizontal Sliding Gallery Track */}
          <div
            ref={scrollContainerRef}
            data-rail-track="true"
            className="flex gap-6 overflow-x-auto pb-8 pt-2 snap-x snap-mandatory cursor-grab active:cursor-grabbing scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent"
            style={{ perspective: "1100px" }}
          >
            {HARDWARE_ITEMS.map((item, idx) => {
              const Icon = item.icon;
              const isFocused = activeIndex === idx;

              return (
                <motion.div
                  key={item.id}
                  whileHover={{
                    y: -8,
                    rotateZ: idx % 2 === 0 ? -0.9 : 0.9,
                    scale: 1.015,
                  }}
                  whileTap={{ scale: 0.985 }}
                  transition={{ type: "spring", stiffness: 280, damping: 22 }}
                  onClick={() => {
                    setActiveIndex(idx);
                    setSelectedItem(item);
                  }}
                  className={`snap-start min-w-[295px] sm:min-w-[345px] max-w-[360px] rounded-[2.2rem] bg-gradient-to-b from-zinc-900/95 via-zinc-950 to-zinc-950 border-2 transition-colors cursor-pointer flex flex-col justify-between shadow-2xl relative shrink-0 ${
                    isFocused
                      ? "border-amber-400/60 shadow-amber-500/10"
                      : "border-zinc-800 hover:border-amber-500/40"
                  }`}
                >
                  {/* Overhead Hanging Rail Clasp Bracket */}
                  <div
                    data-rail-bracket="true"
                    className="absolute -top-4 left-1/2 -translate-x-1/2 w-8 h-6 border-2 border-amber-400/80 bg-zinc-950 rounded-b-xl shadow-md z-20 flex items-center justify-center pointer-events-none"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                  </div>

                  <div>
                    <div className="relative aspect-[16/10] w-full overflow-hidden rounded-t-[2.05rem] bg-zinc-950">
                      <SmartPicture
                        src={item.image}
                        alt={item.alt}
                        role="catalog"
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/20 to-transparent pointer-events-none" />

                      <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold bg-zinc-950/90 text-amber-300 border-amber-500/40 font-mono backdrop-blur-md">
                          <Icon className="h-3 w-3" />
                          {item.tag}
                        </span>
                        <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 backdrop-blur-md">
                          Ready
                        </span>
                      </div>
                    </div>

                    <div className="p-5 sm:p-6">
                      <span className="text-[11px] font-mono text-zinc-400 uppercase tracking-wider">
                        {item.zone}
                      </span>
                      <h3 className="text-lg font-extrabold text-white mt-0.5">{item.title}</h3>
                      <p className="text-xs text-zinc-300 mt-2 leading-relaxed">{item.description}</p>

                      <div className="mt-4 pt-4 border-t border-zinc-800/80 space-y-2 text-xs font-mono">
                        {item.specs.map((spec) => (
                          <div key={spec} className="flex items-center gap-2 text-zinc-300">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            <span className="truncate">{spec}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="p-5 pt-0">
                    <div className="p-3 rounded-xl bg-zinc-950/90 border border-zinc-800 flex items-center justify-between text-xs gap-2">
                      <span className="text-emerald-400 font-bold font-mono truncate">
                        {item.roiStat}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 border border-amber-500/35 px-2.5 py-1 text-[10px] font-bold text-amber-300 shrink-0">
                        <Eye className="h-3 w-3" />
                        Lift &amp; Inspect
                      </span>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Hardware Detail Inspection Modal */}
      <Dialog
        open={selectedItem !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedItem(null);
        }}
      >
        <DialogContent className="border-zinc-700 bg-zinc-950 text-zinc-50 max-w-xl">
          {selectedItem && (
            <>
              <DialogHeader>
                <div className="flex items-center gap-2 text-xs font-mono text-amber-400 uppercase tracking-wider mb-1">
                  <selectedItem.icon className="h-4 w-4" />
                  <span>{selectedItem.zone} • {selectedItem.tag}</span>
                </div>
                <DialogTitle className="text-xl font-extrabold text-white">
                  {selectedItem.title}
                </DialogTitle>
                <DialogDescription className="text-zinc-300 text-sm pt-1">
                  {selectedItem.description}
                </DialogDescription>
              </DialogHeader>

              <div className="mt-4 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900">
                <SmartPicture
                  src={selectedItem.image}
                  alt={selectedItem.alt}
                  role="catalog"
                  loading="lazy"
                  decoding="async"
                  className="w-full aspect-[16/9] object-cover"
                />
              </div>

              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {selectedItem.specs.map((spec) => (
                  <div
                    key={spec}
                    className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs font-mono text-zinc-200"
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    <span>{spec}</span>
                  </div>
                ))}
              </div>

              <DialogFooter className="mt-5 flex flex-col sm:flex-row gap-2 sm:justify-between sm:items-center">
                <span className="text-xs font-mono font-bold text-emerald-400">
                  Impact: {selectedItem.roiStat}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedItem(null)}
                    className="min-h-[42px] border-zinc-700 text-zinc-200 hover:bg-zinc-900"
                  >
                    Close
                  </Button>
                  <Link href={selectedItem.routeHref} onClick={() => setSelectedItem(null)}>
                    <Button className="min-h-[42px] bg-amber-500 text-zinc-950 font-black hover:bg-amber-400">
                      {selectedItem.routeLabel}
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </Link>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
};
