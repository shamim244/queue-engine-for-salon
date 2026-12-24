"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import { SmartPicture } from "@/components/ui/smart-picture";
import {
  ArrowRight,
  Armchair,
  Sparkles,
  MessageSquare,
  ExternalLink,
  Tv,
  CheckCircle2,
  Clock,
  QrCode,
  Scissors,
  Zap,
  Volume2,
  RotateCcw,
  TrendingUp,
  Layers,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ContainerScroll } from "@/components/ui/container-scroll-animation";
import { CardContainer, CardBody, CardItem } from "@/components/ui/3d-card";
import {
  SalonBackgroundPattern,
  SalonStationIsometricIllustration,
  BarberChairVector,
  ScissorsShearsVector,
  StraightRazorVector,
  BarberPoleVector,
} from "./salon-vector-art";
import type { SectionProps } from "./types";

export type HotspotId = "tablet" | "chair" | "ticket" | "whatsapp" | "tools";

interface HotspotSpec {
  id: HotspotId;
  number: string;
  label: string;
  psychologyHook: string;
  headline: string;
  summary: string;
  metricBadge: string;
  color: "amber" | "emerald" | "cyan" | "fuchsia" | "zinc";
  // Coordinates aligned to exact features inside hero_salon_station_2_5d.jpg (16:9)
  coords: { top: string; left: string };
}

const HOTSPOTS: HotspotSpec[] = [
  {
    id: "tablet",
    number: "1",
    label: "Chair Mirror Touchpad",
    psychologyHook: "No shouting across the shop",
    headline: "1-Tap Chair Mirror Sync",
    summary:
      "Mounted right by the stylist mirror: tracks live elapsed cut time, bill total (₹140+), and summons the next walk-in with one touch.",
    metricBadge: "<15ms Call-Next",
    color: "amber",
    coords: { top: "29%", left: "47%" },
  },
  {
    id: "tools",
    number: "2",
    label: "Door QR Acrylic Stand",
    psychologyHook: "Eliminates lobby bench crowding",
    headline: "Zero Wash-Hand Friction Scan",
    summary:
      "Customers scan the entrance acrylic stand before hanging up their helmet — picking Barber + Cut while your hands stay cleanly with your active client.",
    metricBadge: "0 App Downloads",
    color: "zinc",
    coords: { top: "51%", left: "35%" },
  },
  {
    id: "chair",
    number: "3",
    label: "Active Chair #1 State",
    psychologyHook: "Turn chaotic Sundays into predictability",
    headline: "Real-Time Chair Utilization",
    summary:
      "Detects mid-cut vs wash-off phases client-side on the station screen, boosting Sunday chair turnover without extra reception staff.",
    metricBadge: "+35% Throughput",
    color: "emerald",
    coords: { top: "58%", left: "52%" },
  },
  {
    id: "ticket",
    number: "4",
    label: "Paper Token Stub",
    psychologyHook: "Walkers stay free, revenue stays yours",
    headline: "Dual Pocket Ticket + PIN Security",
    summary:
      "Issues a sleek mobile web token (#104 • PIN: 1234) or thermal counter slip so guests confidently sip chai 50m away instead of bouncing to competitors.",
    metricBadge: "Zero Walkouts",
    color: "fuchsia",
    coords: { top: "54%", left: "69%" },
  },
  {
    id: "whatsapp",
    number: "5",
    label: "WhatsApp Summon Pill",
    psychologyHook: "Saves 18 minutes of waiting room friction",
    headline: "Automated 4-Minute Chair Alert",
    summary:
      "Automatically chimes + pings the guest's phone when they are 1 spot away so your emerald barber chair never sits empty for 30 seconds.",
    metricBadge: "Instant Return",
    color: "cyan",
    coords: { top: "33%", left: "26%" },
  },
];

const HOTSPOT_COLOR_CLASSES: Record<
  HotspotSpec["color"],
  { ring: string; dot: string; activeBg: string; border: string; text: string }
