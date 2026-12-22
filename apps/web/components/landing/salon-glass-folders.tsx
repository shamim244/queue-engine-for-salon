"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import {
  Scissors,
  Sparkles,
  Crown,
  Clock,
  CheckCircle2,
  ArrowUpRight,
  Layers,
  MousePointerClick,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SalonBackgroundPattern, ScissorsShearsVector } from "./salon-vector-art";
import type { SectionProps } from "./types";

interface FolderServiceItem {
  name: string;
  price: string;
  duration: string;
  popular?: string;
}

interface GlassFolderCategory {
  id: string;
  tabCode: string;
  title: string;
  subtitle: string;
  accentFrom: string;
  accentTo: string;
  ringColor: string;
  badgeColor: string;
  icon: React.ComponentType<{ className?: string }>;
  avgTicket: string;
  upsellLift: string;
  items: FolderServiceItem[];
}

const FOLDER_CATEGORIES: GlassFolderCategory[] = [
  {
    id: "cuts",
    tabCode: "01 • EXPRESS CUTS",
    title: "Signature Cuts & Fades",
    subtitle: "High-turnover core services calibrated for weekend rushes",
    accentFrom: "from-amber-500/25",
    accentTo: "to-orange-600/10",
    ringColor: "border-amber-400/50",
    badgeColor: "text-amber-300 bg-amber-500/15 border-amber-500/35",
    icon: Scissors,
    avgTicket: "₹220 avg",
    upsellLift: "+28% Chair Turnover",
    items: [
      {
        name: "Classic Fade",
        price: "₹180",
        duration: "25 min",
        popular: "Top Walk-In",
      },
      {
        name: "Beard Sculpting",
        price: "₹140",
        duration: "15 min",
        popular: "Quick Add-On",
      },
      {
        name: "Fade + Hot Towel Combo",
        price: "₹280",
        duration: "35 min",
      },
    ],
  },
  {
    id: "spa",
    tabCode: "02 • CARE & SPA",
    title: "Spa & Skin Rituals",
    subtitle: "High-margin treatments customers browse while holding token #104",
    accentFrom: "from-emerald-500/25",
    accentTo: "to-teal-600/10",
    ringColor: "border-emerald-400/50",
    badgeColor: "text-emerald-300 bg-emerald-500/15 border-emerald-500/35",
    icon: Sparkles,
    avgTicket: "₹640 avg",
    upsellLift: "+19% Wait Upsells",
    items: [
      {
        name: "Keratin Hair Spa",
        price: "₹950",
        duration: "45 min",
        popular: "High Margin",
      },
      {
        name: "Charcoal De-Tan Facial",
        price: "₹450",
        duration: "30 min",
      },
      {
        name: "Ayurvedic Champi + Steam",
        price: "₹350",
        duration: "25 min",
      },
    ],
  },
  {
    id: "vip",
    tabCode: "03 • OCCASIONS",
    title: "Royal VIP Grooming",
    subtitle: "Dedicated stylist chair locks for weddings & festive bookings",
    accentFrom: "from-fuchsia-500/25",
    accentTo: "to-amber-500/10",
    ringColor: "border-fuchsia-400/50",
    badgeColor: "text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-500/35",
    icon: Crown,
    avgTicket: "₹1,450 avg",
    upsellLift: "Priority Chair Lock",
    items: [
      {
        name: "Groom Royal Package",
        price: "₹1,500",
        duration: "75 min",
        popular: "Bridal / Wedding",
      },
      {
        name: "Executive Glass Skin Ritual",
        price: "₹1,100",
        duration: "50 min",
      },
      {
        name: "Senior Stylist Priority Reserve",
        price: "₹599",
        duration: "40 min",
      },
    ],
  },
];

