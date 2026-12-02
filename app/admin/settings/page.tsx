"use client";

import RowMenu from "@/components/admin/RowMenu";
import { useEffect, useState } from "react";
import {
  Settings,
  Building,
  Save,
  CheckCircle2,
  Landmark,
  FileText,
  Check,
  Star,
} from "lucide-react";

interface BankAccount {
  id: string;
  accountNickname: string;
  bankName: string;
  accountHolderName: string;
  accountNumber: string;
  ifscCode: string;
  branch: string | null;
  upiId: string | null;
  isDefault: boolean;
}

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<"PROFILE" | "BANKS">("PROFILE");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  // Profile Form
  const [formData, setFormData] = useState({
    companyName: "Kandhan Groups",
    address: "",
    phone: "",
    email: "",
    gstin: "",
    pan: "",
    defaultTerms: "",
    docPrefix: "KG",
    defaultGstRate: 18,
    defaultSacCode: "9954",
  });

  // Banks State
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [loadingBanks, setLoadingBanks] = useState(false);
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingBankId, setEditingBankId] = useState<string | null>(null);
  const [bankForm, setBankForm] = useState({
    accountNickname: "",
    bankName: "",
    accountHolderName: "Kandhan Groups",
    accountNumber: "",
    ifscCode: "",
    branch: "",
    upiId: "",
    isDefault: false,
  });

  useEffect(() => {
    fetchSettings();
    fetchBanks();
  }, []);

  async function fetchSettings() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/settings");
      const data = await res.json();
      if (res.ok && data.settings) {
        setFormData({
          companyName: data.settings.companyName || "Kandhan Groups",
          address: data.settings.address || "",
          phone: data.settings.phone || "",
          email: data.settings.email || "",
          gstin: data.settings.gstin || "",
          pan: data.settings.pan || "",
          defaultTerms: data.settings.defaultTerms || "",
          docPrefix: data.settings.docPrefix || "KG",
          defaultGstRate: data.settings.defaultGstRate ?? 18,
          defaultSacCode: data.settings.defaultSacCode || "9954",
        });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function fetchBanks() {
    setLoadingBanks(true);
    try {
      const res = await fetch("/api/admin/banks");
      const data = await res.json();
      if (res.ok && data.banks) {
        setBanks(data.banks);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingBanks(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedSuccess(false);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      if (res.ok) {
        setSavedSuccess(true);
        setTimeout(() => setSavedSuccess(false), 3000);
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "Failed to save company settings");
      }
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveBank(e: React.FormEvent) {
    e.preventDefault();
    try {
      const method = editingBankId ? "PUT" : "POST";
      const payload = editingBankId ? { ...bankForm, id: editingBankId } : bankForm;
      const res = await fetch("/api/admin/banks", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        setBankModalOpen(false);
        setEditingBankId(null);
        setBankForm({
          accountNickname: "",
          bankName: "",
          accountHolderName: "Kandhan Groups",
          accountNumber: "",
          ifscCode: "",
          branch: "",
          upiId: "",
          isDefault: false,
        });
        fetchBanks();
      } else {
        alert("Failed to save bank account");
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function handleSetDefaultBank(id: string) {
    try {
      const b = banks.find((x) => x.id === id);
      if (!b) return;
      await fetch("/api/admin/banks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...b, isDefault: true }),
      });
      fetchBanks();
    } catch (err) {
      console.error(err);
    }
  }

  async function handleDeleteBank(id: string, name: string) {
    if (!confirm(`Are you sure you want to delete bank account "${name}"?`)) {
      return;
    }
    try {
      const res = await fetch(`/api/admin/banks?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        if (editingBankId === id) {
          setBankModalOpen(false);
          setEditingBankId(null);
        }
        fetchBanks();
      } else {
        const data = await res.json();
        alert(data.error || "Failed to delete bank account");
      }
    } catch (err) {
      console.error(err);
      alert("Error deleting bank account");
    }
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
          <Settings className="w-6 h-6 text-amber-500" />
          Master Configuration & Company Suite
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Manage Kandhan Groups official branding, GSTIN, and multiple bank accounts.
        </p>
      </div>

      {/* Tabs Bar */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto scrollbar-none">
        <button
          suppressHydrationWarning
          onClick={() => setActiveTab("PROFILE")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
            activeTab === "PROFILE"
              ? "bg-[#0B192C] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          Company Profile & Letterhead
        </button>

        <button
          suppressHydrationWarning
          onClick={() => setActiveTab("BANKS")}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 ${
            activeTab === "BANKS"
              ? "bg-[#0B192C] text-white shadow-xs"
              : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
          }`}
        >
          Bank Accounts Registry ({banks.length})
        </button>
      </div>

      {/* ======================================================== */}
      {/* TAB 1: COMPANY PROFILE */}
      {/* ======================================================== */}
      {activeTab === "PROFILE" && (
        <form onSubmit={handleSaveProfile} className="space-y-6">
          {savedSuccess && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>Company settings successfully saved! Changes are now live across all quotations and invoices.</span>
            </div>
          )}

          <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2 uppercase tracking-wider">
              <Building className="w-4 h-4 text-amber-500" />
              Official Business Identity & Letterhead Header
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company Legal Trade Name *</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  required
                  value={formData.companyName}
                  onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">State GSTIN (15 Digits)</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  value={formData.gstin}
                  onChange={(e) => setFormData({ ...formData, gstin: e.target.value })}
                  placeholder="29ABCDE1234F1Z5 (29 = Karnataka)"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 uppercase font-mono focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company Income Tax PAN</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  value={formData.pan}
                  onChange={(e) => setFormData({ ...formData, pan: e.target.value })}
                  placeholder="AAAAA0000A"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 uppercase font-mono focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Document Number Prefix</label>
                <input suppressHydrationWarning type="text" maxLength={4} value={formData.docPrefix}
                  onChange={(e) => setFormData({ ...formData, docPrefix: e.target.value.toUpperCase() })}
                  placeholder="KG" className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 uppercase font-mono focus:outline-none" />
                <p className="text-[10px] text-slate-500 mt-1">New numbers look like {formData.docPrefix || "KG"}/INV/26-27/001</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Default GST %</label>
                  <select suppressHydrationWarning value={formData.defaultGstRate}
                    onChange={(e) => setFormData({ ...formData, defaultGstRate: Number(e.target.value) })} className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none">
                    {[0, 5, 12, 18, 28].map((r) => (<option key={r} value={r}>{r}%</option>))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Default SAC Code</label>
                  <input suppressHydrationWarning type="text" value={formData.defaultSacCode}
                    onChange={(e) => setFormData({ ...formData, defaultSacCode: e.target.value })}
                    placeholder="9954" className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 font-mono focus:outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Contact Phone</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  placeholder="+91 94883 44434"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Business Email</label>
                <input
                  suppressHydrationWarning
                  type="email"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  placeholder="kandhangroups@gmail.com"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Registered Business Address</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  placeholder="Perundurai Road, Erode, Tamil Nadu 638052"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2 uppercase tracking-wider">
              <FileText className="w-4 h-4 text-blue-500" />
              Standard Terms, Conditions & Payment Milestones
            </h2>
            <p className="text-xs text-slate-500">
              Default terms and payment conditions automatically loaded on new Quotations, Sales Orders, and Contracts.
            </p>

            <textarea
              suppressHydrationWarning
              rows={6}
              value={formData.defaultTerms}
              onChange={(e) => setFormData({ ...formData, defaultTerms: e.target.value })}
              placeholder="1. Payment Milestones: 20% Mobilization Advance, 40% Structure completion, 30% Plastering & Flooring, 10% on Final Handover.&#10;2. Water and 3-phase electricity to be provided at site by the client.&#10;3. Cement and Steel rates are subject to market escalation if project duration exceeds 6 months.&#10;4. Defect liability period is 12 calendar months from handover date."
              className="w-full px-3 py-2.5 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 font-mono leading-relaxed focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end">
            <button
              suppressHydrationWarning
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs shadow-md shadow-amber-500/20 cursor-pointer disabled:opacity-50 transition"
            >
              {saving ? "Saving Changes..." : "Save Company Profile"}
            </button>
          </div>
        </form>
      )}

      {/* ======================================================== */}
      {/* TAB 2: BANK ACCOUNTS REGISTRY */}
      {/* ======================================================== */}
      {activeTab === "BANKS" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Landmark className="w-4 h-4 text-amber-500" />
                Selectable Company Bank Accounts
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Register multiple bank accounts (Current, Project Escrow, SBI). When creating quotes or invoices, pick which bank to print.
              </p>
            </div>
            <button
              suppressHydrationWarning
              onClick={() => {
                setEditingBankId(null);
                setBankForm({
                  accountNickname: "",
                  bankName: "",
                  accountHolderName: "Kandhan Groups",
                  accountNumber: "",
                  ifscCode: "",
                  branch: "",
                  upiId: "",
                  isDefault: banks.length === 0,
                });
                setBankModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-xs cursor-pointer transition"
            >
              Add Bank Account
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {banks.map((b) => (
              <div
                key={b.id}
                className={`p-5 rounded-2xl border transition shadow-xs ${
                  b.isDefault
                    ? "bg-amber-50/60 border-amber-300 ring-1 ring-amber-400"
                    : "bg-white border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-slate-900 text-sm">{b.accountNickname}</span>
                      {b.isDefault && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-slate-950 flex items-center gap-1">
                          <Star className="w-3 h-3 fill-slate-950" /> Default
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-slate-700 mt-1">{b.bankName}</div>
                  </div>

                  <RowMenu
                    items={[
                      { label: "Make default", onClick: () => handleSetDefaultBank(b.id), hidden: b.isDefault },
                      {
                        label: "Edit bank account",
                        onClick: () => {
                          setEditingBankId(b.id);
                          setBankForm({
                            accountNickname: b.accountNickname,
                            bankName: b.bankName,
                            accountHolderName: b.accountHolderName,
                            accountNumber: b.accountNumber,
                            ifscCode: b.ifscCode,
                            branch: b.branch || "",
                            upiId: b.upiId || "",
                            isDefault: b.isDefault,
                          });
                          setBankModalOpen(true);
                        },
                      },
                      { label: "Delete bank account", onClick: () => handleDeleteBank(b.id, b.accountNickname || b.bankName), danger: true, separator: true },
                    ]}
                  />

                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] uppercase text-slate-400 font-bold block">Account Number</span>
                    <span className="font-mono font-bold text-slate-900">{b.accountNumber}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-400 font-bold block">IFSC Code</span>
                    <span className="font-mono font-bold text-slate-900">{b.ifscCode}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-400 font-bold block">Beneficiary</span>
                    <span className="text-slate-700">{b.accountHolderName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-400 font-bold block">Branch</span>
                    <span className="text-slate-700">{b.branch || "Not Specified"}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: ADD / EDIT BANK ACCOUNT */}
      {/* ======================================================== */}
      {bankModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl p-6 text-slate-900">
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Landmark className="w-5 h-5 text-amber-500" />
                {editingBankId ? "Edit Company Bank Account" : "Register Company Bank Account"}
              </h2>
              <button
                suppressHydrationWarning
                onClick={() => setBankModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-900 cursor-pointer"
              >
              Close</button>
            </div>

            <form onSubmit={handleSaveBank} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Account Nickname *</label>
                <input
                  suppressHydrationWarning
                  type="text"
                  required
                  value={bankForm.accountNickname}
                  onChange={(e) => setBankForm({ ...bankForm, accountNickname: e.target.value })}
                  placeholder="e.g. HDFC Main Operating Current A/C"
                  className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Name *</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    required
                    value={bankForm.bankName}
                    onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
                    placeholder="e.g. HDFC Bank Ltd"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Beneficiary Name *</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    required
                    value={bankForm.accountHolderName}
                    onChange={(e) => setBankForm({ ...bankForm, accountHolderName: e.target.value })}
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Account Number *</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    required
                    value={bankForm.accountNumber}
                    onChange={(e) => setBankForm({ ...bankForm, accountNumber: e.target.value })}
                    placeholder="50200088991122"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs font-mono focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">IFSC Code *</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    required
                    value={bankForm.ifscCode}
                    onChange={(e) => setBankForm({ ...bankForm, ifscCode: e.target.value.toUpperCase() })}
                    placeholder="HDFC0001420"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs uppercase font-mono focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Branch Name</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    value={bankForm.branch}
                    onChange={(e) => setBankForm({ ...bankForm, branch: e.target.value })}
                    placeholder="Perundurai Main Branch"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">UPI ID (Optional)</label>
                  <input
                    suppressHydrationWarning
                    type="text"
                    value={bankForm.upiId}
                    onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })}
                    placeholder="kandhan@hdfcbank"
                    className="w-full px-3 py-2 bg-white border border-slate-300 text-slate-900 rounded-xl text-xs focus:border-amber-500 focus:ring-1 focus:ring-amber-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  suppressHydrationWarning
                  type="checkbox"
                  id="defaultBankCheck"
                  checked={bankForm.isDefault}
                  onChange={(e) => setBankForm({ ...bankForm, isDefault: e.target.checked })}
                  className="w-4 h-4 rounded text-amber-500 focus:ring-amber-400"
                />
                <label htmlFor="defaultBankCheck" className="text-xs font-medium text-slate-700 cursor-pointer">
                  Set as default account on new quotes & invoices
                </label>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                {editingBankId ? (
                  <button
                    suppressHydrationWarning
                    type="button"
                    onClick={() => {
                      const current = banks.find((x) => x.id === editingBankId);
                      handleDeleteBank(editingBankId, current?.accountNickname || current?.bankName || "this bank account");
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold transition cursor-pointer border border-rose-200"
                  >
                     Delete Account
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    suppressHydrationWarning
                    type="button"
                    onClick={() => setBankModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    suppressHydrationWarning
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-md shadow-amber-500/20 cursor-pointer transition"
                  >
                    {editingBankId ? "Update Bank Account" : "Save Bank Account"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