> = {
  amber: {
    ring: "bg-amber-400/40",
    dot: "bg-amber-400 text-zinc-950 border-amber-200",
    activeBg: "bg-amber-500/20",
    border: "border-amber-400/50",
    text: "text-amber-300",
  },
  emerald: {
    ring: "bg-emerald-400/40",
    dot: "bg-emerald-400 text-zinc-950 border-emerald-200",
    activeBg: "bg-emerald-500/20",
    border: "border-emerald-400/50",
    text: "text-emerald-300",
  },
  cyan: {
    ring: "bg-cyan-400/40",
    dot: "bg-cyan-400 text-zinc-950 border-cyan-200",
    activeBg: "bg-cyan-500/20",
    border: "border-cyan-400/50",
    text: "text-cyan-300",
  },
  fuchsia: {
    ring: "bg-fuchsia-400/40",
    dot: "bg-fuchsia-400 text-zinc-950 border-fuchsia-200",
    activeBg: "bg-fuchsia-500/20",
    border: "border-fuchsia-400/50",
    text: "text-fuchsia-300",
  },
  zinc: {
    ring: "bg-zinc-200/40",
    dot: "bg-zinc-100 text-zinc-950 border-white",
    activeBg: "bg-zinc-700/60",
    border: "border-zinc-400/60",
    text: "text-zinc-200",
  },
};

