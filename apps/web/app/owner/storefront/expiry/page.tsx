"use client";

import React, { Suspense } from "react";
import { Clock } from "lucide-react";
import { SalonExpiryPolicyCard } from "@/components/owner/salon-expiry-policy-card";
import {
  OwnerStorefrontShell,
  useOwnerSalonData,
} from "@/components/owner/storefront/owner-storefront-shell";

function OwnerExpirySettingsContent() {
  const {
    currentSlug,
    salon,
    setSalon,
    setSelectedSalon,
    loading,
    toast,
    setToast,
  } = useOwnerSalonData();

  return (
    <OwnerStorefrontShell
      currentSlug={currentSlug}
      title="Queue Expiry & Timezone"
      badgeText="Token Lifecycle"
      description={
        <>
          Override platform-wide midnight expiry rules for night-shift operations or salon timezone on{" "}
          <code className="text-amber-300 font-mono">/s/{currentSlug}</code>.
        </>
      }
      icon={<Clock className="h-6 w-6 text-amber-400" />}
      loading={loading}
      loadingText="Loading queue expiry policy..."
      toast={toast}
      onDismissToast={() => setToast(null)}
    >
      <div id="queue-expiry" className="scroll-mt-24">
        <SalonExpiryPolicyCard
          salon={salon}
          onPolicyUpdated={(updatedSalon, effectivePolicy) => {
            if (updatedSalon) {
              const merged = effectivePolicy
                ? { ...updatedSalon, effectiveExpiryPolicy: effectivePolicy }
                : updatedSalon;
              setSalon(merged);
              setSelectedSalon(merged);
            } else if (effectivePolicy && salon) {
              const merged = {
                ...salon,
                expiryOverrideEnabled: effectivePolicy.source === "SALON_OVERRIDE",
                timezone: effectivePolicy.timezone,
                closingTime: effectivePolicy.closingTime,
                autoExpireEnabled: effectivePolicy.autoExpireEnabled,
                effectiveExpiryPolicy: effectivePolicy,
              };
              setSalon(merged);
              setSelectedSalon(merged);
            }
          }}
        />
      </div>
    </OwnerStorefrontShell>
  );
}

export default function OwnerStorefrontExpiryPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-500">
          Loading Queue Expiry Settings...
        </div>
      }
    >
      <OwnerExpirySettingsContent />
    </Suspense>
  );
}
