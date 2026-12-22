import React from "react";
import type { Stylist, Ticket } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils";
import { TicketExpiryBadges } from "@/components/queue/ticket-expiry-controls";
import { Armchair, Check } from "lucide-react";

interface ChairsFloorGridProps {
  stylists: Stylist[];
  inServiceTickets: Ticket[];
  summonedTickets: Ticket[];
  waitingTickets: Ticket[];
  onOpenCheckout: (ticket: Ticket) => void;
  onOpenSeatModal: (ticket: Ticket) => void;
  onSoftBump: (ticketId: string) => void;
}

export function ChairsFloorGrid({
  stylists,
  inServiceTickets,
  summonedTickets,
  waitingTickets,
  onOpenCheckout,
  onOpenSeatModal,
  onSoftBump,
}: ChairsFloorGridProps) {
  // Safety net: Identify any in-chair tickets that did not match any configured chair
  const matchedTicketIds = new Set(
    (stylists || []).map((s) => {
      const seated = inServiceTickets.find(
        (t) => t.stylistId === s.id || (stylists.length === 1 && inServiceTickets.length === 1)
      );
      return seated?.id;
    }).filter(Boolean)
  );
  const unmatchedInService = inServiceTickets.filter((t) => !matchedTicketIds.has(t.id));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Armchair className="h-4 w-4 text-amber-400" />
          <span>Chairs & Stylist Floor Status</span>
        </h2>
        <span className="text-xs text-slate-400">
          {stylists.length || 1} Working {stylists.length === 1 ? "Station" : "Stations"}
        </span>
      </div>

      {/* Safety Net Banner for Unassigned In-Service Clients */}
      {unmatchedInService.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-500/50 text-amber-200 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2.5">
            <Armchair className="h-5 w-5 text-amber-400 shrink-0" />
            <div>
              <p className="font-bold text-sm text-white">
                {unmatchedInService.length} Client{unmatchedInService.length > 1 ? "s" : ""} Active in Chair
              </p>
              <p className="text-amber-300/80">
                Ticket #{unmatchedInService.map((t) => `${t.ticketNumber} (${t.customerName})`).join(", #")} is in service.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {unmatchedInService.map((t) => (
              <Button
                key={t.id}
                size="sm"
                onClick={() => onOpenCheckout(t)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs min-h-[44px] sm:min-h-[32px]"
              >
                Finish & Bill #{t.ticketNumber}
              </Button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {(stylists || []).map((stylist, idx) => {
          const seatedTicket = inServiceTickets.find(
            (t) => t.stylistId === stylist.id || (stylists.length === 1 && inServiceTickets.length === 1)
          );
          const summonedTicket = summonedTickets.find(
            (t) => t.stylistId === stylist.id || (stylists.length === 1 && summonedTickets.length === 1)
          );

          return (
            <Card
              key={stylist.id}
              className={`relative border transition-all ${
                seatedTicket
                  ? "border-emerald-500/50 bg-emerald-950/15"
                  : summonedTicket
                  ? "border-amber-500/50 bg-amber-950/15"
                  : "border-slate-800 bg-slate-900/60"
              }`}
            >
              <CardHeader className="pb-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="h-8 w-8 rounded-lg bg-slate-800 flex items-center justify-center font-bold text-white text-xs">
                      #{idx + 1}
                    </div>
                    <div>
                      <CardTitle className="text-sm font-bold text-white">{stylist.name}</CardTitle>
                      <p className="text-[11px] text-slate-400">
                        {stylist.historicalAvgDurationMinutes || 25}m avg
                      </p>
                    </div>
                  </div>

                  <Badge
                    variant={seatedTicket ? "success" : summonedTicket ? "warning" : "outline"}
                    className="text-[10px] py-0"
                  >
                    {seatedTicket ? "IN SERVICE" : summonedTicket ? "SUMMONED" : "AVAILABLE"}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-1">
                {seatedTicket ? (
                  <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-emerald-400">
                        #{seatedTicket.ticketNumber}
                      </span>
                      <span className="text-xs font-bold text-white truncate max-w-[120px]">
                        {seatedTicket.customerName}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 truncate">
                      {seatedTicket.serviceName || "Haircut"} ·{" "}
                      {formatCurrency(
                        Math.max(0, (seatedTicket.totalPrice ?? 100) - (seatedTicket.couponDiscount || 0))
                      )}
                      {seatedTicket.couponCode && (
                        <span className="text-amber-300 ml-1">({seatedTicket.couponCode})</span>
                      )}
                    </p>
                    <TicketExpiryBadges ticket={seatedTicket} compact />
                    <Button
                      size="sm"
                      onClick={() => onOpenCheckout(seatedTicket)}
                      className="w-full text-xs min-h-[44px] sm:min-h-[32px] bg-emerald-600 hover:bg-emerald-500 text-white font-semibold mt-1"
                    >
                      <Check className="h-3 w-3 mr-1" />
                      Finish & Bill
                    </Button>
                  </div>
                ) : summonedTicket ? (
                  <div className="p-2.5 rounded-xl bg-slate-950/60 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-amber-400">
                        #{summonedTicket.ticketNumber}
                      </span>
                      <span className="text-xs font-bold text-white truncate max-w-[120px]">
                        {summonedTicket.customerName}
                      </span>
                    </div>
                    <p className="text-[10px] text-amber-300/80">Summoned (WhatsApp Sent)</p>
                    <TicketExpiryBadges ticket={summonedTicket} compact />
                    <div className="flex gap-1.5 pt-1">
                      <Button
                        size="sm"
                        onClick={() => onOpenSeatModal(summonedTicket)}
                        className="flex-1 text-xs min-h-[44px] sm:min-h-[32px] bg-blue-600 hover:bg-blue-500 text-white font-semibold"
                      >
                        Seat Now
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onSoftBump(summonedTicket.id)}
                        className="text-xs min-h-[44px] sm:min-h-[32px] px-2.5 border-slate-700 text-slate-300"
                        title="Hold for 3 minutes if stepped out"
                      >
                        Hold 3m
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="py-3 text-center space-y-2">
                    <p className="text-xs text-slate-400">Chair ready for next client</p>
                    {waitingTickets.length > 0 ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenSeatModal(waitingTickets[0])}
                        className="w-full text-xs min-h-[44px] sm:min-h-[32px] font-semibold"
                      >
                        Seat #{waitingTickets[0].ticketNumber} Next
                      </Button>
                    ) : (
                      <span className="text-[11px] text-slate-500">Queue is clear</span>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