export const Hero2Point5D: React.FC<SectionProps> = ({ config }) => {
  const [countdownSeconds, setCountdownSeconds] = useState(745); // 12m 25s
  const [activeStationTab, setActiveStationTab] = useState<"photo" | "blueprint">("photo");
  const [activeHotspot, setActiveHotspot] = useState<HotspotId>("tablet");
  const [simulatedCalled, setSimulatedCalled] = useState(false);
  const [currentTicket, setCurrentTicket] = useState(103);
  const [currentGuest, setCurrentGuest] = useState("Vikram");
  const [nextTicket, setNextTicket] = useState(104);
  const [nextGuest, setNextGuest] = useState("Amit Sharma");
  const [liveBill, setLiveBill] = useState(140);

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdownSeconds((prev) => (prev > 1 ? prev - 1 : 720));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s < 10 ? "0" : ""}${s}s`;
  };

  // Client-side Web Audio API dual-tone salon chime (Zero server audio payload)
  const playStationChime = () => {
    if (typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(587.33, ctx.currentTime);
      gain1.gain.setValueAtTime(0.12, ctx.currentTime);
      gain1.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(ctx.currentTime);
      osc1.stop(ctx.currentTime + 0.35);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(880, ctx.currentTime + 0.16);
      gain2.gain.setValueAtTime(0.15, ctx.currentTime + 0.16);
      gain2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.65);
      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(ctx.currentTime + 0.16);
      osc2.stop(ctx.currentTime + 0.65);
    } catch {
      // Audio playback skipped cleanly on SSR or blocked autoplay context
    }
  };

  const handleSimulateCallNext = () => {
    playStationChime();
    if (!simulatedCalled) {
      setSimulatedCalled(true);
      setCurrentTicket(104);
      setCurrentGuest("Amit Sharma");
      setNextTicket(105);
      setNextGuest("Rohan Patil");
      setLiveBill(250);
      setActiveHotspot("whatsapp");
    } else {
      setSimulatedCalled(false);
      setCurrentTicket(103);
      setCurrentGuest("Vikram");
      setNextTicket(104);
      setNextGuest("Amit Sharma");
      setLiveBill(140);
      setActiveHotspot("tablet");
    }
  };

  const activeSpec = HOTSPOTS.find((h) => h.id === activeHotspot) ?? HOTSPOTS[0];

  return (
    <section
      id="hero"
      className="relative overflow-hidden bg-zinc-950/75 pt-8 pb-12 sm:pt-10 sm:pb-16 text-zinc-50 border-b border-zinc-800/70"
    >
      {/* Bespoke Salon Artisan Illustrated Background Wallpaper */}
      <SalonBackgroundPattern opacity={0.14} />

      {/* Atmospheric Barber Shop Ambience Glows */}
      <div className="pointer-events-none absolute -top-24 left-1/2 h-[420px] w-[760px] -translate-x-1/2 rounded-full bg-amber-500/12 blur-[120px]" />
      <div className="pointer-events-none absolute bottom-0 right-1/4 h-[320px] w-[520px] rounded-full bg-emerald-500/10 blur-[120px]" />

      {/* 1. Headline & High-Converting Above-the-Fold Header */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6 text-center relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="inline-flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1.5 text-[11px] sm:text-xs font-bold tracking-wide text-amber-300 uppercase mb-4 shadow-sm backdrop-blur-md"
        >
          <BarberPoleVector size={15} />
          <span>{config.heroBadge || "Built for High-Volume Indian Salons • Zero App Required"}</span>
          <ScissorsShearsVector size={15} className="text-amber-400" />
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.08 }}
          className="mx-auto max-w-4xl text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight leading-[1.08] text-white"
        >
          {config.heroHeadline || "The Real-Time Engine for High-Volume Indian Salons"}
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.14 }}
          className="mx-auto mt-4 max-w-2xl text-sm sm:text-lg text-zinc-300 leading-relaxed"
        >
          {config.heroSubheadline ||
            "Stop losing weekend walk-ins at your shop door. Customers scan your entrance QR stand, monitor their live token from nearby chai shops, and walk straight into Chair #1 when summoned."}
        </motion.p>

        {/* Thumb-friendly Mobile-First Action Buttons (>= 48px touch height) */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 max-w-xl mx-auto"
        >
          <Link href="/register" className="w-full sm:w-auto">
            <Button
              size="lg"
              className="w-full sm:w-auto h-12 sm:h-13 rounded-2xl bg-amber-500 px-6 text-zinc-950 font-black text-sm sm:text-base hover:bg-amber-400 shadow-lg shadow-amber-500/25 transition-all"
            >
              <Sparkles className="mr-2 h-4 w-4" />
              {config.heroCtaText || "Launch Free Salon Queue"}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </Link>
          <Link href="/s/ramesh-barber" className="w-full sm:w-auto">
            <Button
              size="lg"
              variant="outline"
              className="w-full sm:w-auto h-12 sm:h-13 rounded-2xl border-zinc-700 bg-zinc-900/80 px-5 text-zinc-100 hover:bg-zinc-800 hover:text-white font-semibold text-sm sm:text-base"
            >
              <Tv className="mr-2 h-4 w-4 text-emerald-400" />
              Try Live Demo Station
              <ExternalLink className="ml-2 h-3.5 w-3.5 text-zinc-400" />
            </Button>
          </Link>
        </motion.div>

        {/* Mobile First-Fold Visual Preview Card (Visible immediately at 390x844 above scroll stage) */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.45, delay: 0.24 }}
          className="mt-6 md:hidden rounded-2xl border border-amber-500/30 bg-zinc-900/85 p-3 text-left shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-extrabold uppercase tracking-wider text-zinc-100">
                Chair #1 • #{currentTicket} {currentGuest}
              </span>
            </div>
            <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30 font-mono font-bold">
              ₹{liveBill}
            </Badge>
          </div>
          <div className="relative h-40 w-full overflow-hidden rounded-xl border border-zinc-800">
            <SmartPicture
              src="/landing/hero_salon_station_2_5d.jpg"
              alt="Live Barber Station Mobile Preview"
              decoding="async"
              className="h-full w-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/15 to-transparent" />
            <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-zinc-200 truncate">
                Next up: #{nextTicket} {nextGuest} • {formatCountdown(countdownSeconds)}
              </span>
              <a
                href="#app-snaps"
                className="shrink-0 rounded-lg bg-emerald-500 px-2.5 py-1 text-[10px] font-extrabold text-zinc-950"
              >
                View Live App
              </a>
            </div>
          </div>
        </motion.div>
      </div>

      {/* 2. Stabilized Architectural Barber Station Showcase (Desktop + Mobile Interactive Diagram) */}
      <div className="relative z-10 mt-6 md:mt-8">
        <ContainerScroll
          titleComponent={
            <div className="inline-flex flex-wrap items-center justify-center gap-2 sm:gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/75 px-4 py-2 backdrop-blur-md">
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-[11px] font-mono py-1"
              >
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse mr-1.5" />
                Zero-Server-Waste Client Compute
              </Badge>
              <span className="text-xs font-medium text-zinc-500 hidden sm:inline">
                •
              </span>
              <span className="text-xs font-semibold text-zinc-300">
                Hover desktop pins or tap station controls below to simulate call-next
              </span>
            </div>
          }
        >
          {/* Mirror Touchpad Top Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-zinc-800 bg-zinc-900/95 px-3.5 py-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0">
                <BarberChairVector size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-black text-white">
                    Ramesh Traditional Barber — Chair #1
                  </span>
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    LIVE SYNC
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 font-mono">
                  Active #{currentTicket} ({currentGuest}) • Bill ₹{liveBill} • Next #{nextTicket} ({nextGuest})
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl border border-zinc-700 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={() => setActiveStationTab("photo")}
                  className={`min-h-[34px] rounded-lg px-3 text-[11px] font-bold transition-all ${
                    activeStationTab === "photo"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Interactive Station Photo
                </button>
                <button
                  type="button"
                  onClick={() => setActiveStationTab("blueprint")}
                  className={`min-h-[34px] rounded-lg px-3 text-[11px] font-bold transition-all ${
                    activeStationTab === "blueprint"
                      ? "bg-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  2.5D Isometric View
                </button>
              </div>
            </div>
          </div>

          {/* Interactive 16:9 Diagram or Blueprint Surface */}
          <div className="relative w-full bg-zinc-950">
            {activeStationTab === "photo" ? (
              <div className="relative aspect-[16/10] sm:aspect-[16/9] w-full overflow-hidden">
                <SmartPicture
                  src="/landing/hero_salon_station_2_5d.jpg"
                  alt="2.5D Architectural Salon Station Diagram showing mirror tablet, barber chair, door QR stand, WhatsApp pill and token ticket"
                  fetchPriority="high"
                  decoding="async"
                  className="h-full w-full object-cover object-center select-none"
                />
                <span className="sr-only">2.5D Architectural Salon Station Diagram</span>
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-950/70 via-transparent to-zinc-950/20" />

                {/* Interactive Station Hotspots */}
                {HOTSPOTS.map((spot) => {
                  const isActive = activeHotspot === spot.id;
                  const colors = HOTSPOT_COLOR_CLASSES[spot.color];
                  return (
                    <motion.button
                      key={spot.id}
                      type="button"
                      data-hotspot-id={spot.id}
                      aria-label={`Inspect ${spot.label}`}
                      onMouseEnter={() => setActiveHotspot(spot.id)}
                      onFocus={() => setActiveHotspot(spot.id)}
                      onClick={() => setActiveHotspot(spot.id)}
                      style={{ top: spot.coords.top, left: spot.coords.left }}
                      whileHover={{ scale: 1.14 }}
                      whileTap={{ scale: 0.94 }}
                      animate={{
                        scale: isActive ? 1.12 : 1,
                      }}
                      transition={{ type: "spring", stiffness: 360, damping: 24 }}
                      className="group absolute -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-1.5 min-h-[44px] min-w-[44px] justify-center cursor-pointer focus:outline-none"
                    >
                      {/* Radar ping halo */}
                      <span
                        className={`absolute h-9 w-9 sm:h-11 sm:w-11 rounded-full ${colors.ring} ${
                          isActive ? "animate-ping opacity-75" : "opacity-35 group-hover:opacity-65"
                        }`}
                      />
                      {/* Compact numeric marker (never overlaps mobile pixels) */}
                      <span
                        className={`relative z-10 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border-2 font-mono text-xs font-black shadow-lg transition-all ${colors.dot} ${
                          isActive ? "ring-4 ring-white/25" : ""
                        }`}
                      >
                        {spot.number}
                      </span>
                      {/* Desktop floating label pill (hidden on xs/sm to keep mobile visual crisp) */}
                      <span
                        className={`hidden md:inline-flex relative z-10 items-center rounded-full border px-2.5 py-1 text-[11px] font-bold backdrop-blur-md shadow-xl transition-all ${
                          isActive
                            ? "bg-zinc-950/95 text-white border-amber-400/60"
                            : "bg-zinc-950/75 text-zinc-200 border-zinc-700/80 group-hover:bg-zinc-950"
                        }`}
                      >
                        {spot.label}
                      </span>
                    </motion.button>
                  );
                })}

                {/* Active Hotspot Floating Inspector Overlay (Desktop bottom-left, concise) */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeSpec.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 6 }}
                    transition={{ duration: 0.22 }}
                    className="hidden md:block absolute bottom-4 left-4 right-auto max-w-md z-30 rounded-2xl border border-zinc-700/80 bg-zinc-950/90 backdrop-blur-xl p-4 shadow-2xl"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                        {activeSpec.psychologyHook}
                      </span>
                      <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                        {activeSpec.metricBadge}
                      </span>
                    </div>
                    <h3 className="text-base font-extrabold text-white">{activeSpec.headline}</h3>
                    <p className="mt-1 text-xs text-zinc-300 leading-relaxed">{activeSpec.summary}</p>
                  </motion.div>
                </AnimatePresence>
              </div>
            ) : (
              <div className="p-4 sm:p-6 bg-zinc-950">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    2.5D Architectural Salon Station Diagram (SVG Vector Schematic)
                  </span>
                  <span className="text-xs font-mono text-emerald-400">Zero Image Overhead</span>
                </div>
                <SalonStationIsometricIllustration
                  activeTicket={`#${currentTicket}`}
                  liveBill={`₹${liveBill}`}
                />
              </div>
            )}

            {/* Quick Focus Pill Bar + Simulation Strip + Hotspot Details (Crisp on both Mobile & Desktop) */}
            <div className="border-t border-zinc-800 bg-zinc-900/90 p-3.5 sm:p-5 space-y-4">
              {/* Interactive Simulate Call-Next Control Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-gradient-to-r from-amber-500/10 via-zinc-900 to-emerald-500/10 p-3.5">
                <div className="flex items-center gap-3">
                  <motion.div
                    animate={simulatedCalled ? { rotate: [0, -14, 14, -8, 0] } : {}}
                    transition={{ duration: 0.45 }}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-300 shrink-0"
                  >
                    <Volume2 className="h-5 w-5" />
                  </motion.div>
                  <div>
                    <div className="text-xs sm:text-sm font-extrabold text-white">
                      {simulatedCalled
                        ? `Chair #1 Summoned #${currentTicket} (${currentGuest})`
                        : `Station Ready — Haircut in progress for #${currentTicket} (${currentGuest})`}
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      {simulatedCalled
                        ? `Web Audio chime played on chair tablet + WhatsApp ping delivered to ${currentGuest}.`
                        : `Next ticket #${nextTicket} (${nextGuest}) holding PIN: 1234 in chai lounge.`}
                    </p>
                  </div>
                </div>

                <Button
                  type="button"
                  onClick={handleSimulateCallNext}
                  className={`min-h-[44px] rounded-xl px-4 font-extrabold text-xs sm:text-sm shrink-0 transition-all shadow-lg ${
                    simulatedCalled
                      ? "bg-emerald-500 hover:bg-emerald-400 text-zinc-950"
                      : "bg-amber-500 hover:bg-amber-400 text-zinc-950"
                  }`}
                >
                  {simulatedCalled ? (
                    <>
                      <RotateCcw className="mr-2 h-4 w-4" />
                      Reset Chair Simulation
                    </>
                  ) : (
                    <>
                      <Zap className="mr-2 h-4 w-4" />
                      Simulate 1-Tap Barber Call Next
                    </>
                  )}
                </Button>
              </div>

              {/* Wrapping Quick Focus Selector Strip (Zero Horizontal Overflow) */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 mr-1">
                    Quick Focus:
                  </span>
                  {HOTSPOTS.map((spot) => {
                    const isActive = activeHotspot === spot.id;
                    return (
                      <motion.button
                        key={spot.id}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => setActiveHotspot(spot.id)}
                        className={`min-h-[40px] rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                          isActive
                            ? "border-amber-400 bg-amber-500/20 text-amber-200 shadow-sm"
                            : "border-zinc-700/80 bg-zinc-950/70 text-zinc-300 hover:border-zinc-500 hover:text-white"
                        }`}
                      >
                        <span className="font-mono text-amber-400 mr-1.5">{spot.number}.</span>
                        {spot.label}
                      </motion.button>
                    );
                  })}
                </div>

                {/* Mobile & Tablet Active Hotspot Card (Synced directly under pills so photo stays unobstructed) */}
                <div className="md:hidden rounded-xl border border-zinc-800 bg-zinc-950/90 p-3.5">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                      {activeSpec.psychologyHook}
                    </span>
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                      {activeSpec.metricBadge}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-white">{activeSpec.headline}</h3>
                  <p className="mt-1 text-xs text-zinc-400 leading-relaxed">{activeSpec.summary}</p>
                </div>
              </div>
            </div>
          </div>
        </ContainerScroll>
      </div>

      {/* 3. Multi-Plane 2.5D Pocket Ticket & Salon Owner Value Proposition Stage */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6 mt-6 sm:mt-10 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-3xl border border-zinc-800/80 bg-zinc-900/60 backdrop-blur-md p-5 sm:p-8 shadow-2xl">
          {/* Left Copy Column */}
          <div className="lg:col-span-6 space-y-5 text-left">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300 uppercase tracking-wider">
              <Layers className="h-3.5 w-3.5" />
              Zero Wash-Hand Friction • Multi-Plane Ticket
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
              Your customer holds an un-losable <span className="text-amber-400">2.5D Pocket Ticket</span> with live chair countdown.
            </h2>
            <p className="text-sm text-zinc-300 leading-relaxed">
              No app install barrier. Guests walk up to your <strong className="text-white">Door QR Acrylic Stand</strong>, grab digital token{" "}
              <strong className="text-amber-300">#{nextTicket}</strong> with <strong className="text-white">PIN: 1234</strong> verification, and wait comfortably outside while you clear Chair #1 with{" "}
              <strong className="text-emerald-400">Zero Wash-Hand Friction</strong>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <motion.div
                whileHover={{ y: -3 }}
                className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-3.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300 mb-1">
                  <Scissors className="h-4 w-4" />
                  Chair Mirror Touchpad
                </div>
                <p className="text-[11px] text-zinc-400">
                  Built for wet hands — single oversized tap finishes billing (₹{liveBill}) & chimes next client.
                </p>
              </motion.div>

              <motion.div
                whileHover={{ y: -3 }}
                className="rounded-2xl border border-zinc-800 bg-zinc-950/75 p-3.5"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 mb-1">
                  <TrendingUp className="h-4 w-4" />
                  +₹24,000+ Monthly Retained
                </div>
                <p className="text-[11px] text-zinc-400">
                  Walkers who see exact waiting time (e.g. {formatCountdown(countdownSeconds)}) rarely leave for rivals.
                </p>
              </motion.div>
            </div>
          </div>

          {/* Right 3D Card Multi-Plane translateZ Showcase */}
          <div className="lg:col-span-6 flex justify-center">
            <CardContainer containerClassName="py-2 w-full max-w-md">
              <CardBody className="relative group/card w-full rounded-3xl border border-zinc-700/80 bg-gradient-to-br from-zinc-900 via-zinc-950 to-zinc-900 p-5 sm:p-6 shadow-2xl">
                {/* Layer 0 Badge Header */}
                <CardItem translateZ="30" className="w-full flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span className="text-xs font-black uppercase tracking-wider text-zinc-200">
                      Paper Token Stub
                    </span>
                  </div>
                  <span className="rounded-full bg-amber-500/20 border border-amber-500/35 px-2.5 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                    PIN: 1234
                  </span>
                </CardItem>

                {/* Layer 1 Ticket Body */}
                <CardItem
                  translateZ="55"
                  className="w-full rounded-2xl border border-dashed border-amber-500/40 bg-zinc-950/90 p-4 shadow-xl"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-zinc-800 pb-3">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">
                        Ramesh Traditional Barber
                      </span>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-3xl font-black font-mono text-amber-400">
                          #{nextTicket}
                        </span>
                        <span className="text-sm font-bold text-white">{nextGuest}</span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-white p-1.5 shadow-sm">
                      <QrCode className="h-8 w-8 text-zinc-950" />
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-zinc-900/90 p-2 border border-zinc-800">
                      <div className="text-[9px] uppercase text-zinc-500 font-bold">Service</div>
                      <div className="text-xs font-bold text-zinc-100 mt-0.5">Haircut</div>
                    </div>
                    <div className="rounded-lg bg-zinc-900/90 p-2 border border-zinc-800">
                      <div className="text-[9px] uppercase text-zinc-500 font-bold">Chair Bay</div>
                      <div className="text-xs font-bold text-emerald-400 mt-0.5">Chair #1</div>
                    </div>
                    <div className="rounded-lg bg-zinc-900/90 p-2 border border-zinc-800">
                      <div className="text-[9px] uppercase text-zinc-500 font-bold">Est. Call</div>
                      <div className="text-xs font-bold font-mono text-amber-300 mt-0.5">
                        {formatCountdown(countdownSeconds)}
                      </div>
                    </div>
                  </div>
                </CardItem>

                {/* Layer 2 Floating Salon Hardware Motif */}
                <CardItem translateZ="70" className="w-full flex items-center justify-between mt-4 px-1">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <ScissorsShearsVector size={22} className="text-amber-400" />
                    <StraightRazorVector size={22} className="text-zinc-400" />
                    <span className="text-[11px] font-semibold text-zinc-400">Offline Cache Ready</span>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-400">
                    <Clock className="h-3.5 w-3.5" />
                    Auto-Summon Armed
                  </div>
                </CardItem>

                {/* Layer 3 WhatsApp Summon Pill */}
                <CardItem
                  translateZ="90"
                  className="w-full mt-4 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 flex items-center justify-between shadow-lg"
                >
                  <div className="flex items-center gap-2.5">
                    <MessageSquare className="h-4 w-4 text-emerald-400 shrink-0" />
                    <div>
                      <div className="text-[11px] font-black text-emerald-200">
                        WhatsApp Summon Pill
                      </div>
                      <div className="text-[10px] text-emerald-300/80">
                        “Chair #1 Ready for {nextGuest} — Walk in now”
                      </div>
                    </div>
                  </div>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                </CardItem>
              </CardBody>
            </CardContainer>
          </div>
        </div>
      </div>
    </section>
  );
};
