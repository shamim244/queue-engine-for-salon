"use client";

import React, { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Store,
  Check,
  ArrowRight,
  QrCode,
  Tv,
  Armchair,
  ExternalLink,
  ChevronLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { api, setAuthToken } from "@/lib/api";
import { resolveAuthRedirect } from "@/components/auth-guard";
import { UniversalSalonOnboardingWizard } from "@/components/onboarding/universal-onboarding-wizard";

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Mode: "customer" vs "owner" (supports both with mode switcher)
  const [accountType, setAccountType] = useState<"customer" | "owner">(
    searchParams.get("role") === "customer" || searchParams.get("type") === "customer"
      ? "customer"
      : "owner"
  );

  useEffect(() => {
    const ref = searchParams.get("ref") || searchParams.get("partner");
    if (ref && typeof document !== "undefined") {
      const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toUTCString();
      document.cookie = `partner_ref=${encodeURIComponent(ref.trim().toUpperCase())}; path=/; expires=${expires}; SameSite=Lax`;
    }
  }, [searchParams]);

  // Customer registration state
  const [custFullName, setCustFullName] = useState("");
  const [custCountryCode, setCustCountryCode] = useState("+91");
  const [custPhone, setCustPhone] = useState("");
  const [custUsername, setCustUsername] = useState("");
  const [custEmail, setCustEmail] = useState("");
  const [custPassword, setCustPassword] = useState("");
  const [custLoading, setCustLoading] = useState(false);
  const [custError, setCustError] = useState<string | null>(null);

  const [successData, setSuccessData] = useState<{
    slug: string;
    salonName: string;
    token?: string;
  } | null>(null);

  const handleCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustError(null);
    if (!custFullName.trim()) {
      setCustError("Full name is required");
      return;
    }
    const cleanDigits = custPhone.replace(/\D/g, "");
    if (!cleanDigits || cleanDigits.length !== 10) {
      setCustError("Please enter an exact 10-digit mobile number.");
      return;
    }
    if (!custPassword || custPassword.length < 6) {
      setCustError("Password must be at least 6 characters long");
      return;
    }

    setCustLoading(true);
    try {
      const resp = await api.auth.registerCustomer({
        name: custFullName.trim(),
        phone: `${custCountryCode}${cleanDigits}`,
        username: custUsername.trim() || undefined,
        email: custEmail.trim() || undefined,
        password: custPassword,
      });

      if (resp.success && resp.token) {
        setAuthToken(resp.token);
        const redirectParam = searchParams.get("redirect");
        router.push(resolveAuthRedirect(redirectParam, "CUSTOMER"));
      } else {
        setCustError(resp.message || "Failed to create account. Please try again.");
      }
    } catch (err: any) {
      setCustError(err.message || "Failed to create customer account");
    } finally {
      setCustLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between p-4 sm:p-8">
      {/* Header */}
      <header className="max-w-3xl mx-auto w-full pt-4 pb-8 flex items-center justify-between border-b border-slate-800">
        <Link href="/" className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center font-bold text-white shadow-md shadow-blue-500/20">
            EQ
          </div>
          <div>
            <h1 className="font-extrabold text-sm sm:text-base text-white">Engine Que</h1>
            <p className="text-[11px] text-slate-400">Salon Registration Portal</p>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="text-xs text-slate-400 hover:text-white flex items-center gap-1 transition-colors px-2 py-1"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
          <Link
            href={accountType === "owner" ? "/salon/login" : "/login"}
            className="px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-200"
          >
            Sign In
          </Link>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-3xl mx-auto w-full py-8 sm:py-12 flex-1">
        {/* Account Mode Switcher */}
        {!successData && (
          <div className="flex justify-center mb-8">
            <div className="p-1 rounded-2xl bg-slate-900 border border-slate-800 flex gap-1 shadow-xl">
              <button
                type="button"
                onClick={() => setAccountType("customer")}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                  accountType === "customer"
                    ? "bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                👤 Customer Account
              </button>
              <button
                type="button"
                onClick={() => setAccountType("owner")}
                className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                  accountType === "owner"
                    ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                💈 Salon Owner / Barber
              </button>
            </div>
          </div>
        )}

        {accountType === "customer" && !successData ? (
          /* Customer Registration Form */
          <div className="rounded-3xl border border-slate-800 bg-slate-900/60 p-6 sm:p-10 shadow-2xl space-y-6">
            <div className="text-center max-w-md mx-auto space-y-2 pb-4 border-b border-slate-800">
              <Badge variant="warning" className="text-xs">
                FREQUENT GROOMER PROFILE
              </Badge>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Create Customer Account
              </h2>
              <p className="text-xs text-slate-400">
                Save your favorite haircut specs, get real-time WhatsApp ticket alerts, and earn loyalty stamps for free cuts!
              </p>
            </div>

            {custError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                {custError}
              </div>
            )}

            <form onSubmit={handleCustomerSubmit} className="space-y-4 max-w-md mx-auto">
              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Full Name *
                </label>
                <Input
                  placeholder="e.g. Vikram Sharma"
                  value={custFullName}
                  onChange={(e) => setCustFullName(e.target.value)}
                  maxLength={80}
                  required
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Mobile Number (For Ticket Chimes & SMS) *
                </label>
                <PhoneInput
                  value={custPhone}
                  onChange={(cleanDigits) => {
                    setCustPhone(cleanDigits);
                    if (custError) setCustError(null);
                  }}
                  countryCode={custCountryCode}
                  onCountryCodeChange={setCustCountryCode}
                  placeholder="9876543210"
                  showDigitCounter={true}
                  required
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  You can use this phone number to sign in anytime without needing a username.
                </span>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Username (Optional)
                </label>
                <Input
                  placeholder="e.g. vikram_sharma"
                  value={custUsername}
                  onChange={(e) => setCustUsername(e.target.value)}
                  maxLength={40}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Email Address (Optional)
                </label>
                <Input
                  type="email"
                  placeholder="vikram@example.com"
                  value={custEmail}
                  onChange={(e) => setCustEmail(e.target.value)}
                  maxLength={120}
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-300 block mb-1">
                  Account Password *
                </label>
                <Input
                  type="password"
                  placeholder="Minimum 6 characters"
                  value={custPassword}
                  onChange={(e) => setCustPassword(e.target.value)}
                  required
                  minLength={6}
                  maxLength={80}
                />
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={custLoading}
                className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-black text-sm h-12 rounded-xl shadow-lg shadow-amber-500/20 mt-2"
              >
                {custLoading ? "Creating Profile..." : "🎟️ Create Account & Open My Portal"}
              </Button>

              <div className="text-center pt-2 text-xs text-slate-400">
                Already have an account?{" "}
                <Link href="/login" className="text-amber-400 hover:underline font-bold">
                  Sign In
                </Link>
              </div>
            </form>
          </div>
        ) : successData ? (
          /* Success Screen */
          <div className="rounded-3xl border border-emerald-500/40 bg-gradient-to-b from-emerald-950/20 to-slate-900/80 p-6 sm:p-10 shadow-2xl animate-in fade-in duration-300">
            <div className="text-center max-w-lg mx-auto mb-8">
              <div className="h-14 w-14 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4 border border-emerald-500/30">
                <Check className="h-8 w-8 stroke-[3]" />
              </div>
              <Badge variant="success" className="mb-2">Provisioned &amp; Ready</Badge>
              <h2 className="text-2xl sm:text-3xl font-black text-white">
                {successData.salonName} is Live!
              </h2>

              <p className="text-xs sm:text-sm text-slate-300 mt-2">
                Your queue engine is operational. Your printable door QR and mirror station are active.
              </p>
            </div>

            {/* Launch Links Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
              <Link
                href={`/owner?salon=${successData.slug}`}
                className="p-4 rounded-xl border border-blue-500/30 bg-blue-950/20 hover:bg-blue-950/40 transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-blue-600/20 text-blue-400 flex items-center justify-center font-bold">
                    👑
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm group-hover:text-blue-300 transition-colors">
                      Owner Command Hub
                    </h4>
                    <p className="text-[11px] text-slate-400">Manage roster, billing, PINs</p>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-blue-400 group-hover:translate-x-1 transition-transform" />
              </Link>

              <Link
                href={`/s/${successData.slug}/station`}
                className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 hover:bg-emerald-950/40 transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                    <Armchair className="h-5 w-5 text-emerald-400" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm group-hover:text-emerald-300 transition-colors">
                      Barber Chair Station
                    </h4>
                    <p className="text-[11px] text-slate-400">Mirror tablet quick PIN UI</p>
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-emerald-400" />
              </Link>

              <Link
                href={`/s/${successData.slug}`}
                target="_blank"
                className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 hover:bg-slate-800 transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-slate-800 text-sky-400 flex items-center justify-center">
                    <QrCode className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm group-hover:text-sky-300 transition-colors">
                      Door QR Check-In
                    </h4>
                    <p className="text-[11px] text-slate-400">Customer scan &amp; walk-in</p>
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-slate-400" />
              </Link>

              <Link
                href={`/s/${successData.slug}/tv`}
                target="_blank"
                className="p-4 rounded-xl border border-slate-800 bg-slate-900/60 hover:bg-slate-800 transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-slate-800 text-rose-400 flex items-center justify-center">
                    <Tv className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-white text-sm group-hover:text-rose-300 transition-colors">
                      Lobby TV Display
                    </h4>
                    <p className="text-[11px] text-slate-400">Airport departure board</p>
                  </div>
                </div>
                <ExternalLink className="h-4 w-4 text-slate-400" />
              </Link>
            </div>

            <div className="text-center pt-4 border-t border-slate-800 flex flex-wrap items-center justify-center gap-4">
              <Link href={`/owner?salon=${successData.slug}`}>
                <Button size="lg" className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold px-8 shadow-lg shadow-blue-600/30">
                  Launch Owner Hub &rarr;
                </Button>
              </Link>
              {custUsername && (
                <Link href={`/salon/login?tab=owner&identifier=${encodeURIComponent(custUsername)}`}>
                  <Button size="lg" variant="outline" className="border-amber-500/40 text-amber-300 hover:bg-amber-500/10 font-bold px-6 gap-2">
                    <span>Sign In with @{custUsername}</span>
                    <ExternalLink className="w-4 h-4" />
                  </Button>
                </Link>
              )}
              <Button
                variant="outline"
                onClick={() => setSuccessData(null)}
                className="border-slate-700 text-slate-300"
              >
                Register Another Salon
              </Button>
            </div>
          </div>
        ) : (
          /* Universal Salon Onboarding Wizard (PUBLIC mode) */
          <div className="space-y-4">
            <div className="text-center mb-6 pb-4 border-b border-slate-800">
              <Badge variant="purple" className="mb-2 text-xs">Self-Service Onboarding</Badge>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Register Your Salon
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-md mx-auto">
                Launch your salon queue engine in 3 minutes. Zero setup fee.
              </p>
            </div>
            <UniversalSalonOnboardingWizard mode="PUBLIC" />
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="max-w-3xl mx-auto w-full pt-6 pb-2 text-center text-xs text-slate-500 border-t border-slate-800/60 flex flex-col sm:flex-row justify-between items-center gap-3">
        <div>Engine Que System &copy; 2026. All rights reserved.</div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/" className="hover:text-slate-300">
            Home
          </Link>
          <Link href="/salon/login" className="hover:text-slate-300">
            Salon Portal
          </Link>
          <Link href="/login" className="hover:text-slate-300">
            Customer Lounge
          </Link>
          <Link href="/partner/login" className="hover:text-slate-300">
            Partner
          </Link>
          <Link href="/hq/login" className="hover:text-slate-300">
            HQ Admin
          </Link>
          <Link href="/dev" className="hover:text-slate-300">
            Dev Launcher
          </Link>
        </div>
      </footer>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-white">Loading registration...</div>}>
      <RegisterContent />
    </Suspense>
  );
}
