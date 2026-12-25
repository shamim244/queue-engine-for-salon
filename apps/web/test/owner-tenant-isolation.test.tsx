import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";

let currentPathname = "/owner";
let currentSearch = "";
const replaceCalls: string[] = [];

mock.module("next/navigation", () => ({
  useRouter: () => ({
    push: mock((_url: string) => {}),
    replace: mock((url: string) => {
      replaceCalls.push(url);
    }),
    prefetch: mock(() => {}),
    back: mock(() => {}),
  }),
  usePathname: () => currentPathname,
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

import OwnerLayout from "../app/owner/layout";
import { AuthContext } from "../lib/auth-context";
import { api } from "../lib/api";
import {
  getAuthorizedOwnerSlugs,
  resolveAuthorizedOwnerSlug,
} from "../lib/owner-tenant";

const originalGetAll = api.salons.getAll;

function makeAuth(overrides: Record<string, any> = {}): any {
  const role = overrides.role || "SALON_OWNER";
  return {
    user: {
      id: `user-${role.toLowerCase()}`,
      username: `test_${role.toLowerCase()}`,
      fullName: `Test ${role}`,
      role,
      ...overrides.user,
    },
    salon:
      "salon" in overrides
        ? overrides.salon
        : {
            id: "salon-india-01",
            slug: "test-salon-india",
            name: "Test Salon India",
            stylists: [{ id: "stylist-1", name: "Arjun" }],
          },
    staff: null,
    organization: null,
    branches: overrides.branches || [],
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

describe("Owner Tenant Isolation", () => {
  beforeEach(() => {
    currentPathname = "/owner";
    currentSearch = "";
    replaceCalls.length = 0;
  });

  afterEach(() => {
    api.salons.getAll = originalGetAll;
  });

  describe("getAuthorizedOwnerSlugs & resolveAuthorizedOwnerSlug", () => {
    it("blocks tampered ?salon=ramesh-barber for SALON_OWNER of test-salon-india", () => {
      const user = { role: "SALON_OWNER" as const, salonId: "salon-india-01" };
      const authSalon = { id: "salon-india-01", slug: "test-salon-india" };

      expect(getAuthorizedOwnerSlugs(user, authSalon)).toEqual(["test-salon-india"]);
      expect(resolveAuthorizedOwnerSlug(user, authSalon, "ramesh-barber")).toBe(
        "test-salon-india"
      );
      expect(resolveAuthorizedOwnerSlug(user, authSalon, "getsalon")).toBe(
        "test-salon-india"
      );
      expect(resolveAuthorizedOwnerSlug(user, authSalon, "test-salon-india")).toBe(
        "test-salon-india"
      );
    });

    it("allows BRANCH_MANAGER/STAFF to switch only within their own authorized branches", () => {
      const user = {
        role: "BRANCH_MANAGER" as const,
        salon: { id: "s1", slug: "india-main" },
        branches: [
          { id: "s1", slug: "india-main" },
          { id: "s2", slug: "india-west" },
        ],
      };

      expect(getAuthorizedOwnerSlugs(user, null)).toEqual(["india-main", "india-west"]);
      expect(resolveAuthorizedOwnerSlug(user, null, "india-west")).toBe("india-west");
      expect(resolveAuthorizedOwnerSlug(user, null, "s2")).toBe("india-west");
      expect(resolveAuthorizedOwnerSlug(user, null, "ramesh-barber")).toBe("india-main");
      expect(
        resolveAuthorizedOwnerSlug({ role: "STAFF" }, user.salon, "other-salon")
      ).toBe("india-main");
    });

    it("returns empty string and never falls back to hardcoded slugs when non-admin has no salon", () => {
      expect(resolveAuthorizedOwnerSlug({ role: "SALON_OWNER" }, null, "ramesh-barber")).toBe("");
      expect(resolveAuthorizedOwnerSlug(null, null, "getsalon")).toBe("");
      expect(getAuthorizedOwnerSlugs({ role: "SALON_OWNER" }, null)).toEqual([]);
    });

    it("allows SUPER_ADMIN to inspect requested ?salon=ramesh-barber", () => {
      const admin = { role: "SUPER_ADMIN" as const };
      const authSalon = { id: "salon-india-01", slug: "test-salon-india" };

      expect(resolveAuthorizedOwnerSlug(admin, authSalon, "ramesh-barber")).toBe(
        "ramesh-barber"
      );
      expect(resolveAuthorizedOwnerSlug(admin, authSalon, "")).toBe("test-salon-india");
      expect(resolveAuthorizedOwnerSlug(admin, null, null)).toBe("");
    });
  });

  describe("OwnerLayout Isolation", () => {
    it("hides branch switcher dropdown, pins links to own slug, and never calls api.salons.getAll for SALON_OWNER", async () => {
      let getAllCalls = 0;
      api.salons.getAll = (async () => {
        getAllCalls += 1;
        return [{ id: "other", slug: "ramesh-barber", name: "Ramesh Barber" }] as any;
      }) as any;

      currentSearch = "salon=ramesh-barber";
      const html = renderToString(
        <AuthContext.Provider value={makeAuth({ role: "SALON_OWNER" })}>
          <OwnerLayout>
            <div>owner-body</div>
          </OwnerLayout>
        </AuthContext.Provider>
      );

      expect(getAllCalls).toBe(0);
      expect(html).toContain("Test Salon India");
      expect(html).not.toContain("Active Branch &amp; Mode");
      expect(html).not.toContain("Switch Branch Location");
      expect(html).not.toContain("Ramesh Barber");
      expect(html).not.toContain("ramesh-barber");
      expect(html).toContain("?salon=test-salon-india");

      const layoutSrc = await Bun.file("apps/web/app/owner/layout.tsx").text();
      expect(layoutSrc).toContain("if (isSuperAdmin)");
      expect(layoutSrc).toContain("router.replace");
      expect(layoutSrc).not.toContain("ramesh-barber");
    });

    it("keeps branch switcher dropdown and requested ?salon= inspection for SUPER_ADMIN", () => {
      currentSearch = "salon=ramesh-barber";
      const html = renderToString(
        <AuthContext.Provider value={makeAuth({ role: "SUPER_ADMIN" })}>
          <OwnerLayout>
            <div>admin-owner-body</div>
          </OwnerLayout>
        </AuthContext.Provider>
      );

      expect(html).toContain("Active Branch &amp; Mode");
      expect(html).toContain("?salon=ramesh-barber");
    });
  });
});
