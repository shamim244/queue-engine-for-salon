"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Users,
  Coffee,
  Scissors,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Clock,
  Footprints,
  ArrowUpRight,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SalonBackgroundPattern, BarberChairVector, ScissorsShearsVector } from "./salon-vector-art";
import type { SectionProps } from "./types";

interface CrowdWalker {
  id: string;
  name: string;
  ticket: string;
  service: string;
  price: string;
  locationNote: string;
  waitMins: string;
  signalText: string;
  lane: "ltr" | "rtl";
  avatarBg: string;
  isFeatured?: boolean;
}

const CROWD_WALKERS_TOP: CrowdWalker[] = [
  {
    id: "w-amit",
    name: "Amit Sharma",
    ticket: "Ticket #104",
    service: "Classic Fade + Beard",
    price: "₹250",
    locationNote: "Stepping out for Chai (60m away)",
    waitMins: "8 min left",
    signalText: "Holding Ticket #104 remotely • 0 lobby bench crowding",
    lane: "ltr",
    avatarBg: "bg-amber-500/20 text-amber-300 border-amber-400/50",
    isFeatured: true,
  },
  {
    id: "w-priya",
    name: "Priya Verma",
    ticket: "Ticket #105",
    service: "Keratin Gloss Finish",
    price: "₹950",
    locationNote: "Browsing bakery across street",
    waitMins: "14 min left",
    signalText: "Received auto 5-min WhatsApp alert",
    lane: "ltr",
    avatarBg: "bg-emerald-500/20 text-emerald-300 border-emerald-400/50",
  },
  {
    id: "w-rohan",
    name: "Rohan Patil",
    ticket: "Ticket #106",
    service: "Zero Skin Fade",
    price: "₹220",
    locationNote: "Parked scooter outside lane",
    waitMins: "19 min left",
    signalText: "Chose Senior Stylist Ramesh via Door QR",
    lane: "ltr",
    avatarBg: "bg-cyan-500/20 text-cyan-300 border-cyan-400/50",
  },
  {
    id: "w-karan",
    name: "Karan Mehta",
    ticket: "Ticket #107",
    service: "De-Tan Clean-up",
    price: "₹450",
    locationNote: "Picking up groceries nearby",
    waitMins: "24 min left",
    signalText: "Stayed queued instead of leaving to competitor",
    lane: "ltr",
    avatarBg: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50",
  },
  {
    id: "w-sameer",
    name: "Sameer Khan",
    ticket: "Ticket #108",
    service: "Beard Sculpt + Oil",
    price: "₹180",
    locationNote: "Walking up 2nd cross street",
    waitMins: "28 min left",
    signalText: "Verified SMS/PIN ticket cached offline on 3G",
    lane: "ltr",
    avatarBg: "bg-amber-500/20 text-amber-300 border-amber-400/50",
  },
];

const CROWD_WALKERS_BOTTOM: CrowdWalker[] = [
  {
    id: "w-vikram",
    name: "Vikram",
    ticket: "Ticket #103",
    service: "Executive Haircut",
    price: "₹140",
    locationNote: "Seated in Ramesh Kumar bay",
    waitMins: "Active Cut",
    signalText: "Currently seated in Chair #1 Active — finishing in 3m",
    lane: "rtl",
    avatarBg: "bg-emerald-500/25 text-emerald-200 border-emerald-400/60",
    isFeatured: true,
  },
  {
    id: "w-neha",
    name: "Neha Gupta",
    ticket: "Ticket #109",
    service: "Global Color Touch-up",
    price: "₹1,200",
    locationNote: "Home office 2 lanes away",
    waitMins: "32 min left",
    signalText: "High-ticket service locked via instant QR deposit",
    lane: "rtl",
    avatarBg: "bg-amber-500/20 text-amber-300 border-amber-400/50",
  },
  {
    id: "w-arjun",
    name: "Arjun Rao",
    ticket: "Ticket #110",
    service: "Sunday Grooming Combo",
    price: "₹350",
    locationNote: "Waiting at juice stall",
    waitMins: "38 min left",
    signalText: "Live timer synced in mobile Chrome tab",
    lane: "rtl",
    avatarBg: "bg-cyan-500/20 text-cyan-300 border-cyan-400/50",
  },
  {
    id: "w-deepika",
    name: "Deepika Nair",
    ticket: "Ticket #111",
    service: "Head Massage + Wash",
    price: "₹400",
    locationNote: "Arrived off metro station",
    waitMins: "44 min left",
    signalText: "Pre-queued before walking through the door",
    lane: "rtl",
    avatarBg: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50",
  },
  {
    id: "w-tariq",
    name: "Tariq Aziz",
    ticket: "Ticket #112",
    service: "Classic Razor Trim",
    price: "₹150",
    locationNote: "Strolling market road",
    waitMins: "49 min left",
    signalText: "Zero verbal negotiation needed at reception",
    lane: "rtl",
    avatarBg: "bg-zinc-700/60 text-zinc-200 border-zinc-500/50",
  },
];

