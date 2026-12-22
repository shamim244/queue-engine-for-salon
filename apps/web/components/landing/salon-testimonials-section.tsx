"use client";

import React, { useState } from "react";
import { motion } from "motion/react";
import { Star, Quote, CheckCircle2, TrendingUp, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SalonBackgroundPattern } from "./salon-vector-art";
import type { SectionProps } from "./types";

type ReviewFilter = "all" | "owners" | "customers";

interface ReviewStory {
  id: string;
  audience: "owners" | "customers";
  name: string;
  roleTitle: string;
  city: string;
  headline: string;
  quote: string;
  impactMetric: string;
  initials: string;
  accent: string;
}

const REVIEWS: ReviewStory[] = [
  {
    id: "rev-suresh",
    audience: "owners",
    name: "Suresh Nair",
    roleTitle: "Royal Cuts Mens Studio · 4 Chairs",
    city: "Bengaluru",
    headline: "Zero walkout frustration on packed Sundays",
    quote:
      "Sundays used to lose 8 to 10 walk-in haircuts because people hated sitting inside wondering when their turn would come. Putting the Door QR Acrylic Stand and TV Departure board live cut walkouts close to zero.",
    impactMetric: "+₹28,400 / mo retained",
    initials: "SN",
    accent: "bg-amber-500/20 text-amber-300 border-amber-400/50",
  },
  {
    id: "rev-amit",
    audience: "customers",
    name: "Amit Sharma",
    roleTitle: "Weekend Walk-In Customer",
    city: "Indiranagar",
    headline: "Chai-break alert saved my Sunday morning",
    quote:
      "Instead of staring at a crowded plastic bench for 35 minutes, I scanned once at the entrance, grabbed Ticket #104, and sipped tea 60 meters away until my WhatsApp summon buzzed for Chair #1.",
    impactMetric: "35 min wait reclaimed",
    initials: "AS",
    accent: "bg-emerald-500/20 text-emerald-300 border-emerald-400/50",
  },
  {
    id: "rev-anita",
    audience: "owners",
    name: "Anita Kulkarni",
    roleTitle: "Star Glow Unisex Salon · 6 Chairs",
    city: "Pune",
    headline: "Direct 0% fee UPI QR paid back our plan on week 1",
    quote:
      "Our stylists love the wet-hand mirror touchpad, and customers see services clearly while queuing so Facial and De-Tan upgrades happen automatically before they even sit down.",
    impactMetric: "₹0 payment deductions",
    initials: "AK",
    accent: "bg-cyan-500/20 text-cyan-300 border-cyan-400/50",
  },
  {
    id: "rev-priya",
    audience: "customers",
    name: "Priya Verma",
    roleTitle: "Regular Salon Visitor",
    city: "Pune",
    headline: "Privacy-masked TV & zero app install friction",
    quote:
      "My phone number stays masked on the lobby screen (+9198***10) and I did not have to install a 90MB app just to book a quick blowout and wash.",
    impactMetric: "8-sec QR check-in",
    initials: "PV",
    accent: "bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-400/50",
  },
  {
    id: "rev-ramesh",
    audience: "owners",
    name: "Ramesh Kumar",
    roleTitle: "Ramesh Traditional Barber · Flagship",
    city: "Indore",
    headline: "Works smoothly on budget Android phones",
    quote:
      "Every customer on the street already knows how to scan a Paytm-style QR. Even on flaky 3G inside our shop, the ticket clock keeps ticking reliably without dropping anyone.",
    impactMetric: "+34% chair utilization",
    initials: "RK",
    accent: "bg-amber-500/20 text-amber-300 border-amber-400/50",
  },
  {
    id: "rev-karan",
    audience: "customers",
    name: "Karan Mehta",
    roleTitle: "Daily Commuter",
    city: "Jaipur",
    headline: "Exact arrival time window is genuinely accurate",
    quote:
      "When it showed 11:15 AM – 11:20 AM and I paused my slot by 10 minutes in traffic, the barber station handled it automatically without awkward desk arguments.",
    impactMetric: "Zero awkward waits",
    initials: "KM",
    accent: "bg-emerald-500/20 text-emerald-300 border-emerald-400/50",
  },
];

export const SalonTestimonialsSection: React.FC<SectionProps> = ({ config }) => {
  const [filter, setFilter] = useState<ReviewFilter>("all");

  const visibleReviews =
    filter === "all" ? REVIEWS : REVIEWS.filter((r) => r.audience === filter);

  return (
    <section
      id="reviews"
      className="relative overflow-hidden bg-zinc-950/65 py-16 sm:py-24 text-zinc-50 border-b border-zinc-800/70"
    >
      <SalonBackgroundPattern opacity={0.14} className="absolute inset-0 z-0 pointer-events-none" />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        {/* Header & Filter */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
          <div className="max-w-2xl">
            <Badge
              variant="outline"
              className="mb-3 px-3.5 py-1 text-xs border-amber-500/40 text-amber-300 bg-amber-500/10 font-mono"
            >
              <Users className="mr-1.5 h-3.5 w-3.5" />
              Verified Salon Owners &amp; Walk-In Stories
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              Trusted Across Indian Neighborhood Salons
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-zinc-300 leading-relaxed">
              Hear directly from barbershop founders, stylists, and weekend regulars using the{" "}
              <span className="text-white font-semibold">{config.brandName || "SalonView"}</span> queue engine every day.
            </p>
          </div>

          <div className="inline-flex flex-wrap rounded-2xl border border-zinc-800 bg-zinc-900/90 p-1.5 gap-1 self-start lg:self-auto">
            {(
              [
                { id: "all", label: "All Stories" },
                { id: "owners", label: "Salon Owners" },
                { id: "customers", label: "Walk-In Customers" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`min-h-[42px] rounded-xl px-4 py-1.5 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  filter === btn.id
                    ? "bg-amber-500 text-zinc-950 shadow-sm"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {/* Review Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {visibleReviews.map((review, idx) => (
            <motion.article
              key={review.id}
              layout
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              whileHover={{ y: -4 }}
              transition={{ duration: 0.24, delay: idx * 0.04 }}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/75 backdrop-blur-md p-6 flex flex-col justify-between shadow-xl hover:border-amber-500/40 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-0.5 text-amber-400" aria-label="5 out of 5 stars">
                    {Array.from({ length: 5 }).map((_, starIdx) => (
                      <Star key={starIdx} className="h-3.5 w-3.5 fill-amber-400" />
                    ))}
                  </div>
                  <Quote className="h-5 w-5 text-zinc-700" />
                </div>

                <h3 className="text-base font-extrabold text-white leading-snug mb-2">
                  “{review.headline}”
                </h3>
                <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">{review.quote}</p>
              </div>

              <div className="mt-5 pt-4 border-t border-zinc-800/80 space-y-3">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-mono font-bold text-emerald-300">
                  <TrendingUp className="h-3 w-3" />
                  {review.impactMetric}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`h-9 w-9 rounded-xl border flex items-center justify-center text-xs font-black shrink-0 ${review.accent}`}
                    >
                      {review.initials}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white flex items-center gap-1 truncate">
                        <span>{review.name}</span>
                        <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {review.roleTitle} · {review.city}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.article>
          ))}
        </div>
      </div>
    </section>
  );
};
