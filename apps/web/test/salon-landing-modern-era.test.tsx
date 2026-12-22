import { describe, it, expect, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { DEFAULT_LANDING_CONFIG } from "../lib/landing-config";

// Mock next/navigation
mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: mock((_url: string) => {}),
    replace: mock((_url: string) => {}),
    prefetch: mock(() => {}),
    back: mock(() => {}),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(""),
}));

describe("Modern 2026 Salon UI Suite (TDD - 21st.dev & Magic UI Inspired)", () => {
  it("should render SalonCrowdHero with animated crowd lanes, chaos vs queued toggle, live signals, and SVG dispatch", async () => {
    const { SalonCrowdHero } = await import("../components/landing/salon-crowd-hero");

    const html = renderToString(
      <SalonCrowdHero config={DEFAULT_LANDING_CONFIG} />
    );

    // Assert live crowd simulation features & animation lanes
    expect(html).toContain("Live Weekend Walk-In Stream");
    expect(html).toContain("Amit Sharma");
    expect(html).toContain("Ticket #104");
    expect(html).toContain("Stepping out for Chai");
    expect(html).toContain("Ramesh Kumar");
    expect(html).toContain("Chair #1 Active");
    expect(html).toContain("Vikram");
    expect(html).toContain("Sunday Rush: Queue Engine On");
    expect(html).toContain("Without Queue Engine");
    expect(html).toContain("crowd-walker-item");
    expect(html).toContain("data-dispatch-arc");
  });

  it("should render SalonGlassFolders with frosted glassmorphism, interactive tabs, and fanned-out services", async () => {
    const { SalonGlassFolders } = await import("../components/landing/salon-glass-folders");

    const html = renderToString(
      <SalonGlassFolders config={DEFAULT_LANDING_CONFIG} />
    );

    // Assert glass folder categories and services
    expect(html).toContain("Signature Cuts &amp; Fades");
    expect(html).toContain("Spa &amp; Skin Rituals");
    expect(html).toContain("Royal VIP Grooming");
    expect(html).toContain("Classic Fade");
    expect(html).toContain("Beard Sculpting");
    expect(html).toContain("Keratin Hair Spa");
    expect(html).toContain("₹");
    expect(html).toContain("Frosted Glass Vault");
    expect(html).toContain('data-folder-pocket="true"');
    expect(html).toContain("data-fanned-card");
    expect(html).toContain("Tap Folder to Fan Cards");
  });

  it("should render SalonProductRail with tactile sliding rail, station hardware, and 1D physics", async () => {
    const { SalonProductRail } = await import("../components/landing/salon-product-rail");

    const html = renderToString(
      <SalonProductRail config={DEFAULT_LANDING_CONFIG} />
    );

    // Assert rail gallery items and salon equipment
    expect(html).toContain("Salon Hardware &amp; Station Rail");
    expect(html).toContain("Hydraulic Chair Bay");
    expect(html).toContain("Mirror Stylist Touchpad");
    expect(html).toContain("Acrylic Door QR Stand");
    expect(html).toContain("Waiting Lounge 65″ OLED Departure TV");
    expect(html).toContain("0% Fee NPCI Soundbox Counter");
    expect(html).toContain("Interactive Rail Gallery");
    expect(html).toContain('data-rail-track="true"');
    expect(html).toContain('data-rail-bracket="true"');
    expect(html).toContain("Slide Rail Left");
    expect(html).toContain("Slide Rail Right");
    expect(html).toContain("Lift &amp; Inspect");
    expect(html).toContain('loading="lazy"');
  });

  it("should render SalonAppSnapsShowcase with real captured route screens and live route CTAs", async () => {
    const { SalonAppSnapsShowcase } = await import("../components/landing/salon-app-snaps");

    const html = renderToString(
      <SalonAppSnapsShowcase config={DEFAULT_LANDING_CONFIG} />
    );

    expect(html).toContain("Live Service Screens");
    expect(html).toContain("/landing/snaps/tv-lounge.png");
    expect(html).toContain("/landing/snaps/queue-live.png");
    expect(html).toContain("/landing/snaps/services-menu.png");
    expect(html).toContain("/landing/snaps/booking-flow.png");
    expect(html).toContain("/landing/snaps/staff-station.png");
    expect(html).toContain("Live TV Mirror");
    expect(html).toContain("Customer Pocket Ticket");
    expect(html).toContain("Stylist Chair Pad");
    expect(html).toContain("Advance Slot Booking");
    expect(html).toContain("Customer Pass (/me)");
    expect(html).toContain("Inspect Live Screen");
    expect(html).toContain("/s/ramesh-barber/tv");
    expect(html).toContain("/s/ramesh-barber/queue");
    expect(html).toContain("/s/ramesh-barber/book");
    expect(html).toContain('loading="lazy"');
  });

  it("should render SalonFeaturesSection with role filter tabs and salon engine capabilities", async () => {
    const { SalonFeaturesSection } = await import("../components/landing/salon-features-section");

    const html = renderToString(
      <SalonFeaturesSection config={DEFAULT_LANDING_CONFIG} />
    );

    expect(html).toContain("Complete Salon Operating System");
    expect(html).toContain("Salon Owners");
    expect(html).toContain("Barbers &amp; Stylists");
    expect(html).toContain("Walk-In Customers");
    expect(html).toContain("Security &amp; Architecture");
    expect(html).toContain("Zero-Server-Waste Client Timers");
    expect(html).toContain("Sub-50ms Catalog &amp; Gzip");
    expect(html).toContain("Multi-Tenant RBAC &amp; Bcrypt PIN");
    expect(html).toContain("0% Fee Direct UPI QR");
    expect(html).toContain("Dual-Tone Web Audio Chimes");
  });

  it("should render SalonTestimonialsSection with owner and customer filterable reviews", async () => {
    const { SalonTestimonialsSection } = await import("../components/landing/salon-testimonials-section");

    const html = renderToString(
      <SalonTestimonialsSection config={DEFAULT_LANDING_CONFIG} />
    );

    expect(html).toContain("Trusted Across Indian Neighborhood Salons");
    expect(html).toContain("All Stories");
    expect(html).toContain("Salon Owners");
    expect(html).toContain("Walk-In Customers");
    expect(html).toContain("Royal Cuts Mens Studio");
    expect(html).toContain("Star Glow Unisex Salon");
    expect(html).toContain("Zero walkout frustration");
    expect(html).toContain("Chai-break alert saved my Sunday");
  });
});
