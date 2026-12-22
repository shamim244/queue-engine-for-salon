"use client";

import React, { useState } from "react";
import { motion } from "motion/react";
import {
  Clock,
  Zap,
  ShieldCheck,
  QrCode,
  Volume2,
  WifiOff,
  Wallet,
  ArrowLeftRight,
  Layers,
  CheckCircle2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SalonBackgroundPattern } from "./salon-vector-art";
import type { SectionProps } from "./types";

type RoleTab = "all" | "owners" | "stylists" | "customers" | "security";

interface FeatureItem {
  id: string;
  role: Exclude<RoleTab, "all">;
  roleLabel: string;
  title: string;
  summary: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
}

const FEATURES: FeatureItem[] = [
  {
    id: "zero-server-timers",
    role: "stylists",
    roleLabel: "Barbers & Stylists",
    title: "Zero-Server-Waste Client Timers",
    summary:
      "Service elapsed clocks and guest ETAs run locally inside browser RAM from anchor timestamps — zero wasteful server polling loops.",
    badge: "0% Timer CPU Load",
    icon: Clock,
  },
  {
    id: "sub50ms-cache",
    role: "owners",
    roleLabel: "Salon Owners",
    title: "Sub-50ms Catalog & Gzip",
    summary:
      "Menus and salon configs cache in memory with immediate write invalidation + native Bun Gzip payloads over 1KB for instant 3G opens.",
    badge: "<50ms API Hit",
    icon: Zap,
  },
  {
    id: "rbac-bcrypt",
    role: "security",
    roleLabel: "Security & Architecture",
    title: "Multi-Tenant RBAC & Bcrypt PIN",
    summary:
      "Strict fail-closed org scoping across every API and WebSocket room, Bcrypt (cost ≥ 10) PIN locks, and sanitized payloads with zero password leaks.",
    badge: "Fail-Closed Auth",
    icon: ShieldCheck,
  },
  {
    id: "direct-upi",
    role: "owners",
    roleLabel: "Salon Owners",
    title: "0% Fee Direct UPI QR",
    summary:
      "Exact-amount NPCI QR generated client-side onto HTML5 canvas — settle 100% directly into your business UPI handle with zero escrow cuts.",
    badge: "0% Commission",
    icon: QrCode,
  },
  {
    id: "web-audio-chimes",
    role: "stylists",
    roleLabel: "Barbers & Stylists",
    title: "Dual-Tone Web Audio Chimes",
    summary:
      "Synthesizes crisp departure chimes in the browser Web AudioContext whenever a barber calls next — zero MP3 streaming bandwidth.",
    badge: "Zero Audio Files",
    icon: Volume2,
  },
  {
    id: "offline-cache",
    role: "customers",
    roleLabel: "Walk-In Customers",
    title: "3G Offline Token & Menu Cache",
    summary:
      "Built for basement shops and patchy rural data: active pocket tickets and price lists render instantaneously from local client storage.",
    badge: "Low-Bandwidth Ready",
    icon: WifiOff,
  },
  {
    id: "chair-transfer",
    role: "customers",
    roleLabel: "Walk-In Customers",
    title: "Mid-Queue Transfer & Pause",
    summary:
      "Stuck running 5 minutes late? Tap Pause Spot or auto-route to the fastest open chair without losing fairness or restarting the queue.",
    badge: "Smart Line Routing",
    icon: ArrowLeftRight,
  },
  {
    id: "partner-ledger",
    role: "security",
    roleLabel: "Security & Architecture",
    title: "Atomic Double-Entry Wallet Ledger",
    summary:
      "Partner referral commissions and booking advance splits run inside transactional balance checks to protect every rupee.",
    badge: "Transactional Ledger",
    icon: Wallet,
  },
];

const ROLE_TABS: { id: RoleTab; label: string }[] = [
  { id: "all", label: "All Capabilities" },
  { id: "owners", label: "Salon Owners" },
  { id: "stylists", label: "Barbers & Stylists" },
  { id: "customers", label: "Walk-In Customers" },
  { id: "security", label: "Security & Architecture" },
];

export const SalonFeaturesSection: React.FC<SectionProps> = ({ config }) => {
  const [activeRole, setActiveRole] = useState<RoleTab>("all");

  const visibleFeatures =
    activeRole === "all" ? FEATURES : FEATURES.filter((f) => f.role === activeRole);

  return (
    <section
      id="features"
      className="relative overflow-hidden bg-zinc-950/60 py-16 sm:py-24 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.12} className="absolute inset-0 z-0 pointer-events-none" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center max-w-3xl mx-auto mb-10">
          <Badge
            variant="outline"
            className="mb-3 px-3.5 py-1 text-xs border-amber-500/40 text-amber-300 bg-amber-500/10 font-mono"
          >
            <Layers className="mr-1.5 h-3.5 w-3.5" />
            Complete Salon Operating System
          </Badge>
          <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
            Every workflow tuned for <span className="text-amber-400">zero waste &amp; hard reliability.</span>
          </h2>
          <p className="mt-3 text-sm sm:text-base text-zinc-300 leading-relaxed">
            Whether you manage a single-chair neighborhood barbershop like{" "}
            <span className="text-white font-semibold">Ramesh Traditional Barber</span> or a 10-branch grooming chain on {config.brandName || "SalonView"}, every screen delegates heavy rendering to the device while Bun + MySQL guard the state.
          </p>
        </div>

        {/* Role Filter Tabs (>= 44px touch targets) */}
        <div className="flex flex-wrap items-center justify-center gap-2 mb-10">
          {ROLE_TABS.map((tab) => {
            const isActive = activeRole === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveRole(tab.id)}
                className={`min-h-[44px] rounded-xl border px-4 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  isActive
                    ? "border-amber-400 bg-amber-500 text-zinc-950 shadow-md"
                    : "border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-600 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Capabilities Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {visibleFeatures.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <motion.div
                key={feat.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                whileHover={{ y: -5 }}
                transition={{ duration: 0.25, delay: idx * 0.03 }}
                className="rounded-2xl border border-zinc-800/90 bg-zinc-900/75 backdrop-blur-md p-5 flex flex-col justify-between shadow-xl hover:border-amber-500/45 transition-colors"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-mono font-bold text-emerald-300">
                      {feat.badge}
                    </span>
                  </div>

                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-zinc-400">
                    {feat.roleLabel}
                  </span>
                  <h3 className="text-base font-extrabold text-white mt-1 leading-snug">
                    {feat.title}
                  </h3>
                  <p className="text-xs text-zinc-300 mt-2 leading-relaxed">{feat.summary}</p>
                </div>

                <div className="mt-4 pt-3 border-t border-zinc-800/80 flex items-center gap-1.5 text-[11px] font-mono text-zinc-400">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>Production Verified</span>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
