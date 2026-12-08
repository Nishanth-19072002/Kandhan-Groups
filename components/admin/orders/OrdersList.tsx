"use client";

import RowMenu from "@/components/admin/RowMenu";
import AttachmentsPanel from "@/components/admin/AttachmentsPanel";
import { useEffect, useState } from "react";
import Link from "next/link";
import { quoteLabel } from "@/lib/format";
import { printInPlace } from "@/components/admin/printInPlace";
import {
  FileCheck2,
  Building,
  Search,
  Edit3,
  X,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";

interface OrderItem {
  id: string;
  orderNumber: string;
  clientPoReference: string | null;
  poFileUrl: string | null;
  attachmentCount: number;
  orderValue: number;
  confirmedOn: string;
  orderConfirmedAt: string | null;
  status: string;
  createdAt: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  companyName: string | null;
  quotationId: string;
  quoteNumber: string;
  quoteRevision?: number | null;
  bankAccountId: string | null;
}

/** Sales Orders (every order, confirmed or not) — or, with `confirmedOnly`, the Confirmed Orders list. */
export default function OrdersList({ confirmedOnly = false }: { confirmedOnly?: boolean }) {
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Edit Modal State
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editOrderNumber, setEditOrderNumber] = useState("");
  const [editClientPoRef, setEditClientPoRef] = useState("");
  const [editStatus, setEditStatus] = useState("ACTIVE");
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete Modal State
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [orderToDelete, setOrderToDelete] = useState<OrderItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  // Contract View / Print Modal State
  const [contractModalOpen, setContractModalOpen] = useState(false);
  const [activeContract, setActiveContract] = useState<any>(null);
  const [loadingContract, setLoadingContract] = useState(false);

  // Upload Signed Copy Modal State
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [orderToUpload, setOrderToUpload] = useState<OrderItem | null>(null);

  useEffect(() => {
    fetchOrders();
  }, []);

  async function fetchOrders() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/orders");
      const data = await res.json();
      if (res.ok && data.orders) {
        setOrders(data.orders);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  function openEditModal(ord: OrderItem) {
    setEditingId(ord.id);
    setEditOrderNumber(ord.orderNumber);
    setEditClientPoRef(ord.clientPoReference || "");
    setEditStatus(ord.status || "ACTIVE");
    setEditModalOpen(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setSavingEdit(true);

    try {
      const res = await fetch(`/api/admin/orders/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientPoReference: editClientPoRef || null,
          status: editStatus,
        }),
      });

      if (res.ok) {
        setEditModalOpen(false);
        setEditingId(null);
        fetchOrders();
      } else {
        alert("Failed to update sales order");
      }
    } catch (err) {
      console.error(err);
      alert("Error saving sales order");
    } finally {
      setSavingEdit(false);
    }
  }

  function openDeleteModal(ord: OrderItem) {
    setOrderToDelete(ord);
    setDeleteError("");
    setDeleteModalOpen(true);
  }

  async function handleConfirmDelete() {
    if (!orderToDelete) return;
    setDeleting(true);
    setDeleteError("");

    try {
      const res = await fetch(`/api/admin/orders/${orderToDelete.id}`, {
        method: "DELETE",
      });
      const data = await res.json();

      if (res.ok) {
        setDeleteModalOpen(false);
        setOrderToDelete(null);
        fetchOrders();
      } else {
        setDeleteError(data.error || "Failed to delete sales order");
      }
    } catch (err) {
      console.error(err);
      setDeleteError("Error deleting sales order");
    } finally {
      setDeleting(false);
    }
  }

  // Open & Fetch Contract Agreement for View/Print
  async function openContractAgreement(orderId: string) {
    setContractModalOpen(true);
    setLoadingContract(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`);
      const data = await res.json();
      if (res.ok) {
        setActiveContract(data);
      } else {
        alert(data.error || "Failed to fetch contract details");
      }
    } catch (err) {
      console.error("Error fetching contract:", err);
    } finally {
      setLoadingContract(false);
    }
  }

  // Open the documents panel (client PO, contract, drawings, site photos)
  function openUploadModal(ord: OrderItem) {
    setOrderToUpload(ord);
    setUploadModalOpen(true);
  }

  function shareContractWhatsApp(contractData: any) {
    const o = contractData.order;
    const msg = `*KANDHAN GROUPS — SALES ORDER*\n*Order No:* ${o.orderNumber}\n*Client:* ${o.clientName}\n*Order Value:* ₹${Number(o.orderValue).toLocaleString("en-IN")} (incl. GST)${o.clientPoReference ? `\n*Your PO:* ${o.clientPoReference}` : ""}`;
    const cleanPhone = (o.clientPhone || "").replace(/\D/g, "");
    const url = cleanPhone
      ? `https://wa.me/91${cleanPhone.slice(-10)}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank");
  }

  const filteredOrders = orders.filter((o) => {
    const matchesSearch =
      o.orderNumber.toLowerCase().includes(search.toLowerCase()) ||
      o.clientName.toLowerCase().includes(search.toLowerCase()) ||
      o.quoteNumber.toLowerCase().includes(search.toLowerCase()) ||
      (o.companyName && o.companyName.toLowerCase().includes(search.toLowerCase()));

    const matchesStatus = statusFilter === "ALL" || o.status === statusFilter;
    const matchesStatus2 =
      statusFilter === "AWAITING" ? !o.orderConfirmedAt : statusFilter === "CONFIRMED" ? !!o.orderConfirmedAt : matchesStatus;
    const inList = confirmedOnly ? !!o.orderConfirmedAt : true;
    return matchesSearch && matchesStatus2 && inList;
  });
  const awaitingCount = orders.filter((o) => !o.orderConfirmedAt).length;

  async function downloadPdf(o: OrderItem) {
    try {
      await printInPlace(`/print/sales-order/${o.id}`);
    } catch (e) {
      alert((e as Error).message);
    }
  }

  async function confirmOrder(o: OrderItem) {
    if (!confirm(`Confirm sales order ${o.orderNumber} (${o.companyName || o.clientName})? It will also be listed under Confirmed Orders.`)) return;
    const r = await fetch(`/api/admin/orders/${o.id}/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not confirm");
    fetchOrders();
  }
  async function undoConfirm(o: OrderItem) {
    if (!confirm(`Undo the confirmation of ${o.orderNumber}? It is removed from Confirmed Orders.`)) return;
    const r = await fetch(`/api/admin/orders/${o.id}/confirm`, { method: "DELETE" });
    if (!r.ok) return alert((await r.json().catch(() => ({}))).error || "Could not undo");
    fetchOrders();
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <FileCheck2 className="w-6 h-6 text-emerald-500" />
            {confirmedOnly ? "Confirmed Orders" : "Sales Orders"}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {confirmedOnly
              ? "Sales orders that have been confirmed."
              : `Made when a quotation is accepted. Confirm an order when the client confirms it${awaitingCount ? ` — ${awaitingCount} awaiting confirmation` : ""}.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            suppressHydrationWarning
            onClick={() => fetchOrders()}
            className="p-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-600 hover:text-slate-900 shadow-xs transition cursor-pointer"
            title="Refresh List"
          >
          Refresh</button>
        </div>
      </div>

      {/* Filter / Search Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            suppressHydrationWarning
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by order #, client, company, quote #..."
            className="w-full pl-10 pr-4 py-2 bg-white border border-slate-300 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
          {[
            { val: "ALL", label: "All" },
            ...(confirmedOnly ? [] : [{ val: "AWAITING", label: "Awaiting confirmation" }, { val: "CONFIRMED", label: "Confirmed" }]),
            { val: "ACTIVE", label: "Active" },
            { val: "IN_PROGRESS", label: "In Progress" },
            { val: "COMPLETED", label: "Completed" },
            { val: "ON_HOLD", label: "On Hold" },
          ].map((opt) => (
            <button
              suppressHydrationWarning
              key={opt.val}
              onClick={() => setStatusFilter(opt.val)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 ${
                statusFilter === opt.val
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-slate-100 text-slate-600 hover:text-slate-900"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sales Orders Table */}
      {loading ? (
        <div className="text-center py-20 text-slate-500 text-xs flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-500" />
          Loading active project orders...
        </div>
      ) : filteredOrders.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-2xl border border-slate-200/90 p-8 shadow-xs">
          <FileCheck2 className="w-10 h-10 text-slate-400 mx-auto mb-3" />
          <div className="text-sm font-bold text-slate-800">{confirmedOnly ? "No confirmed orders yet" : "No sales orders found"}</div>
          <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
            {confirmedOnly
              ? "Use “Confirm order” on a sales order and it shows here."
              : "When a client accepts a quotation, confirm it on the Quotations page to make a sales order here."}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="bg-slate-100/75 text-slate-600 uppercase tracking-wider border-b border-slate-200 font-bold text-[10px]">
                <tr>
                  <th className="py-3.5 px-4 w-40">Sales Order #</th>
                  <th className="py-3.5 px-4">Client & Company</th>
                  <th className="py-3.5 px-3 w-32">Ref Quotation</th>
                  <th className="py-3.5 px-3 w-36 text-right">Contract Value</th>
                  <th className="py-3.5 px-3 w-32">{confirmedOnly ? "Order confirmed" : "SO date"}</th>
                  <th className="py-3.5 px-3 w-36">Client PO</th>
                  <th className="py-3.5 px-3 w-28 text-center">Status</th>
                  <th className="py-3.5 px-4 w-48 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50 transition group">
                    {/* Order Number & Signed Copy Badge */}
                    <td className="py-3.5 px-4 font-extrabold text-slate-900 whitespace-nowrap">
                      <Link href={`/admin/orders/${ord.id}`} className="font-mono font-bold text-emerald-700 hover:text-emerald-900">
                        {ord.orderNumber}
                      </Link>
                      {ord.clientPoReference && (
                        <div className="text-[10px] text-slate-500 mt-0.5">PO: {ord.clientPoReference}</div>
                      )}
                      {ord.poFileUrl ? (
                        <button
                          type="button"
                          onClick={() => openUploadModal(ord)}
                          className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold hover:bg-emerald-100"
                        >
                          Client PO attached — view
                        </button>
                      ) : (
                        <button
                          suppressHydrationWarning
                          type="button"
                          onClick={() => openUploadModal(ord)}
                          className="inline-flex items-center gap-1 mt-1 text-[10px] text-amber-700 hover:text-amber-800 font-medium"
                          title="Attach signed PO / Agreement"
                        >
                          Upload client PO
                        </button>
                      )}
                      {ord.attachmentCount > 0 && <div className="text-[10px] text-slate-500 mt-1">{ord.attachmentCount} file{ord.attachmentCount === 1 ? "" : "s"}</div>}
                    </td>

                    {/* Client & Company */}
                    <td className="py-3.5 px-4">
                      <div className="font-extrabold text-slate-900 text-sm">{ord.clientName}</div>
                      {ord.companyName && (
                        <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                          <Building className="w-3 h-3 text-amber-500 shrink-0" />
                          <span className="truncate max-w-xs">{ord.companyName}</span>
                        </div>
                      )}
                      <div className="text-slate-500 text-[11px] mt-0.5">{ord.clientPhone}</div>
                    </td>

                    {/* Ref Quote */}
                    <td className="py-3.5 px-3">
                      <Link
                        href={`/admin/quotations/${ord.quotationId}?revision=${ord.quoteRevision ?? 0}`}
                        className="font-mono text-amber-700 hover:text-amber-800 font-semibold underline decoration-slate-300"
                        title="Open the confirmed quotation"
                      >
                        {quoteLabel(ord.quoteNumber, ord.quoteRevision)}
                      </Link>
                    </td>

                    {/* Contract Value */}
                    <td className="py-3.5 px-3 text-right font-extrabold text-amber-700 text-sm">
                      ₹{Number(ord.orderValue).toLocaleString("en-IN")}
                    </td>

                    {/* Confirmed on */}
                    <td className="py-3.5 px-3 text-slate-700 whitespace-nowrap">
                      {confirmedOnly && ord.orderConfirmedAt
                        ? new Date(ord.orderConfirmedAt).toLocaleDateString("en-IN")
                        : ord.confirmedOn
                          ? new Date(ord.confirmedOn).toLocaleDateString("en-IN")
                          : "-"}
                      {confirmedOnly && ord.confirmedOn && <div className="text-[10px] text-slate-400">SO {new Date(ord.confirmedOn).toLocaleDateString("en-IN")}</div>}
                    </td>

                    {/* Client PO */}
                    <td className="py-3.5 px-3 text-slate-700 font-mono text-xs">{ord.clientPoReference || "—"}</td>

                    {/* Status */}
                    <td className="py-3.5 px-3 text-center">
                      {ord.orderConfirmedAt ? (
                        <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border border-emerald-300 bg-emerald-600 text-white inline-block" title={`Confirmed ${new Date(ord.orderConfirmedAt).toLocaleDateString("en-IN")}`}>
                          Confirmed
                        </div>
                      ) : (
                        <div className="mb-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full border border-amber-200 bg-amber-50 text-amber-800 inline-block">Awaiting confirmation</div>
                      )}
                      <br />
                      <span
                        className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          ord.status === "COMPLETED"
                            ? "bg-blue-50 text-blue-800 border-blue-200"
                            : ord.status === "IN_PROGRESS"
                            ? "bg-purple-50 text-purple-800 border-purple-200"
                            : "bg-emerald-50 text-emerald-800 border-emerald-200"
                        }`}
                      >
                        {ord.status}
                      </span>
                    </td>

                    {/* Actions */}
                    <td className="py-3.5 px-4 text-right">
                      <RowMenu
                        items={[
                          { label: "View sales order", href: `/admin/orders/${ord.id}` },
                          { label: "Download PDF", onClick: () => downloadPdf(ord) },
                          { label: "Confirm order", onClick: () => confirmOrder(ord), hidden: !!ord.orderConfirmedAt },
                          { label: "Open confirmed quotation", href: `/admin/quotations/${ord.quotationId}?revision=${ord.quoteRevision ?? 0}` },
                          { label: "Client PO & files", onClick: () => openUploadModal(ord) },
                          { label: "Raise invoice", href: `/admin/invoices/new?orderId=${ord.id}` },
                          { label: "View full details", href: `/admin/file?type=ORDER&id=${ord.id}`, separator: true },
                          { label: "Edit sales order", onClick: () => openEditModal(ord) },
                          { label: "Undo confirmation", onClick: () => undoConfirm(ord), hidden: !ord.orderConfirmedAt },
                          { label: "Delete sales order", onClick: () => openDeleteModal(ord), danger: true, separator: true },
                        ]}
                      />
                    </td>

                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* VIEW & PRINT FORMAL CONTRACT AGREEMENT MODAL */}
      {/* ======================================================== */}
      {uploadModalOpen && orderToUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs" onClick={() => setUploadModalOpen(false)}>
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl p-5" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between mb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Client PO &amp; files</h3>
                <p className="text-xs text-slate-500">
                  <span className="font-mono font-bold text-emerald-700">{orderToUpload.orderNumber}</span> · {orderToUpload.clientName}
                </p>
              </div>
              <button type="button" onClick={() => setUploadModalOpen(false)} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100">
              Close</button>
            </div>
            <AttachmentsPanel
              entityType="ORDER"
              entityId={orderToUpload.id}
              kinds={["CLIENT_PO"]}
              onChange={() => fetchOrders()}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* EDIT WORK ORDER MODAL */}
      {/* ======================================================== */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl text-slate-900">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Edit3 className="w-5 h-5 text-blue-600" />
                Edit Sales Order: <span className="font-mono text-emerald-700">{editOrderNumber}</span>
              </h2>
              <button
                suppressHydrationWarning
                onClick={() => setEditModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-900"
              >
              Close</button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4">
              <p className="text-xs text-slate-500">Items, value, GST and terms are the confirmed quotation version's and cannot be changed here.</p>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Client PO Reference</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    value={editClientPoRef}
                    onChange={(e) => setEditClientPoRef(e.target.value)}
                    placeholder="e.g. PO-2026-99"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Project Status</label>
                  <select
                    suppressHydrationWarning
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="IN_PROGRESS">IN_PROGRESS</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="ON_HOLD">ON_HOLD</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  suppressHydrationWarning
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow-lg shadow-blue-500/20 cursor-pointer disabled:opacity-50"
                >
                  {savingEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* DELETE WORK ORDER MODAL */}
      {/* ======================================================== */}
      {deleteModalOpen && orderToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl text-slate-900">
            <div className="flex items-center gap-3 text-rose-600 mb-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Delete Sales Order</h3>
                <p className="text-xs text-slate-500">Permanently removes this project record.</p>
              </div>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed mb-4">
              Are you sure you want to delete Sales Order{" "}
              <span className="font-mono font-bold text-emerald-700">{orderToDelete.orderNumber}</span> for{" "}
              <span className="font-extrabold text-slate-900">{orderToDelete.clientName}</span>?
            </p>

            {deleteError && (
              <div className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {deleteError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
              <button
                suppressHydrationWarning
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900"
              >
                Cancel
              </button>
              <button
                suppressHydrationWarning
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg shadow-rose-600/20 cursor-pointer disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Yes, Delete Sales Order"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}