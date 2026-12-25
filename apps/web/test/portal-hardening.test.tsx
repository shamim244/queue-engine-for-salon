import { describe, it, expect, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: mock((_url: string) => {}),
    replace: mock((_url: string) => {}),
    prefetch: mock(() => {}),
    back: mock(() => {}),
  }),
  usePathname: () => "/staff",
  useSearchParams: () => new URLSearchParams(),
}));

import StaffLayout from "../app/staff/layout";
import StaffDashboardPage from "../app/staff/page";
import OwnerPayoutsPage from "../app/owner/payouts/page";
import OwnerLinksAndPosterPage from "../app/owner/links/page";
import { AuthContext } from "../lib/auth-context";

function makeStaffAuth(salon: any = null): any {
  return {
    user: { id: "u-staff-real", username: "barber", fullName: "Barber", role: "STAFF" },
    staff: null,
    salon,
    organization: null,
    branches: [],
    token: "tok",
    isLoading: false,
    login: async () => ({ token: "tok", user: {} as any }),
    pinLogin: async () => ({ token: "tok", user: {} as any }),
    logout: async () => {},
    refreshUser: async () => {},
    setSelectedSalon: () => {},
    demoLogin: async () => {},
  };
}

describe("Wave D Portal Hardening Regression Suite", () => {
  it("eliminates cross-tenant fallbacks in /staff SSR and source files", async () => {
    const layoutHtml = renderToString(
      <AuthContext.Provider value={makeStaffAuth(null)}>
        <StaffLayout>
          <div>staff-body</div>
        </StaffLayout>
      </AuthContext.Provider>
    );
    expect(layoutHtml).not.toContain("ramesh-barber");
    expect(layoutHtml).not.toContain("salon-rural-01");
    expect(layoutHtml).not.toContain("Ramesh Traditional Barber");

    const pageHtml = renderToString(
      <AuthContext.Provider value={makeStaffAuth(null)}>
        <StaffDashboardPage />
      </AuthContext.Provider>
    );
    expect(pageHtml).not.toContain("ramesh-barber");
    expect(pageHtml).not.toContain("salon-rural-01");

    const files = [
      "apps/web/app/staff/layout.tsx",
      "apps/web/app/staff/page.tsx",
      "apps/web/app/staff/analytics/page.tsx",
      "apps/web/app/staff/preferences/page.tsx",
    ];
    for (const file of files) {
      const src = await Bun.file(file).text();
      expect(src).not.toContain("ramesh-barber");
      expect(src).not.toContain("salon-rural-01");
      expect(src).not.toContain("stylist-01");
      expect(src).not.toContain("user-staff-01");
    }
  });

  it("removes owner refetch loop deps, org-demo billing fallback, and hardcoded poster defaults", async () => {
    const ownerPageSrc = await Bun.file("apps/web/app/owner/page.tsx").text();
    expect(ownerPageSrc).toContain("inFlightRef");
    expect(ownerPageSrc).toContain("owner_dashboard");
    expect(ownerPageSrc).toContain("}, [currentSlug, cacheKey]);");

    const ownerLayoutSrc = await Bun.file("apps/web/app/owner/layout.tsx").text();
    expect(ownerLayoutSrc).toContain("}, [isSuperAdmin, user?.id, user?.role]);");
    expect(ownerLayoutSrc).toContain("adminSalonsFetchedForRef");

    const billingSrc = await Bun.file("apps/web/app/owner/billing/page.tsx").text();
    expect(billingSrc).not.toContain("org-demo");
    expect(billingSrc).not.toContain("Ramesh Traditional Grooming");

    const payoutsHtml = renderToString(
      <AuthContext.Provider value={makeStaffAuth(null)}>
        <OwnerPayoutsPage />
      </AuthContext.Provider>
    );
    expect(payoutsHtml).toBeDefined();

    const linksHtml = renderToString(
      <AuthContext.Provider value={makeStaffAuth(null)}>
        <OwnerLinksAndPosterPage />
      </AuthContext.Provider>
    );
    expect(linksHtml).not.toContain("Royal Barbers");
    expect(linksHtml).not.toContain("+91 98765 43210");
  });

  it("hardens admin reviewer identity, phone masking, fake billing data, and hidden-tab polling", async () => {
    const approvalsSrc = await Bun.file("apps/web/app/admin/payments/approvals/page.tsx").text();
    expect(approvalsSrc).not.toContain('"admin_super"');
    expect(approvalsSrc).toContain("user.id");

    const usersSrc = await Bun.file("apps/web/app/admin/users/page.tsx").text();
    expect(usersSrc).toContain("maskPhone(u.phone)");
    expect(usersSrc).not.toContain("<span>{u.phone}</span>");

    const billingSrc = await Bun.file("apps/web/app/admin/billing/page.tsx").text();
    expect(billingSrc).not.toContain("sampleTransactions");
    expect(billingSrc).not.toContain("salonpayments@icici");

    const settingsSrc = await Bun.file("apps/web/app/admin/payments/settings/page.tsx").text();
    expect(settingsSrc).not.toContain("salonpayments@icici");

    const adminPageSrc = await Bun.file("apps/web/app/admin/page.tsx").text();
    expect(adminPageSrc).not.toContain("org-aura");
    expect(adminPageSrc).toContain("inFlightRef");

    const tenantsSrc = await Bun.file("apps/web/app/admin/tenants/page.tsx").text();
    expect(tenantsSrc).not.toContain("org-aura");
    expect(tenantsSrc).toContain("[handleOpenInspect]");

    const adminLayoutSrc = await Bun.file("apps/web/app/admin/layout.tsx").text();
    expect(adminLayoutSrc).toContain("document.hidden");
    expect(adminLayoutSrc).toContain('user?.role !== "SUPER_ADMIN"');

    const compressionSrc = await Bun.file("apps/web/components/admin/compression-center.tsx").text();
    expect(compressionSrc).not.toContain("engine_token");
  });

  it("removes double-fetch from staff analytics, pathname refetch from partner layout, and empty orgId calls", async () => {
    const analyticsSrc = await Bun.file("apps/web/app/staff/analytics/page.tsx").text();
    expect(analyticsSrc).toContain("requestIdRef");
    // Only effect (2 branches) & refresh button (2 branches) call fetchAnalytics
    expect(analyticsSrc.match(/fetchAnalytics\(/g)?.length).toBe(4);

    const partnerLayoutSrc = await Bun.file("apps/web/app/partner/layout.tsx").text();
    expect(partnerLayoutSrc).toContain("}, [isPublicPage, router]);");

    const partnerPageSrc = await Bun.file("apps/web/app/partner/page.tsx").text();
    expect(partnerPageSrc).toContain("Promise.all([");

    const partnerWalletSrc = await Bun.file("apps/web/app/partner/wallet/page.tsx").text();
    expect(partnerWalletSrc).toContain("Promise.all([");

    const referralsSrc = await Bun.file("apps/web/app/owner/referrals/page.tsx").text();
    expect(referralsSrc).toContain('orgId ? api.wallets.getBalance("OWNER", orgId)');
    expect(referralsSrc).toContain("orgId ? api.referrals.getStats(");
    expect(referralsSrc).toContain('orgId ? api.wallets.getPassbook("OWNER", orgId');
  });
});
