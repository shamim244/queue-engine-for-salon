import { describe, it, expect } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { SmartPicture, resolveMobileImageUrl } from "../components/ui/smart-picture";

describe("Enterprise Multi-Format Image Delivery (<SmartPicture />)", () => {
  it("renders AVIF -> WebP -> JPG (no JXL) for general images", () => {
    const html = renderToString(
      <SmartPicture
        src="/landing/hero_salon_station_2_5d.jpg"
        alt="Hero preview"
        role="general"
      />
    );

    expect(html).toContain("<picture");
    expect(html).toContain('type="image/avif"');
    expect(html).toContain('type="image/webp"');
    expect(html).not.toContain('type="image/jxl"');
    expect(html).toContain('src="/landing/hero_salon_station_2_5d.jpg"');
  });

  it("renders AVIF -> JXL -> WebP -> PNG for catalog showcase images", () => {
    const html = renderToString(
      <SmartPicture
        src="/landing/snaps/services-menu.png"
        alt="Services catalog"
        role="catalog"
      />
    );

    expect(html).toContain('type="image/avif"');
    expect(html).toContain('type="image/jxl"');
    expect(html).toContain('type="image/webp"');
    expect(html).toContain('src="/landing/snaps/services-menu.png"');
  });

  it("honors Admin kill-switches cleanly and falls back to stable WebP or base JPG/PNG", () => {
    const avifDisabledHtml = renderToString(
      <SmartPicture
        src="/landing/hero_salon_station_2_5d.jpg"
        alt="No AVIF"
        role="general"
        policyOverride={{ enableAvifDelivery: false, enableWebpDelivery: true }}
      />
    );
    expect(avifDisabledHtml).not.toContain('type="image/avif"');
    expect(avifDisabledHtml).toContain('type="image/webp"');

    const allModernDisabledHtml = renderToString(
      <SmartPicture
        src="/landing/hero_salon_station_2_5d.jpg"
        alt="JPG baseline"
        role="catalog"
        policyOverride={{ enableAvifDelivery: false, enableWebpDelivery: false, enableJxlCatalog: false }}
      />
    );
    expect(allModernDisabledHtml).not.toContain("<picture");
    expect(allModernDisabledHtml).toContain('src="/landing/hero_salon_station_2_5d.jpg"');
  });

  it("resolves native WebP URLs for Flutter Android mobile consumption", () => {
    expect(resolveMobileImageUrl("/landing/barber_chair.jpg")).toBe("/landing/barber_chair.webp");
    expect(resolveMobileImageUrl("/landing/barber_chair.jpg", false)).toBe("/landing/barber_chair.jpg");
  });
});