export const SalonCrowdHero: React.FC<SectionProps> = ({ config }) => {
  const [engineEnabled, setEngineEnabled] = useState(true);
  const [selectedWalkerId, setSelectedWalkerId] = useState<string>("w-amit");

  const allWalkers = [...CROWD_WALKERS_TOP, ...CROWD_WALKERS_BOTTOM];
  const selectedWalker = allWalkers.find((w) => w.id === selectedWalkerId) ?? CROWD_WALKERS_TOP[0];

  const renderWalkerCard = (walker: CrowdWalker, duplicateKey: string) => {
    const isSelected = selectedWalker.id === walker.id;
    return (
      <button
        key={duplicateKey}
        type="button"
        onClick={() => setSelectedWalkerId(walker.id)}
        className={`crowd-walker-item shrink-0 w-[265px] sm:w-[295px] rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
          engineEnabled
            ? isSelected
              ? "border-amber-400/70 bg-zinc-900/95 shadow-lg shadow-amber-500/15 scale-[1.02]"
              : "border-zinc-800 bg-zinc-950/85 hover:border-amber-500/40"
            : isSelected
              ? "border-rose-500/70 bg-rose-950/35 shadow-lg shadow-rose-500/15"
              : "border-rose-900/40 bg-zinc-950/90 hover:border-rose-500/40"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-xs font-black ${
                engineEnabled
                  ? walker.avatarBg
                  : "bg-rose-500/15 text-rose-300 border-rose-500/40"
              }`}
            >
              {walker.name
                .split(" ")
                .map((n) => n[0])
                .join("")}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-white truncate">{walker.name}</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-mono font-bold ${
                    engineEnabled
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-rose-500/20 text-rose-300"
                  }`}
                >
                  {engineEnabled ? walker.ticket : "WALKOUT"}
                </span>
              </div>
              <p className="text-[11px] text-zinc-400 truncate">{walker.service} • {walker.price}</p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
              engineEnabled
                ? "bg-emerald-500/15 text-emerald-300"
                : "bg-rose-500/15 text-rose-300"
            }`}
          >
            {engineEnabled ? walker.waitMins : "Lost"}
          </span>
        </div>

        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-zinc-300">
          {engineEnabled ? (
            <Coffee className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
          )}
          <span className="truncate">
            {engineEnabled ? walker.locationNote : "Saw full bench & left salon"}
          </span>
        </div>
      </button>
    );
  };

  return (
    <section
      id="crowd"
      className="relative overflow-hidden bg-zinc-950/60 py-14 sm:py-20 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.12} />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Header Row + Interactive Rush Mode Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-8">
          <div className="max-w-2xl">
            <Badge className="mb-3 bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold uppercase tracking-wider text-[11px]">
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Live Weekend Walk-In Stream
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Turn a crowded Sunday sidewalk into <span className="text-amber-400">calm, captured revenue.</span>
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-300 leading-relaxed">
              Without live digital tokens, walk-ins peek through the glass door, guess a 45-minute wait, and leave. Toggle below to see how{" "}
              <span className="text-white font-semibold">Ramesh Traditional Barber</span> on {config.brandName || "SalonView"} retains every single footstep.
            </p>
          </div>

          {/* Interactive Chaos vs Queue Engine Mode Selector */}
          <div className="inline-flex flex-col sm:flex-row rounded-2xl border border-zinc-700/80 bg-zinc-900/90 p-1.5 shadow-xl shrink-0">
            <button
              type="button"
              onClick={() => setEngineEnabled(true)}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer ${
                engineEnabled
                  ? "bg-emerald-500 text-zinc-950 shadow-md"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              Sunday Rush: Queue Engine On
            </button>
            <button
              type="button"
              onClick={() => setEngineEnabled(false)}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-black transition-all cursor-pointer ${
                !engineEnabled
                  ? "bg-rose-500 text-white shadow-md"
                  : "text-zinc-300 hover:text-white"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
              Without Queue Engine
            </button>
          </div>
        </div>

        {/* Continuous Moving Dual Sidewalk Pedestrian Crowd Lanes (Paused smoothly on hover) */}
        <div className="relative rounded-3xl border border-zinc-800/80 bg-zinc-900/50 backdrop-blur-md p-3 sm:p-5 overflow-hidden shadow-2xl">
          {/* Edge vignette fades */}
          <div className="pointer-events-none absolute inset-y-0 left-0 w-10 sm:w-20 bg-gradient-to-r from-zinc-950/90 to-transparent z-20" />
          <div className="pointer-events-none absolute inset-y-0 right-0 w-10 sm:w-20 bg-gradient-to-l from-zinc-950/90 to-transparent z-20" />

          {/* Top Sidewalk Lane: Left-to-Right */}
          <div className="mb-3 overflow-hidden">
            <div className="flex items-center justify-between px-2 mb-2 text-[11px] font-mono text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Footprints className="h-3.5 w-3.5 text-amber-400" />
                NORTH STREET FOOTFALL • CLICK ANY WALK-IN TO INSPECT SIGNAL
              </span>
              <span className={engineEnabled ? "text-emerald-400 font-bold" : "text-rose-400 font-bold"}>
                {engineEnabled ? "10/10 Retained Remotely" : "6/10 Bounced at Door"}
              </span>
            </div>
            <div className="crowd-lane-container overflow-hidden">
              <div className="crowd-lane-track animate-crowd-ltr">
                {[...CROWD_WALKERS_TOP, ...CROWD_WALKERS_TOP].map((walker, idx) =>
                  renderWalkerCard(walker, `top-${walker.id}-${idx}`)
                )}
              </div>
            </div>
          </div>

          {/* Central SVG Dispatch Arc + Active Bay Stage */}
          <div className="relative my-4 rounded-2xl border border-zinc-800 bg-zinc-950/85 p-4 sm:p-5">
            {/* Animated SVG Arc Connecting Selected Pedestrian to Chair #1 */}
            <svg
              data-dispatch-arc={engineEnabled ? "active" : "blocked"}
              viewBox="0 0 800 90"
              fill="none"
              className="w-full h-14 sm:h-16 mb-2 overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="crowdArcGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor={engineEnabled ? "#f59e0b" : "#ef4444"} stopOpacity="0.2" />
                  <stop offset="50%" stopColor={engineEnabled ? "#10b981" : "#f43f5e"} stopOpacity="1" />
                  <stop offset="100%" stopColor={engineEnabled ? "#f59e0b" : "#ef4444"} stopOpacity="0.2" />
                </linearGradient>
              </defs>
              <path
                d="M 70,70 Q 400,-10 730,70"
                stroke="rgba(113,113,122,0.35)"
                strokeWidth="2.5"
                strokeDasharray="6 6"
              />
              <motion.path
                d="M 70,70 Q 400,-10 730,70"
                stroke="url(#crowdArcGrad)"
                strokeWidth="3.5"
                strokeLinecap="round"
                initial={{ pathLength: 0.25, pathOffset: 0 }}
                animate={{ pathLength: 0.45, pathOffset: [0, 1] }}
                transition={{ duration: engineEnabled ? 2.2 : 4.2, repeat: Infinity, ease: "linear" }}
              />
              <circle cx="70" cy="70" r="6" fill={engineEnabled ? "#f59e0b" : "#f43f5e"} />
              <circle cx="400" cy="30" r="7" fill={engineEnabled ? "#10b981" : "#f43f5e"} />
              <circle cx="730" cy="70" r="6" fill={engineEnabled ? "#f59e0b" : "#71717a"} />
            </svg>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              {/* Inspected Pedestrian Signal */}
              <AnimatePresence mode="wait">
                <motion.div
                  key={`${selectedWalker.id}-${engineEnabled ? "on" : "off"}`}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 8 }}
                  transition={{ duration: 0.2 }}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/90 p-3.5"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                      Remote Crowd Signal
                    </span>
                    <span className="text-[10px] font-mono font-bold text-zinc-400">
                      {selectedWalker.ticket}
                    </span>
                  </div>
                  <div className="text-sm font-black text-white">{selectedWalker.name}</div>
                  <p className="text-xs text-zinc-300 mt-1">
                    {engineEnabled
                      ? selectedWalker.signalText
                      : `Customer left after 3 mins staring at full waiting bench (-${selectedWalker.price}).`}
                  </p>
                </motion.div>
              </AnimatePresence>

              {/* Center Featured Dispatch Node */}
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-center">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  {engineEnabled ? "Bun Engine Zero-Lobby Dispatch" : "Paper Notepad Congestion"}
                </div>
                <div className="mt-1 text-base font-black text-white">
                  {engineEnabled ? "Ramesh Kumar • Chair #1 Active" : "Wait Time Unknown"}
                </div>
                <div className="mt-1 flex items-center justify-center gap-2 text-[11px] text-zinc-300 font-mono">
                  <Scissors className="h-3.5 w-3.5 text-amber-400" />
                  <span>{engineEnabled ? "Vikram finishing • Summoning next" : "Arguing over turn order"}</span>
                </div>
              </div>

              {/* Right Active Chair Revenue / Retention Card */}
              <motion.div
                layout
                className={`rounded-xl border p-3.5 ${
                  engineEnabled
                    ? "border-amber-500/35 bg-amber-500/10"
                    : "border-rose-500/35 bg-rose-500/10"
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider ${
                      engineEnabled ? "text-amber-300" : "text-rose-300"
                    }`}
                  >
                    {engineEnabled ? "Weekend Yield" : "Walkout Drain"}
                  </span>
                  <TrendingUp
                    className={`h-4 w-4 ${engineEnabled ? "text-emerald-400" : "text-rose-400"}`}
                  />
                </div>
                <div className="text-lg font-black font-mono text-white">
                  {engineEnabled ? "+₹2,850 Saved Today" : "-₹1,650 Lost Today"}
                </div>
                <p className="text-[11px] text-zinc-300 mt-0.5 flex items-center gap-1">
                  <Clock className="h-3 w-3 shrink-0" />
                  {engineEnabled
                    ? "Amit Sharma (Ticket #104) stays queued at chai shop."
                    : "Chairs idle 4m between customers due to no alerts."}
                </p>
              </motion.div>
            </div>
          </div>

          {/* Bottom Sidewalk Lane: Right-to-Left */}
          <div className="mt-3 overflow-hidden">
            <div className="crowd-lane-container overflow-hidden">
              <div className="crowd-lane-track animate-crowd-rtl">
                {[...CROWD_WALKERS_BOTTOM, ...CROWD_WALKERS_BOTTOM].map((walker, idx) =>
                  renderWalkerCard(walker, `bot-${walker.id}-${idx}`)
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Psychology Strip for Salon Owners */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 flex items-start gap-3">
            <div className="rounded-xl bg-amber-500/15 p-2.5 text-amber-400 shrink-0">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Chai-Break Freedom</h3>
              <p className="text-xs text-zinc-400 mt-1">
                Clients wait anywhere within 500m with live phone countdown instead of blocking shop chairs.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 flex items-start gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400 shrink-0">
              <BarberChairVector size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Stylist Autonomy</h3>
              <p className="text-xs text-zinc-400 mt-1">
                Barbers see their assigned queue independently without constantly checking reception registers.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 flex items-start gap-3">
            <div className="rounded-xl bg-cyan-500/15 p-2.5 text-cyan-400 shrink-0">
              <ScissorsShearsVector size={20} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Pre-Peak Upsells</h3>
              <p className="text-xs text-zinc-400 mt-1">
                While waiting remotely, guests browse add-ons (De-Tan, Head Massage) — bumping ticket size by 18%.
              </p>
              <a
                href="#services-vault"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400 hover:text-amber-300 mt-1.5"
              >
                Inspect Glass Service Folders <ArrowUpRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
