import { describe, it, expect, mock, beforeEach } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";

let currentPathname = "/owner";

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: mock((_url: string) => {}),
    replace: mock((_url: string) => {}),
    prefetch: mock(() => {}),
    back: mock(() => {}),
  }),
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(),
}));

import OwnerLayout from "../app/owner/layout";
import StaffLayout from "../app/staff/layout";
import PartnerLayout from "../app/partner/layout";
import { AuthContext } from "../lib/auth-context";

function makeAuth(role: string): any {
  return {
    user: {
      id: `user-${role.toLowerCase()}`,
      username: `test_${role.toLowerCase()}`,
      fullName: `Test ${role}`,
      role,
    },
    salon: {
      id: "salon-test-01",
      slug: "test-salon",
      name: "Test Salon Branch",
      stylists: [{ id: "stylist-1", name: "Ramesh" }],
    },
    staff:
      role === "STAFF"
        ? { id: "stylist-1", name: "Ramesh Kumar", avgDurationMinutes: 20 }
        : null,
    organization: null,
    branches: [],
    token: `mock-token-${role.toLowerCase()}`,
    isLoading: false,
    login: async () => ({ token: "mock", user: {} as any }),
    pinLogin: async () => ({ token: "mock", user: {} as any }),
    logout: async () => {},
    refreshUser: async () => {},
    setSelectedSalon: () => {},
    demoLogin: async () => {},
  };
}

const OWNER_FORBIDDEN_CHROME = [
  "Salon Owner",
  "Active Branch &amp; Mode",
  "Launch Chair UI",
  "Live Station",
  "Staff &amp; Users",
  "Services &amp; Catalog",
  "Appointment Policy",
  "Storefront &amp; Settings",
  "Coupon Codes",
  "Owner Referrals",
  "Client Loyalty",
  "Bank Payouts (97%)",
  "Subscription &amp; Tier",
  "Print Mirror Posters",
  "Bun Core 3001",
  "owner-child-secret",
];

const STAFF_FORBIDDEN_CHROME = [
  "Staff Station",
  "Assigned Branch",
  "10-Min Chai Break",
  "Today&#x27;s Shift Billing",
  "My Chair &amp; Queue",
  "Shift Analytics",
  "Mirror Tablet Station",
  "General Settings",
  "Lounge TV Board",
  "Client Storefront",
  "staff-child-secret",
];

const PARTNER_FORBIDDEN_CHROME = [
  "EngineQue",
  "Growth &amp; Affiliate HQ",
  "Available Balance",
  "Assisted Onboard",
  "Referred Salons",
  "Wallet &amp; Payout",
  "Pitch Kit CMS",
  "Bank &amp; Profile",
  "Open partner navigation menu",
  "Profile &amp; Bank Settings",
  "Partner Performance Cockpit",
  "EngineQue Partner v2.4",
  "Live Sync",
  "partner-child-secret",
  "AFFILIATE",
  "PARTNER",
  "SUPER_ADMIN",
  "SALON_OWNER",
  "STAFF",
  "CUSTOMER",
];

describe("Portal Shell Isolation", () => {
  beforeEach(() => {
    currentPathname = "/owner";
  });

  it("hides all OwnerLayout chrome from CUSTOMER users", () => {
    currentPathname = "/owner";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("CUSTOMER")}>
        <OwnerLayout>
          <div>owner-child-secret</div>
        </OwnerLayout>
      </AuthContext.Provider>
    );

    for (const label of OWNER_FORBIDDEN_CHROME) {
      expect(html).not.toContain(label);
    }
  });

  it("hides all OwnerLayout chrome from STAFF users", () => {
    currentPathname = "/owner";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("STAFF")}>
        <OwnerLayout>
          <div>owner-child-secret</div>
        </OwnerLayout>
      </AuthContext.Provider>
    );

    for (const label of OWNER_FORBIDDEN_CHROME) {
      expect(html).not.toContain(label);
    }
  });

  it("renders OwnerLayout navigation cleanly for SALON_OWNER", () => {
    currentPathname = "/owner";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("SALON_OWNER")}>
        <OwnerLayout>
          <div>owner-child-content</div>
        </OwnerLayout>
      </AuthContext.Provider>
    );

    expect(html).toContain("owner-child-content");
    expect(html).toContain("Salon Owner");
    expect(html).toContain("Test Salon Branch");
    expect(html).toContain("Live Station");
    expect(html).toContain("Staff &amp; Users");
    expect(html).toContain("Services &amp; Catalog");
    expect(html).toContain("Bank Payouts (97%)");
    expect(html).not.toContain("Active Branch &amp; Mode");
    expect(html).not.toContain("Switch Branch Location");
    expect(html).not.toContain("Select Branch");
  });

  it("keeps /owner/login bypass untouched", () => {
    currentPathname = "/owner/login";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("CUSTOMER")}>
        <OwnerLayout>
          <div>owner-login-form</div>
        </OwnerLayout>
      </AuthContext.Provider>
    );

    expect(html).toContain("owner-login-form");
    expect(html).not.toContain("Live Station");
  });

  it("hides all StaffLayout chrome from CUSTOMER users", () => {
    currentPathname = "/staff";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("CUSTOMER")}>
        <StaffLayout>
          <div>staff-child-secret</div>
        </StaffLayout>
      </AuthContext.Provider>
    );

    for (const label of STAFF_FORBIDDEN_CHROME) {
      expect(html).not.toContain(label);
    }
  });

  it("renders StaffLayout navigation cleanly for STAFF", () => {
    currentPathname = "/staff";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("STAFF")}>
        <StaffLayout>
          <div>staff-child-content</div>
        </StaffLayout>
      </AuthContext.Provider>
    );

    expect(html).toContain("staff-child-content");
    expect(html).toContain("Staff Station");
    expect(html).toContain("My Chair &amp; Queue");
    expect(html).toContain("Shift Analytics");
    expect(html).toContain("10-Min Chai Break");
  });

  it("keeps /staff/login bypass untouched", () => {
    currentPathname = "/staff/login";
    const html = renderToString(
      <AuthContext.Provider value={makeAuth("CUSTOMER")}>
        <StaffLayout>
          <div>staff-login-form</div>
        </StaffLayout>
      </AuthContext.Provider>
    );

    expect(html).toContain("staff-login-form");
    expect(html).not.toContain("My Chair &amp; Queue");
  });

  it("hides all PartnerLayout chrome and internal strings when unauthenticated on /partner", () => {
    currentPathname = "/partner";
    const html = renderToString(
      <PartnerLayout>
        <div>partner-child-secret</div>
      </PartnerLayout>
    );

    for (const label of PARTNER_FORBIDDEN_CHROME) {
      expect(html).not.toContain(label);
    }
    expect(html).toContain("Verifying session...");
  });

  it("keeps /partner/login and /partner/join public bypasses untouched", () => {
    currentPathname = "/partner/login";
    const loginHtml = renderToString(
      <PartnerLayout>
        <div>partner-login-form</div>
      </PartnerLayout>
    );
    expect(loginHtml).toContain("partner-login-form");
    expect(loginHtml).not.toContain("Assisted Onboard");

    currentPathname = "/partner/join";
    const joinHtml = renderToString(
      <PartnerLayout>
        <div>partner-join-form</div>
      </PartnerLayout>
    );
    expect(joinHtml).toContain("partner-join-form");
    expect(joinHtml).not.toContain("Assisted Onboard");
  });
});
