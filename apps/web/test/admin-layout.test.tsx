import { describe, it, expect, mock } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import path from "node:path";

// Mock next/navigation
let currentPathname = "/admin";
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

import AdminLayout from "../app/admin/layout";
import AdminProfilePage from "../app/admin/profile/page";
import { ServiceWorkerRegister } from "../components/sw-register";
import { AuthContext } from "../lib/auth-context";

const mockAuthAdmin: any = {
  user: {
    id: "admin-1",
    username: "superadmin",
    name: "Super Administrator",
    role: "SUPER_ADMIN",
    email: "admin@engineque.com",
  },
  salon: null,
  staff: null,
  organization: null,
  branches: [],
  token: "mock-admin-token",
  isLoading: false,
  login: async () => ({ token: "mock", user: {} as any }),
  pinLogin: async () => ({ token: "mock", user: {} as any }),
  logout: async () => {},
  refreshUser: async () => {},
  setSelectedSalon: () => {},
  demoLogin: async () => {},
};

describe("Admin Layout & Lucide Module Resolution", () => {
  it("imports and exports AdminLayout without module factory errors", () => {
    expect(AdminLayout).toBeDefined();
    expect(typeof AdminLayout).toBe("function");
  });

  it("renders AdminLayout cleanly with navigation items, headers, and Lucide Chevron icons", () => {
    currentPathname = "/admin";
    const html = renderToString(
      <AuthContext.Provider value={mockAuthAdmin}>
        <AdminLayout>
          <div data-testid="child-content">Admin Dashboard Content</div>
        </AdminLayout>
      </AuthContext.Provider>
    );

    expect(html).toContain("Admin Dashboard Content");
    expect(html).toContain("SaaS Admin");
    expect(html).toContain("Core Operations");
    expect(html).toContain("Finance &amp; Gateways");
    expect(html).toContain("Tenant Salons");
    // Lucide ChevronDown rendered on accordion headers
    expect(html).toContain("lucide-chevron-down");
    // Lucide ChevronRight rendered on active route indicator (/admin is active)
    expect(html).toContain("lucide-chevron-right");
    expect(html).toContain("/admin/profile");
    expect(html).toContain("admin@engineque.com");
  });

  it("hides all admin chrome and role strings when rendered for SALON_OWNER or CUSTOMER", () => {
    currentPathname = "/admin";
    const forbiddenChrome = [
      "Tenant Salons",
      "User Directory",
      "Onboard Salon",
      "Salon Wallets",
      "Payments & Gateway",
      "Payments &amp; Gateway",
      "All Transactions",
      "Audit Trail",
      "Subscription Plans",
      "Bun Core :3001",
      "System Overview",
      "Super Admin",
      "Current Role",
      "Required Role",
      "SALON_OWNER",
      "SUPER_ADMIN",
      "BRANCH_MANAGER",
      "STAFF",
      "CUSTOMER",
      "Admin Dashboard Content",
    ];

    for (const [role, expectedHome] of [
      ["SALON_OWNER", "/owner"],
      ["CUSTOMER", "/me"],
    ] as const) {
      const mockAuthDenied: any = {
        ...mockAuthAdmin,
        user: {
          id: `user-${role.toLowerCase()}`,
          username: "unauthorized",
          role,
        },
        token: "mock-denied-token",
      };

      const html = renderToString(
        <AuthContext.Provider value={mockAuthDenied}>
          <AdminLayout>
            <div data-testid="child-content">Admin Dashboard Content</div>
          </AdminLayout>
        </AuthContext.Provider>
      );

      expect(html).toContain("Access Restricted");
      expect(html).toContain("Go Back to Home");
      expect(html).toContain(`href="${expectedHome}"`);
      for (const token of forbiddenChrome) {
        expect(html).not.toContain(token);
      }
    }
  });

  it("bypasses admin shell and AuthGuard on /admin/login and /admin-login", () => {
    const mockAuthAnon: any = {
      ...mockAuthAdmin,
      user: null,
      token: null,
    };

    for (const loginPath of ["/admin/login", "/admin-login"]) {
      currentPathname = loginPath;
      const html = renderToString(
        <AuthContext.Provider value={mockAuthAnon}>
          <AdminLayout>
            <div>Login Form</div>
          </AdminLayout>
        </AuthContext.Provider>
      );
      expect(html).toBe("<div>Login Form</div>");
    }
    currentPathname = "/admin";
  });

  it("renders AdminProfilePage cleanly with profile and password forms", () => {
    const html = renderToString(
      <AuthContext.Provider value={mockAuthAdmin}>
        <AdminProfilePage />
      </AuthContext.Provider>
    );

    expect(html).toContain("Basic Information &amp; Contact Details");
    expect(html).toContain("Login Password &amp; Security");
    expect(html).toContain("admin@engineque.com");
  });

  it("renders ServiceWorkerRegister safely in test/dev environment without crashing", () => {
    const html = renderToString(<ServiceWorkerRegister />);
    expect(html).toBe("");
  });

  it("ensures public/sw.js enforces eq-pwa-v10 cache invalidation and dev host protection", async () => {
    const swPath = path.resolve(import.meta.dir, "../public/sw.js");
    const swContent = await Bun.file(swPath).text();
    expect(swContent).toContain("eq-pwa-v10");
    expect(swContent).toContain(".webp");
    expect(swContent).toContain(".avif");
    expect(swContent).toContain(".jxl");
    expect(swContent).toContain("isDevHost");
    expect(swContent).toContain("localhost");
    expect(swContent).toContain("127.0.0.1");
    expect(swContent).toContain("no-store");
    expect(swContent).toContain("no-cache");
  });

  it("ensures app/layout.tsx contains synchronous dev service worker cleanup in <head>", async () => {
    const layoutPath = path.resolve(import.meta.dir, "../app/layout.tsx");
    const layoutContent = await Bun.file(layoutPath).text();
    expect(layoutContent).toContain("dev-sw-cleanup");
    expect(layoutContent).toContain("navigator.serviceWorker.getRegistrations");
    expect(layoutContent).toContain("caches.delete");
  });
});
