"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  Clock,
  ExternalLink,
  Instagram,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  QrCode,
  Save,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  PhoneInput,
  parsePhoneWithCountryCode,
} from "@/components/ui/phone-input";
import {
  OwnerStorefrontShell,
  useOwnerSalonData,
} from "@/components/owner/storefront/owner-storefront-shell";

function OwnerContactSettingsContent() {
  const {
    currentSlug,
    salon,
    loading,
    saving,
    toast,
    setToast,
    saveSalonPatch,
  } = useOwnerSalonData();

  const [operatingHours, setOperatingHours] = useState("");
  const [address, setAddress] = useState("");
  const [googleMapsUrl, setGoogleMapsUrl] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCountryCode, setPhoneCountryCode] = useState("+91");
  const [whatsappPhone, setWhatsappPhone] = useState("");
  const [whatsappCountryCode, setWhatsappCountryCode] = useState("+91");
  const [sameAsCallingPhone, setSameAsCallingPhone] = useState(false);
  const [email, setEmail] = useState("");
  const [instagramHandle, setInstagramHandle] = useState("");
  const [upiPaymentId, setUpiPaymentId] = useState("");

  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!salon) return;
    setOperatingHours(
      salon.operatingHours ||
        "Mon - Sat: 8:00 AM – 9:00 PM | Sun: 8:00 AM – 2:00 PM"
    );
    setAddress(salon.address || "");
    setGoogleMapsUrl(salon.googleMapsUrl || "");

    const parsedPhone = parsePhoneWithCountryCode(salon.phone || "");
    setPhone(parsedPhone.nationalNumber);
    setPhoneCountryCode(parsedPhone.countryCode);

    const parsedWA = parsePhoneWithCountryCode(
      salon.whatsappPhone || salon.phone || ""
    );
    setWhatsappPhone(parsedWA.nationalNumber);
    setWhatsappCountryCode(parsedWA.countryCode);
    setSameAsCallingPhone(
      Boolean(salon.whatsappPhone && salon.phone && salon.whatsappPhone === salon.phone)
    );

    setEmail(salon.email || "");
    setInstagramHandle(salon.instagramHandle || "");
    setUpiPaymentId(salon.upiPaymentId || "");
  }, [salon]);

  // Client-Side NPCI UPI QR Code Generation (Zero Server Waste)
  useEffect(() => {
    if (!upiPaymentId || !upiPaymentId.includes("@") || !qrCanvasRef.current)
      return;
    const upiUri = `upi://pay?pa=${encodeURIComponent(
      upiPaymentId.trim()
    )}&pn=${encodeURIComponent(salon?.name?.trim() || "Salon")}&cu=INR`;
    QRCode.toCanvas(qrCanvasRef.current, upiUri, {
      width: 140,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    }).catch(() => {});
  }, [upiPaymentId, salon?.name]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanPhoneDigits = phone.trim().replace(/\D/g, "").slice(0, 10);
    const formattedPhone = cleanPhoneDigits
      ? `${phoneCountryCode}${cleanPhoneDigits}`
      : "";

    const cleanWADigits = sameAsCallingPhone
      ? cleanPhoneDigits
      : whatsappPhone.trim().replace(/\D/g, "").slice(0, 10);
    const formattedWA = sameAsCallingPhone
      ? formattedPhone
      : cleanWADigits
      ? `${whatsappCountryCode}${cleanWADigits}`
      : "";

    await saveSalonPatch(
      {
        operatingHours: operatingHours.trim(),
        address: address.trim(),
        googleMapsUrl: googleMapsUrl.trim(),
        phone: formattedPhone,
        whatsappPhone: formattedWA,
        email: email.trim(),
        instagramHandle: instagramHandle.trim(),
        upiPaymentId: upiPaymentId.trim(),
      },
      "Contact details, business hours & UPI saved!"
    );
  };

  return (
    <OwnerStorefrontShell
      currentSlug={currentSlug}
      title="Contact, Hours & UPI"
      badgeText="Reach & Checkout"
      description={
        <>
          Configure opening hours display, phone/WhatsApp links, directions, and UPI merchant VPA for{" "}
          <code className="text-amber-300 font-mono">/s/{currentSlug}</code>.
        </>
      }
      icon={<Phone className="h-6 w-6 text-emerald-400" />}
      loading={loading}
      loadingText="Loading contact & UPI details..."
      saving={saving}
      saveLabel="Save Contact & UPI"
      onSave={() => handleSave()}
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      <form onSubmit={handleSave} className="space-y-6">
        <Card className="border border-slate-800 bg-slate-900/60 shadow-xl">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-blue-400" />
              <CardTitle className="text-base text-white">
                Operating Hours &amp; Contact Details
              </CardTitle>
            </div>
            <CardDescription className="text-xs text-slate-400">
              Provide direct contact, Google Maps navigation, and UPI payment details for customers.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-blue-400" />
                  <span>Opening Hours</span>
                </label>
                <Input
                  value={operatingHours}
                  onChange={(e) => setOperatingHours(e.target.value)}
                  placeholder="e.g. Mon - Sat: 8:00 AM – 9:00 PM | Sun: 8:00 AM – 2:00 PM"
                  className="bg-slate-950 border-slate-800"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-amber-400" />
                  <span>Physical Address</span>
                </label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. Near Main Market, Central Point"
                  className="bg-slate-950 border-slate-800"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Phone Number (For Direct Calling)</span>
                </label>
                <PhoneInput
                  value={phone}
                  onChange={(val) => {
                    setPhone(val);
                    if (sameAsCallingPhone) setWhatsappPhone(val);
                  }}
                  countryCode={phoneCountryCode}
                  onCountryCodeChange={(code) => {
                    setPhoneCountryCode(code);
                    if (sameAsCallingPhone) setWhatsappCountryCode(code);
                  }}
                  placeholder="9876543210"
                  showDigitCounter={true}
                  disabled={saving}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                    <span>WhatsApp Chat Number</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer text-xs text-amber-300 hover:text-amber-200">
                    <input
                      type="checkbox"
                      checked={sameAsCallingPhone}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSameAsCallingPhone(checked);
                        if (checked) {
                          setWhatsappPhone(phone);
                          setWhatsappCountryCode(phoneCountryCode);
                        }
                      }}
                      className="rounded border-slate-700 bg-slate-800 text-amber-500 focus:ring-amber-500 w-3.5 h-3.5 cursor-pointer"
                    />
                    <span>Same as Calling Phone</span>
                  </label>
                </div>

                {sameAsCallingPhone ? (
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300 flex items-center justify-between">
                    <span className="font-mono text-emerald-400">
                      {phoneCountryCode} {phone || "Not set yet"}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[10px] border-emerald-500/30 text-emerald-400 bg-emerald-500/10"
                    >
                      Synced with Calling Phone
                    </Badge>
                  </div>
                ) : (
                  <PhoneInput
                    value={whatsappPhone}
                    onChange={setWhatsappPhone}
                    countryCode={whatsappCountryCode}
                    onCountryCodeChange={setWhatsappCountryCode}
                    placeholder="9876543210"
                    showDigitCounter={true}
                    disabled={saving}
                  />
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-purple-400" />
                  <span>Contact Email</span>
                </label>
                <Input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contact@rameshbarber.com"
                  className="bg-slate-950 border-slate-800"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                  <Instagram className="h-3.5 w-3.5 text-pink-400" />
                  <span>Instagram Handle</span>
                </label>
                <Input
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  placeholder="@rameshbarber"
                  className="bg-slate-950 border-slate-800"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-blue-400" />
                    <span>Google Maps Directions URL</span>
                  </label>
                  {googleMapsUrl && (
                    <a
                      href={googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1 font-semibold transition-colors"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Test Directions Link ↗</span>
                    </a>
                  )}
                </div>
                <Input
                  value={googleMapsUrl}
                  onChange={(e) => setGoogleMapsUrl(e.target.value)}
                  placeholder="https://maps.google.com/?q=... or https://goo.gl/maps/..."
                  className="bg-slate-950 border-slate-800"
                />
              </div>

              <div className="space-y-2 md:col-span-2 p-4 rounded-2xl bg-slate-950/70 border border-slate-800">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                    <QrCode className="h-4 w-4 text-amber-400" />
                    <span>Salon UPI Payment ID (VPA)</span>
                  </label>
                  {upiPaymentId && upiPaymentId.includes("@") && (
                    <Badge className="bg-emerald-500/15 border-emerald-500/40 text-emerald-300 text-[10px] w-fit">
                      ✓ Valid NPCI UPI Format
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
                  <div className="sm:col-span-2 space-y-2">
                    <Input
                      value={upiPaymentId}
                      onChange={(e) =>
                        setUpiPaymentId(e.target.value.trim().toLowerCase())
                      }
                      placeholder="e.g. rameshsalon@okhdfcbank or 9876543210@upi"
                      className="bg-slate-900 border-slate-700 text-sm font-mono"
                    />
                    <p className="text-[11px] text-slate-400">
                      Used for zero-fee direct customer payments on counter billing &amp; mirror displays.
                    </p>
                  </div>

                  <div className="flex flex-col items-center justify-center p-3 rounded-xl bg-slate-900 border border-slate-800 text-center">
                    {upiPaymentId && upiPaymentId.includes("@") ? (
                      <div className="space-y-1.5 flex flex-col items-center">
                        <div className="p-1.5 bg-white rounded-lg shadow-md">
                          <canvas
                            ref={qrCanvasRef}
                            className="block w-24 h-24 sm:w-28 sm:h-28"
                          />
                        </div>
                        <span className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider">
                          Live Scannable QR
                        </span>
                      </div>
                    ) : (
                      <div className="py-4 text-slate-500 text-center space-y-1">
                        <QrCode className="h-8 w-8 mx-auto opacity-40 text-slate-400" />
                        <p className="text-[10px] text-slate-400">
                          Enter a valid UPI ID (must contain @) to preview QR
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={saving}
            className="min-h-[44px] bg-amber-500 hover:bg-amber-600 text-slate-950 font-black px-6 rounded-xl shadow-xl shadow-amber-500/20 gap-2"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? "Saving Changes..." : "Save Contact & UPI"}</span>
          </Button>
        </div>
      </form>
    </OwnerStorefrontShell>
  );
}

export default function OwnerStorefrontContactPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-500">
          Loading Contact &amp; UPI Settings...
        </div>
      }
    >
      <OwnerContactSettingsContent />
    </Suspense>
  );
}
