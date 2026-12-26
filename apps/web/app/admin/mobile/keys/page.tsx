"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { getApiBaseUrl } from "@/lib/api";
import { KeyRound, Plus, Copy, ShieldAlert, Trash2, ArrowLeft, CheckCircle2 } from "lucide-react";

type AppKey = "consumer" | "business" | "partner";

interface ClientRecord {
  id: string;
  name: string;
  app: AppKey;
  keyPrefix: string;
  status: "ACTIVE" | "REVOKED";
  createdAt: string;
  revokedAt: string | null;
  notes: string;
}

export default function AdminMobileKeysPage() {
  const [clients, setClients] = useState<ClientRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [app, setApp] = useState<AppKey>("consumer");
  const [notes, setNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const authHeaders = (): Record<string, string> => {
    const token = typeof window !== "undefined" ? localStorage.getItem("engine_session_token") : null;
    return {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const loadClients = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/admin/mobile/clients`, {
        headers: authHeaders(),
        credentials: "include",
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.clients)) setClients(data.clients);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClients();
  }, []);

  const createKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setNewRawKey(null);
    setMsg(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/admin/mobile/clients`, {
        method: "POST",
        headers: authHeaders(),
        credentials: "include",
        body: JSON.stringify({ name: name.trim(), app, notes: notes.trim() }),
      });
      const data = await res.json();
      if (data.success && data.apiKey) {
        setNewRawKey(data.apiKey);
        setName("");
        setNotes("");
        await loadClients();
      } else {
        setMsg(data.message || "Failed to create key.");
      }
    } finally {
      setCreating(false);
    }
  };

  const revokeKey = async (id: string) => {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/mobile/clients/${id}`, {
      method: "DELETE",
      headers: authHeaders(),
      credentials: "include",
    });
    const data = await res.json();
    if (data.success) await loadClients();
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text);
    setMsg("Copied to clipboard.");
    setTimeout(() => setMsg(null), 2000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-amber-400" />
            Mobile API Keys & Client Registry
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Create & revoke named client keys (stored as SHA-256 hashes only).
          </p>
        </div>
        <Link
          href="/admin/mobile"
          className="px-3 py-2 rounded-xl border border-slate-700 text-slate-200 hover:bg-slate-800 text-sm font-medium flex items-center gap-1.5"
        >
          <ArrowLeft className="h-4 w-4" />
          App Config
        </Link>
      </div>

      <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
        <span>
          <strong>Security Rule:</strong> Never embed admin or payment secret keys inside mobile APKs.
          Client keys identify app builds for auditing/revocation only — real authentication always uses user
          Bearer tokens and server-side RBAC.
        </span>
      </div>

      {newRawKey && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 space-y-2">
          <div className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            Key created — copy it now (shown only once)
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-emerald-200 text-xs break-all">
              {newRawKey}
            </code>
            <button
              type="button"
              onClick={() => copyText(newRawKey)}
              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </button>
          </div>
        </div>
      )}

      {msg && <div className="text-xs text-slate-300">{msg}</div>}

      <form
        onSubmit={createKey}
        className="p-5 rounded-2xl bg-slate-900 border border-slate-800 grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
      >
        <label className="text-xs text-slate-400 space-y-1">
          <span>Client Name</span>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Consumer Play Store v1"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
          />
        </label>
        <label className="text-xs text-slate-400 space-y-1">
          <span>Target App</span>
          <select
            value={app}
            onChange={(e) => setApp(e.target.value as AppKey)}
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
          >
            <option value="consumer">Consumer</option>
            <option value="business">Business</option>
            <option value="partner">Partner</option>
          </select>
        </label>
        <label className="text-xs text-slate-400 space-y-1">
          <span>Notes (optional)</span>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Env / release note"
            className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white text-sm"
          />
        </label>
        <button
          type="submit"
          disabled={creating}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-1.5"
        >
          <Plus className="h-4 w-4" />
          {creating ? "Generating..." : "Create Key"}
        </button>
      </form>

      <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-800 text-xs text-slate-400 uppercase">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">App</th>
              <th className="px-4 py-3">Prefix</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  Loading...
                </td>
              </tr>
            ) : clients.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No client keys created yet.
                </td>
              </tr>
            ) : (
              clients.map((c) => (
                <tr key={c.id} className="text-slate-200">
                  <td className="px-4 py-3 font-medium">
                    {c.name}
                    {c.notes && <div className="text-xs text-slate-500">{c.notes}</div>}
                  </td>
                  <td className="px-4 py-3 uppercase text-xs text-slate-300">{c.app}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-400">{c.keyPrefix}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                        c.status === "ACTIVE"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {c.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400">
                    {new Date(c.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {c.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => revokeKey(c.id)}
                        className="px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
