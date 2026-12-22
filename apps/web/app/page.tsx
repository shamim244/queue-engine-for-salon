import React from "react";
import { getLandingConfig } from "@/lib/landing-config";
import { LandingNavbar } from "@/components/landing/navbar";
import { LandingFooter } from "@/components/landing/footer";
import { SalonBackgroundPattern } from "@/components/landing/salon-vector-art";
import { MotionPreferenceProvider } from "@/components/landing/motion-preference-provider";
import {
  TEMPLATE_DEFINITIONS,
  SECTION_REGISTRY,
  type TemplateId,
  type SectionId,
} from "@/components/landing/registry";

export default async function MarketingHomePage() {
  const config = await getLandingConfig();

  // Validate active template or fallback safely
  const templateKey = config.activeTemplate as TemplateId;
  const template = TEMPLATE_DEFINITIONS[templateKey] || TEMPLATE_DEFINITIONS["2_5D_SCROLL"];
  const HeroComponent = template.heroComponent;

  // Resolve enabled modular sections (preserves admin selection or template defaults)
  const enabledSections = new Set<string>(
    config.enabledSections && config.enabledSections.length > 0
      ? config.enabledSections
      : template.defaultSections
  );

  return (
    <MotionPreferenceProvider>
      <div className="min-h-screen bg-[#070b09] text-slate-100 flex flex-col justify-between relative selection:bg-emerald-500 selection:text-slate-950 overflow-x-hidden">
        {/* Global Illustrated Salon Vector Wallpaper Pattern (Never Just a Solid Color) */}
        <SalonBackgroundPattern opacity={0.14} className="fixed inset-0 z-0 pointer-events-none" />

        {/* 1. Global Navigation Header */}
        <LandingNavbar config={config} />

        {/* 2. Dynamic Modular Main Flow */}
        <main className="flex-1 relative z-10">
          {/* Dynamic Hero based on Active Template */}
          <HeroComponent config={config} />

          {/* Dynamic Modular Section Pipeline */}
          {template.defaultSections.map((sectionId) => {
            if (!enabledSections.has(sectionId)) return null;
            const SectionComponent = SECTION_REGISTRY[sectionId];
            if (!SectionComponent) return null;
            return <SectionComponent key={sectionId} config={config} />;
          })}
        </main>

        {/* 3. Global Brand Footer */}
        <LandingFooter config={config} />
      </div>
    </MotionPreferenceProvider>
  );
}