export const SalonGlassFolders: React.FC<SectionProps> = ({ config }) => {
  // Expand center folder by default on desktop while allowing any folder tap/hover to fan cards
  const [activeFolderId, setActiveFolderId] = useState<string>("cuts");
  const [selectedService, setSelectedService] = useState<{
    category: string;
    item: FolderServiceItem;
  }>({
    category: "Signature Cuts & Fades",
    item: FOLDER_CATEGORIES[0].items[0],
  });

  const activeCategory =
    FOLDER_CATEGORIES.find((f) => f.id === activeFolderId) ?? FOLDER_CATEGORIES[0];

  return (
    <section
      id="services-vault"
      className="relative overflow-hidden bg-zinc-950/65 py-16 sm:py-24 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.14} className="absolute inset-0 z-0 pointer-events-none" />

      {/* Studio Glows */}
      <div className="pointer-events-none absolute top-1/3 left-1/4 h-[340px] w-[420px] rounded-full bg-amber-500/10 blur-[130px]" />
      <div className="pointer-events-none absolute bottom-1/4 right-1/4 h-[340px] w-[420px] rounded-full bg-emerald-500/10 blur-[130px]" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
          <div className="max-w-2xl">
            <Badge
              variant="outline"
              className="mb-3 px-3.5 py-1 text-xs border-amber-500/40 text-amber-300 bg-amber-500/10 font-mono"
            >
              <Layers className="mr-1.5 h-3.5 w-3.5" />
              Frosted Glass Vault • Tactile Menu Folders
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Modular Salon Services packaged like <span className="text-amber-400">frosted station folders.</span>
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-300 leading-relaxed">
              Guests queued via Door QR effortlessly fan open service tiers right on their Android Chrome screen — driving high-margin Facial, Keratin, and Beard upgrades via{" "}
              <span className="text-white font-semibold">{config.brandName || "SalonView"}</span>.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/80 px-4 py-2.5 text-xs text-zinc-300 self-start md:self-auto">
            <MousePointerClick className="h-4 w-4 text-amber-400 shrink-0" />
            <span>Hover desktop folders or tap below to fan cards</span>
          </div>
        </div>

        {/* 3 Frosted Glass Folder Pocket Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 pt-6">
          {FOLDER_CATEGORIES.map((folder) => {
            const isOpen = activeFolderId === folder.id;
            const Icon = folder.icon;

            return (
              <div
                key={folder.id}
                onMouseEnter={() => setActiveFolderId(folder.id)}
                className="relative pt-8 group"
              >
                {/* Folder Top Tab Ear (Manila / Smoked Glass File Folder Silhouette) */}
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolderId(folder.id);
                    setSelectedService({ category: folder.title, item: folder.items[0] });
                  }}
                  aria-expanded={isOpen}
                  className={`relative z-10 inline-flex items-center gap-2 rounded-t-2xl border-t border-l border-r px-4 py-2 text-[11px] font-mono font-bold transition-all cursor-pointer ${
                    isOpen
                      ? `bg-zinc-900/95 ${folder.ringColor} text-white -translate-y-0.5`
                      : "bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-amber-400" />
                  <span>{folder.tabCode}</span>
                </button>

                {/* Folder Back Sleeve */}
                <motion.div
                  animate={{
                    y: isOpen ? -6 : 0,
                    scale: isOpen ? 1.015 : 1,
                  }}
                  transition={{ type: "spring", stiffness: 280, damping: 24 }}
                  className={`relative rounded-b-3xl rounded-tr-3xl border bg-gradient-to-b ${folder.accentFrom} via-zinc-900/90 ${folder.accentTo} p-4 sm:p-5 shadow-2xl transition-colors ${
                    isOpen ? folder.ringColor : "border-zinc-800"
                  }`}
                >
                  {/* Stack of Fanned Service Cards inside the Glass Pocket (Zero Title Overlap) */}
                  <div
                    className={`relative pb-5 transition-all duration-300 flex flex-col ${
                      isOpen ? "gap-2.5 pt-1" : "gap-1.5 pt-1"
                    }`}
                  >
                    {folder.items.map((item, idx) => {
                      const openRotate = (idx - 1) * 2.2;
                      const restRotate = (idx - 1) * 0.8;
                      const isPicked =
                        selectedService.category === folder.title &&
                        selectedService.item.name === item.name;

                      return (
                        <motion.button
                          key={item.name}
                          type="button"
                          data-fanned-card="true"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveFolderId(folder.id);
                            setSelectedService({ category: folder.title, item });
                          }}
                          animate={{
                            y: isOpen ? -6 - idx * 2 : 0,
                            rotate: isOpen ? openRotate : restRotate,
                            scale: isOpen ? (isPicked ? 1.02 : 1) : 0.985,
                          }}
                          whileHover={{ y: -10, scale: 1.03 }}
                          transition={{
                            type: "spring",
                            stiffness: 280,
                            damping: 22,
                            delay: idx * 0.025,
                          }}
                          className={`relative w-full rounded-2xl border p-3.5 text-left shadow-xl cursor-pointer transition-colors ${
                            isPicked
                              ? "border-amber-400 bg-zinc-950 ring-1 ring-amber-400/35"
                              : "border-zinc-700/80 bg-zinc-950/95 hover:border-amber-400/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-extrabold text-white truncate">
                              {item.name}
                            </span>
                            <span className="shrink-0 font-mono text-sm font-black text-amber-400">
                              {item.price}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3 text-emerald-400" />
                              {item.duration}
                            </span>
                            {item.popular && (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold text-emerald-300 border border-emerald-500/30">
                                {item.popular}
                              </span>
                            )}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>

                  {/* Overlapping Smoked Frosted Glass Front Pocket Flap */}
                  <div
                    data-folder-pocket="true"
                    onClick={() => setActiveFolderId(folder.id)}
                    className="relative z-30 -mx-1 -mt-2 rounded-2xl border border-white/15 bg-zinc-950/80 backdrop-blur-xl p-4 shadow-[0_-12px_28px_rgba(0,0,0,0.75)] cursor-pointer"
                  >
                    {/* Specular Glass Rim */}
                    <div className="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />

                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base sm:text-lg font-extrabold text-white">
                          {folder.title}
                        </h3>
                        <p className="text-xs text-zinc-300 mt-1 leading-snug">{folder.subtitle}</p>
                      </div>
                      <ScissorsShearsVector size={22} className="text-amber-400 shrink-0 mt-0.5" />
                    </div>

                    <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-mono font-bold ${folder.badgeColor}`}
                      >
                        {folder.avgTicket} • {folder.upsellLift}
                      </span>
                      <span className="text-[11px] font-bold text-amber-300">
                        {isOpen ? "Fanned Open ✓" : "Tap Folder to Fan Cards"}
                      </span>
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })}
        </div>

        {/* Selected Service Live Chair Allocation Inspector Bar */}
        <AnimatePresence mode="wait">
          <motion.div
            key={`${selectedService.category}-${selectedService.item.name}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="mt-10 rounded-2xl border border-zinc-800 bg-zinc-900/80 backdrop-blur-md p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 shrink-0">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div>
                <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-400">
                  {selectedService.category} • {activeCategory.tabCode}
                </div>
                <div className="text-base sm:text-lg font-extrabold text-white mt-0.5">
                  {selectedService.item.name} —{" "}
                  <span className="text-emerald-400 font-mono">{selectedService.item.price}</span>
                </div>
                <p className="text-xs text-zinc-400 mt-1">
                  Allocates {selectedService.item.duration} on chair clock • Synced across Door QR, Chair Touchpad, and Lounge TV under 50ms cache.
                </p>
              </div>
            </div>

            <Link href="/s/ramesh-barber/services" className="shrink-0">
              <Button
                variant="outline"
                className="min-h-[44px] w-full sm:w-auto rounded-xl border-amber-500/40 bg-zinc-950/90 text-amber-200 hover:bg-amber-500 hover:text-zinc-950 font-bold"
              >
                Open Full Salon Menu
                <ArrowUpRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
};
