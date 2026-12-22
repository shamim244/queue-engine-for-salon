"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Scissors, Sparkles, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SectionProps } from "./types";

export const LandingNavbar: React.FC<SectionProps> = ({ config }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { href: "#crowd", label: "Live Rush" },
    { href: "#circuit", label: "Pipeline" },
    { href: "#services", label: "Services" },
    { href: "#app-snaps", label: "Live Screens" },
    { href: "#features", label: "Features" },
    { href: "#reviews", label: "Reviews" },
    { href: "#pricing", label: "Pricing" },
  ];

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl bg-[#080c0a]/90 border-b border-slate-800/80 shadow-2xl">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-3">
        {/* Brand Logo with Salon Icon */}
        <Link href="/" className="flex items-center gap-2.5 sm:gap-3 group shrink-0">
          <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-gradient-to-tr from-amber-600 via-emerald-600 to-teal-500 flex items-center justify-center font-black text-white shadow-lg shadow-amber-500/20 group-hover:scale-105 transition-transform border border-amber-400/30 shrink-0">
            <Scissors className="h-4 w-4 sm:h-5 sm:w-5 text-white transform -rotate-45" />
          </div>
          <div className="shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="font-extrabold text-sm sm:text-lg tracking-tight text-white group-hover:text-amber-200 transition-colors whitespace-nowrap">
                {config.brandName}
              </span>
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30 whitespace-nowrap shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Salon OS
              </span>
            </div>
            <p className="text-[11px] text-slate-400 hidden lg:block truncate max-w-[230px]">
              {config.tagline || "Real-Time Engine for High-Volume Salons"}
            </p>
          </div>
        </Link>

        {/* Center Nav Links (Desktop) */}
        <nav className="hidden xl:flex items-center gap-4 text-xs font-medium text-slate-300 shrink-0">
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              {item.label}
            </a>
          ))}
          <Link
            href="/partners"
            className="px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 font-semibold hover:bg-amber-500/20 transition-all flex items-center gap-1 text-xs whitespace-nowrap"
          >
            <Sparkles className="h-3 w-3 text-amber-400" />
            <span>Partner ({config.partnerCommissionPct}%)</span>
          </Link>
        </nav>

        {/* Action Buttons — Responsive zero-clip layout for 360px+ Android phones */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <Link
            href="/dev"
            className="hidden md:flex px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900/80 hover:border-amber-500/40 text-slate-300 hover:text-white text-xs font-semibold items-center gap-1 transition-all shadow-sm whitespace-nowrap"
            title="Open Developer & QA Multi-Panel Launcher"
          >
            <span>🧪 Dev</span>
          </Link>

          <Link
            href="/login"
            className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white transition-colors whitespace-nowrap"
          >
            Sign In
          </Link>

          <Link href="/register" className="shrink-0">
            <Button
              size="sm"
              className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-[11px] sm:text-xs shadow-md shadow-emerald-600/30 gap-1 h-9 sm:h-10 px-2.5 sm:px-4 min-h-[40px] whitespace-nowrap"
            >
              <span className="sm:hidden">Free Trial</span>
              <span className="hidden sm:inline">{config.heroCtaText}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
            </Button>
          </Link>

          <button
            type="button"
            aria-label="Toggle salon navigation menu"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="xl:hidden h-10 w-10 rounded-xl border border-slate-800 bg-slate-900/90 text-slate-200 flex items-center justify-center hover:border-amber-500/40 shrink-0"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Sheet (Zero Horizontal Clipping) */}
      {mobileMenuOpen && (
        <div className="xl:hidden border-t border-slate-800/80 bg-[#080c0a]/95 backdrop-blur-xl px-4 py-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800 text-xs font-semibold text-slate-200 hover:border-amber-500/40 hover:text-amber-300 flex items-center justify-center text-center"
              >
                {item.label}
              </a>
            ))}
            <a
              href="#simulator"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-800 text-xs font-semibold text-slate-200 hover:border-amber-500/40 hover:text-amber-300 flex items-center justify-center text-center"
            >
              Chair Simulator
            </a>
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
            <Link
              href="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-700 bg-slate-900 text-xs font-semibold text-white flex items-center justify-center"
            >
              Sign In
            </Link>
            <Link
              href="/partners"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 min-h-[44px] rounded-xl border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-300 flex items-center justify-center gap-1"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Partner ({config.partnerCommissionPct}%)
            </Link>
          </div>
        </div>
      )}
    </header>
  );
};
