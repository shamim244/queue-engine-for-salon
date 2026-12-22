"use client";

import React, { useCallback, useEffect, useState } from "react";
import { api, type AuthUser } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DEFAULT_COUNTRIES, PhoneInput } from "@/components/ui/phone-input";
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  User as UserIcon,
} from "lucide-react";

const SORTED_COUNTRIES = [...DEFAULT_COUNTRIES].sort(
  (a, b) => b.code.length - a.code.length
);

function splitPhoneNumber(rawPhone?: string | null): {
  countryCode: string;
  digits: string;
} {
  const trimmed = (rawPhone || "").trim();
  if (!trimmed) {
    return { countryCode: "+91", digits: "" };
  }
  const compact = trimmed.replace(/[\s()-]/g, "");
  const matched = SORTED_COUNTRIES.find((c) => compact.startsWith(c.code));
  if (matched) {
    return {
      countryCode: matched.code,
      digits: compact.slice(matched.code.length).replace(/\D/g, "").slice(0, 10),
    };
  }
  const digitsOnly = compact.replace(/\D/g, "");
  return {
    countryCode: "+91",
    digits: digitsOnly.length > 10 ? digitsOnly.slice(-10) : digitsOnly,
  };
}

function formatTimestamp(value?: string | null): string {
  if (!value) return "Never";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export default function AdminProfilePage() {
  const { user, refreshUser } = useAuth();

  const [profile, setProfile] = useState<AuthUser | null>(user);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fullName, setFullName] = useState(user?.fullName || "");
  const [username, setUsername] = useState(user?.username || "");
  const [email, setEmail] = useState(user?.email || "");
  const [countryCode, setCountryCode] = useState("+91");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const applyProfileState = useCallback((nextProfile: AuthUser) => {
    setProfile(nextProfile);
    setFullName(nextProfile.fullName || "");
    setUsername(nextProfile.username || "");
    setEmail(nextProfile.email || "");
    const parsedPhone = splitPhoneNumber(nextProfile.phone);
    setCountryCode(parsedPhone.countryCode);
    setPhoneDigits(parsedPhone.digits);
    setPhoneError(null);
  }, []);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.admin.profile.get();
      if (res.profile) {
        applyProfileState(res.profile);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load admin profile.";
      setLoadError(message);
      if (user) {
        applyProfileState(user);
      }
    } finally {
      setLoading(false);
    }
  }, [applyProfileState, user]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setPhoneError(null);

    const trimmedFullName = fullName.trim();
    const normalizedUsername = username.trim().toLowerCase();
    const trimmedEmail = email.trim();
    const cleanedDigits = phoneDigits.replace(/\D/g, "");

    if (!/^[a-z0-9._-]{3,50}$/.test(normalizedUsername)) {
      setProfileFeedback({
        type: "error",
        message:
          "Username must be 3-50 characters using lowercase letters, numbers, dots, underscores, or hyphens.",
      });
      return;
    }

    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setProfileFeedback({
        type: "error",
        message: "Please enter a valid email address.",
      });
      return;
    }

    if (cleanedDigits.length > 0 && cleanedDigits.length !== 10) {
      const msg = "Enter a valid 10-digit mobile number or leave it blank.";
      setPhoneError(msg);
      setProfileFeedback({ type: "error", message: msg });
      return;
    }

    setSavingProfile(true);
    try {
      const res = await api.admin.profile.update({
        fullName: trimmedFullName,
        username: normalizedUsername,
        email: trimmedEmail,
        phone: cleanedDigits ? `${countryCode}${cleanedDigits}` : "",
      });
      if (res.profile) {
        applyProfileState(res.profile);
      }
      await refreshUser();
      setProfileFeedback({
        type: "success",
        message: res.message || "Admin profile updated successfully.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to update admin profile.";
      setProfileFeedback({ type: "error", message });
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFeedback(null);

    if (!currentPassword) {
      setPasswordFeedback({
        type: "error",
        message: "Please enter your current password.",
      });
      return;
    }

    if (newPassword.length < 8) {
      setPasswordFeedback({
        type: "error",
        message: "New password must be at least 8 characters.",
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordFeedback({
        type: "error",
        message: "New password and confirmation do not match.",
      });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await api.admin.profile.changePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setProfile((prev) => (prev ? { ...prev, hasPassword: true } : prev));
      await refreshUser();
      setPasswordFeedback({
        type: "success",
        message: res.message || "Admin password updated successfully.",
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to update admin password.";
      setPasswordFeedback({ type: "error", message });
    } finally {
      setSavingPassword(false);
    }
  };

  const displayName =
    profile?.fullName || profile?.username || "Super Administrator";

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-8">
      {/* Account Summary */}
      <Card className="bg-slate-900/80 border-slate-800 shadow-lg">
        <CardHeader className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="h-12 w-12 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300 shrink-0">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg sm:text-xl text-white truncate">
                  {displayName}
                </CardTitle>
                <Badge variant="purple" className="font-mono text-[10px]">
                  {profile?.role || "SUPER_ADMIN"}
                </Badge>
                <Badge
                  variant={profile?.status === "ACTIVE" ? "emerald" : "warning"}
                  className="font-mono text-[10px]"
                >
                  {profile?.status || "ACTIVE"}
                </Badge>
              </div>
              <CardDescription className="text-slate-400 mt-1 break-all">
                @{profile?.username || "admin"}
                {profile?.email ? ` · ${profile.email}` : ""}
                {profile?.phone ? ` · ${profile.phone}` : ""}
              </CardDescription>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            onClick={loadProfile}
            disabled={loading}
            className="min-h-[44px] border-slate-700 bg-slate-950/60 text-slate-200 hover:bg-slate-800 shrink-0"
          >
            <RefreshCw
              className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`}
            />
            Refresh Profile
          </Button>
        </CardHeader>

        <CardContent>
          {loadError && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{loadError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-slate-400">Admin Account ID</p>
              <p className="text-slate-200 font-mono mt-1 truncate">
                {profile?.id || "—"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-slate-400">Last Login</p>
              <p className="text-slate-200 mt-1">
                {formatTimestamp(profile?.lastLoginAt)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <p className="text-slate-400">Account Created</p>
              <p className="text-slate-200 mt-1">
                {formatTimestamp(profile?.createdAt)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Basic Info & Contact Credentials */}
      <Card className="bg-slate-900/80 border-slate-800 shadow-lg">
        <CardHeader>
          <div className="flex items-center gap-2.5">
            <UserIcon className="h-5 w-5 text-blue-400" />
            <CardTitle className="text-base sm:text-lg text-white">
              Basic Information & Contact Details
            </CardTitle>
          </div>
          <CardDescription className="text-slate-400">
            Update your Super Admin display name, login username, email ID, and
            mobile number. Changes take effect immediately across the admin
            portal.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleProfileSubmit} className="space-y-4">
            {profileFeedback && (
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
                  profileFeedback.type === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                {profileFeedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <span>{profileFeedback.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-full-name"
                  className="block text-sm font-medium text-slate-200"
                >
                  Full Name
                </label>
                <Input
                  id="admin-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Platform Super Admin"
                  maxLength={100}
                  disabled={savingProfile}
                  className="h-11 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-username"
                  className="block text-sm font-medium text-slate-200"
                >
                  Login Username
                </label>
                <Input
                  id="admin-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  required
                  maxLength={50}
                  disabled={savingProfile}
                  autoCapitalize="none"
                  autoCorrect="off"
                  className="h-11 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500 font-mono"
                />
                <p className="text-[11px] text-slate-400">
                  Used at Super Admin sign-in (<code className="text-slate-300">/admin/login</code>).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-email"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-200"
                >
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  <span>Email ID</span>
                </label>
                <Input
                  id="admin-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@engineque.com"
                  disabled={savingProfile}
                  className="h-11 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-phone"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-200"
                >
                  <Smartphone className="h-3.5 w-3.5 text-slate-400" />
                  <span>Mobile Number</span>
                </label>
                <PhoneInput
                  id="admin-phone"
                  name="phone"
                  value={phoneDigits}
                  onChange={(digits) => {
                    setPhoneDigits(digits);
                    if (phoneError) setPhoneError(null);
                  }}
                  countryCode={countryCode}
                  onCountryCodeChange={setCountryCode}
                  disabled={savingProfile}
                  error={phoneError}
                />
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:justify-end">
              <Button
                type="submit"
                disabled={savingProfile || loading}
                className="min-h-[46px] px-6 bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              >
                {savingProfile ? "Saving Profile..." : "Save Profile Changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Password & Credential Security */}
      <Card className="bg-slate-900/80 border-slate-800 shadow-lg">
        <CardHeader>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <KeyRound className="h-5 w-5 text-amber-400" />
              <CardTitle className="text-base sm:text-lg text-white">
                Login Password & Security
              </CardTitle>
            </div>
            <Badge
              variant={profile?.hasPassword === false ? "warning" : "emerald"}
              className="text-[10px]"
            >
              {profile?.hasPassword === false
                ? "Password Not Set"
                : "Password Protected"}
            </Badge>
          </div>
          <CardDescription className="text-slate-400">
            Verify your current password to rotate your Super Admin login
            password. Other active admin sessions will be revoked automatically.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            {passwordFeedback && (
              <div
                role="status"
                className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-2.5 ${
                  passwordFeedback.type === "success"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/30 bg-rose-500/10 text-rose-200"
                }`}
              >
                {passwordFeedback.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                )}
                <span>{passwordFeedback.message}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="admin-current-password"
                  className="block text-sm font-medium text-slate-200"
                >
                  Current Password
                </label>
                <div className="relative">
                  <Input
                    id="admin-current-password"
                    type={showCurrentPassword ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Enter current password"
                    required
                    disabled={savingPassword}
                    className="h-11 pr-12 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPassword((v) => !v)}
                    aria-label={
                      showCurrentPassword
                        ? "Hide current password"
                        : "Show current password"
                    }
                    className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-400 hover:text-slate-200"
                  >
                    {showCurrentPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-new-password"
                  className="block text-sm font-medium text-slate-200"
                >
                  New Password
                </label>
                <div className="relative">
                  <Input
                    id="admin-new-password"
                    type={showNewPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    required
                    minLength={8}
                    disabled={savingPassword}
                    className="h-11 pr-12 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={
                      showNewPassword ? "Hide new password" : "Show new password"
                    }
                    className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-400 hover:text-slate-200"
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-sm font-medium text-slate-200"
                >
                  Confirm New Password
                </label>
                <div className="relative">
                  <Input
                    id="admin-confirm-password"
                    type={showConfirmPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    required
                    minLength={8}
                    disabled={savingPassword}
                    className="h-11 pr-12 bg-slate-950/70 border-slate-700 text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={
                      showConfirmPassword
                        ? "Hide confirm password"
                        : "Show confirm password"
                    }
                    className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-400 hover:text-slate-200"
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row sm:justify-end">
              <Button
                type="submit"
                disabled={savingPassword}
                className="min-h-[46px] px-6 bg-amber-600 hover:bg-amber-500 text-white font-semibold"
              >
                {savingPassword ? "Updating Password..." : "Update Password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
