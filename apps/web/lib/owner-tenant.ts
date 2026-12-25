import type { AuthUser, Salon } from "./api";

type SalonLike = Partial<Pick<Salon, "id" | "slug">> | null | undefined;
type OwnerUserLike =
  | (Partial<Pick<AuthUser, "role" | "salonId">> & {
      salon?: SalonLike;
      branches?: SalonLike[] | null;
    })
  | null
  | undefined;

function collectAuthorizedBranches(
  user: OwnerUserLike,
  authSalon?: SalonLike,
  branches?: SalonLike[] | null
): Array<{ id: string; slug: string }> {
  const result: Array<{ id: string; slug: string }> = [];
  const seen = new Set<string>();

  const push = (entry: SalonLike) => {
    if (!entry) return;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const slug = typeof entry.slug === "string" ? entry.slug.trim() : "";
    if (!id && !slug) return;
    const key = `${id}|${slug}`;
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ id, slug });
  };

  push(authSalon);
  push(user?.salon);
  if (Array.isArray(user?.branches)) {
    for (const b of user.branches) push(b);
  }
  if (Array.isArray(branches)) {
    for (const b of branches) push(b);
  }

  return result;
}

/**
 * Returns ONLY the salon slugs attached to the authenticated user's session.
 * Never returns platform-wide slugs or hardcoded defaults.
 */
export function getAuthorizedOwnerSlugs(
  user: OwnerUserLike,
  authSalon?: SalonLike,
  branches?: SalonLike[] | null
): string[] {
  const entries = collectAuthorizedBranches(user, authSalon, branches);
  const slugs: string[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (entry.slug && !seen.has(entry.slug)) {
      seen.add(entry.slug);
      slugs.push(entry.slug);
    }
  }

  return slugs;
}

/**
 * Resolves the effective salon slug for /owner/** routes.
 * - SUPER_ADMIN may inspect any requestedSlug (falling back to authSalon?.slug || "").
 * - SALON_OWNER / BRANCH_MANAGER / STAFF (and any non-admin) are strictly locked
 *   to their own authorized salon/branches; tampered ?salon= values are ignored.
 * - Never falls back to hardcoded slugs like "ramesh-barber" or "getsalon".
 */
export function resolveAuthorizedOwnerSlug(
  user: OwnerUserLike,
  authSalon?: SalonLike,
  requestedSlug?: string | null,
  branches?: SalonLike[] | null
): string {
  const requested = typeof requestedSlug === "string" ? requestedSlug.trim() : "";
  const primarySlug = getAuthorizedOwnerSlugs(user, authSalon, branches)[0] || "";

  if (user?.role === "SUPER_ADMIN") {
    return requested || primarySlug;
  }

  if (requested) {
    const authorized = collectAuthorizedBranches(user, authSalon, branches);
    const matched = authorized.find(
      (entry) => entry.slug === requested || (entry.id && entry.id === requested)
    );
    if (matched) {
      return matched.slug || matched.id;
    }
    if (!primarySlug && typeof user?.salonId === "string" && user.salonId.trim() === requested) {
      return requested;
    }
  }

  return primarySlug;
}
