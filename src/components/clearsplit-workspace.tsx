"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  Copy,
  FileText,
  Image as ImageIcon,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { EmptyStateCard, ExplorePromptModal, VisitorBanner } from "@daviandrade/ui";
import { toast } from "sonner";
import { ModalDialog } from "@/components/modal-dialog";
import { PixQrCode } from "@/components/pix-qr-code";
import { usePreferences } from "@/components/preferences";
import {
  buildPixCards,
  categoryVisual,
  centsToInputValue,
  createClientUuid,
  localizeExpenseTitle,
  memberInitials,
  memberToneIndex,
  paymentMethodLabel,
  paymentStatusLabel,
  requestWorkspaceApi,
  type PixCardItem,
} from "@/components/workspace-helpers";
import type { DebtTransfer, ExpenseRecord } from "@/lib/fintech/ledger";
import { formatBRL, parseCurrencyInputToCents } from "@/lib/fintech/money";
import type { PublicPaymentIntent, PublicWorkspaceSnapshot } from "@/lib/fintech/store";
import { redirectToAuthLogin } from "@/lib/login-redirect";
import {
  downloadReceiptPdf,
  downloadReceiptPng,
  type ReceiptExportData,
} from "@/lib/receipt-export";

export type WorkspaceSnapshot = PublicWorkspaceSnapshot;

type ActiveTab = "pix" | "statement";

function InlineError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="cs-form-error" role="alert">
      <AlertCircle size={15} aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export function ClearSplitWorkspace({
  initialSnapshot,
  signedIn,
  registeredName = null,
}: {
  initialSnapshot: WorkspaceSnapshot;
  signedIn: boolean;
  registeredName?: string | null;
}) {
  const { language, t } = usePreferences();
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot>(initialSnapshot);
  const [activeTab, setActiveTab] = useState<ActiveTab>("pix");
  const [visitorPopupOpen, setVisitorPopupOpen] = useState(!signedIn);
  const [activeIntentId, setActiveIntentId] = useState<string | null>(null);
  const [memberReceiptId, setMemberReceiptId] = useState<string | null>(null);
  const [leaderPanelOpen, setLeaderPanelOpen] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  const [expenseTitle, setExpenseTitle] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseCategory, setExpenseCategory] = useState("Food");
  const [paidByMemberId, setPaidByMemberId] = useState(
    initialSnapshot.group.members[0]?.id ?? "m_leader",
  );
  const [participantIds, setParticipantIds] = useState<string[]>(
    initialSnapshot.group.members.map((m) => m.id),
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [submittingExpense, setSubmittingExpense] = useState(false);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);

  const initialLeader =
    initialSnapshot.group.members.find((m) => m.role === "leader") ??
    initialSnapshot.group.members[0];
  const initialOtherMember =
    initialSnapshot.group.members.find((m) => m.id !== initialLeader?.id) ??
    initialSnapshot.group.members[0];

  const [newMemberName, setNewMemberName] = useState("");
  const [memberError, setMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);

  const [leaderPixInput, setLeaderPixInput] = useState("");
  const [leaderError, setLeaderError] = useState<string | null>(null);
  const [savingLeaderPix, setSavingLeaderPix] = useState(false);

  const [manualPayerId, setManualPayerId] = useState(initialOtherMember?.id ?? "");
  const [manualAmount, setManualAmount] = useState("");
  const [manualMethod, setManualMethod] = useState<"cash" | "external_pix" | "transfer">("cash");
  const [manualError, setManualError] = useState<string | null>(null);
  const [savingManual, setSavingManual] = useState(false);

  const [creatingIntentFor, setCreatingIntentFor] = useState<string | null>(null);
  const [updatingPayment, setUpdatingPayment] = useState(false);
  const [exportingType, setExportingType] = useState<"png" | "pdf" | null>(null);
  const [copiedBr, setCopiedBr] = useState(false);
  const [simNoticeOpen, setSimNoticeOpen] = useState(!signedIn);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  const { group, debts } = snapshot;
  const memberById = new Map(group.members.map((m) => [m.id, m]));
  const organizer = group.members.find((m) => m.role === "leader") ?? group.members[0];
  const organizerId = organizer?.id ?? "";
  const nonLeaderMembers = group.members.filter((m) => m.id !== organizerId);
  const displayOwnerName = registeredName?.trim() || organizer?.name || t("appName");

  const totalExpensesCents = group.expenses.reduce((acc, exp) => acc + exp.amountCents, 0);
  const totalSettledCents = group.paymentIntents
    .filter((pi) => pi.status === "settled")
    .reduce((acc, pi) => acc + pi.amountCents, 0);
  const totalPendingCents = debts.reduce((acc, debt) => acc + debt.amountCents, 0);
  const ownerShareCents = group.expenses.reduce(
    (acc, exp) => acc + (exp.shares[organizerId] ?? 0),
    0,
  );
  const perPersonCents =
    group.members.length > 0 ? Math.round(totalExpensesCents / group.members.length) : 0;

  const pixCards = buildPixCards(snapshot, organizerId, ownerShareCents);
  const pendingCards = pixCards.filter((card) => card.kind === "pending");
  const paidCards = pixCards.filter((card) => card.kind !== "pending");

  const activeIntent = activeIntentId
    ? (group.paymentIntents.find((pi) => pi.id === activeIntentId) ?? null)
    : null;
  const memberReceipt = memberReceiptId ? (memberById.get(memberReceiptId) ?? null) : null;
  const memberReceiptBills = memberReceipt
    ? group.expenses.filter((exp) => exp.paidByMemberId === memberReceipt.id)
    : [];
  const memberReceiptPaidTotal = memberReceiptBills.reduce((acc, exp) => acc + exp.amountCents, 0);
  const memberReceiptShare = memberReceipt
    ? group.expenses.reduce((acc, exp) => acc + (exp.shares[memberReceipt.id] ?? 0), 0)
    : 0;

  const hasOpenModal =
    expenseModalOpen || activeIntent !== null || memberReceipt !== null || leaderPanelOpen;

  useEffect(() => {
    if (!hasOpenModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setExpenseModalOpen(false);
      setEditingExpenseId(null);
      setActiveIntentId(null);
      setMemberReceiptId(null);
      setLeaderPanelOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasOpenModal]);

  const receiptPixPayments = group.paymentIntents
    .filter((pi) => pi.status !== "expired")
    .sort(
      (a, b) =>
        Date.parse(b.refundedAt ?? b.settledAt ?? b.createdAt) -
        Date.parse(a.refundedAt ?? a.settledAt ?? a.createdAt),
    );

  const locale = language === "pt" ? "pt-BR" : "en-US";
  const latestTimestamp =
    receiptPixPayments[0]?.settledAt ?? group.expenses[0]?.createdAt ?? group.createdAt;
  const receiptDateText = new Date(latestTimestamp).toLocaleDateString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  function receiptPixLabel(pi: PublicPaymentIntent): string {
    const from = memberById.get(pi.fromMemberId)?.name.split(" ")[0] ?? pi.fromMemberId;
    const to = memberById.get(pi.toMemberId)?.name.split(" ")[0] ?? pi.toMemberId;
    const prefix = pi.status === "refunded" ? t("receiptRefundFrom") : t("receiptPixFrom");
    return `${prefix} ${from} ${t("receiptPixTo")} ${to}`;
  }

  function pendingSummaryLabel() {
    if (debts.length === 0) return t("allSquaredShort");
    if (debts.length === 1) return t("pendingCountOne");
    return `${debts.length} ${t("pendingCountMany")}`;
  }

  function buildReceiptData(): ReceiptExportData {
    return {
      brandName: t("appName"),
      receiptTitle: t("receiptTitle"),
      ownerName: displayOwnerName,
      dateText: receiptDateText,
      billsHeading: t("receiptBillsHeading"),
      bills: group.expenses.map((exp) => {
        const payer = memberById.get(exp.paidByMemberId)?.name.split(" ")[0] ?? exp.paidByMemberId;
        return {
          title: localizeExpenseTitle(exp.id, exp.title, t),
          subtitle: `${t("paidByLabel")} ${payer}`,
          amountText: formatBRL(exp.amountCents, language),
        };
      }),
      pixHeading: t("receiptPixHeading"),
      pixItems: receiptPixPayments.map((pi) => ({
        title: receiptPixLabel(pi),
        subtitle: `${paymentMethodLabel(pi.paymentMethod, t)} · ${paymentStatusLabel(pi.status, t)}`,
        amountText: formatBRL(pi.amountCents, language),
        highlight: pi.status === "settled",
      })),
      totals: [
        { label: t("receiptTotalBills"), value: formatBRL(totalExpensesCents, language), bold: true },
        { label: t("receiptPerPerson"), value: formatBRL(perPersonCents, language) },
        { label: t("receiptTotalPaid"), value: formatBRL(totalSettledCents, language) },
        { label: t("receiptTotalPending"), value: formatBRL(totalPendingCents, language) },
      ],
      footerNote: signedIn ? t("receiptFooterProd") : t("receiptFooterDemo"),
      fileBaseName: `clearsplit-comprovante-${group.id}`,
    };
  }

  async function handleExportReceipt(format: "png" | "pdf") {
    setExportingType(format);
    try {
      const data = buildReceiptData();
      if (format === "png") {
        await downloadReceiptPng(data);
        toast.success(t("exportDoneImage"));
      } else {
        await downloadReceiptPdf(data);
        toast.success(t("exportDonePdf"));
      }
    } catch {
      toast.error(t("exportError"));
    } finally {
      setExportingType(null);
    }
  }

  function openLeaderPanel() {
    if (!signedIn) {
      setVisitorPopupOpen(true);
      return;
    }
    setLeaderPixInput("");
    setLeaderError(null);
    setMemberError(null);
    setManualError(null);
    setNewMemberName("");
    setManualPayerId(debts[0]?.fromMemberId ?? nonLeaderMembers[0]?.id ?? "");
    setManualAmount("");
    setLeaderPanelOpen(true);
  }

  async function handleAddMember(event: FormEvent) {
    event.preventDefault();
    setMemberError(null);
    const trimmed = newMemberName.trim();
    if (trimmed.length < 2) {
      setMemberError(t("memberNameError"));
      return;
    }
    setAddingMember(true);
    const { ok, data } = await requestWorkspaceApi("/api/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: trimmed }),
    });
    setAddingMember(false);
    if (!ok || !data?.snapshot) {
      setMemberError(t("memberNameError"));
      toast.error(t("memberNameError"));
      return;
    }
    setSnapshot(data.snapshot);
    setParticipantIds(data.snapshot.group.members.map((m) => m.id));
    if (!manualPayerId) {
      const added = data.snapshot.group.members.find((m) => m.id !== organizerId);
      if (added) setManualPayerId(added.id);
    }
    setNewMemberName("");
    toast.success(t("memberAdded"));
  }

  async function handleRemoveMember(memberId: string) {
    setRemovingMemberId(memberId);
    setMemberError(null);
    const { ok, data } = await requestWorkspaceApi(`/api/members/${memberId}`, {
      method: "DELETE",
    });
    setRemovingMemberId(null);
    if (!ok || !data?.snapshot) {
      setMemberError(t("memberRemoveBlocked"));
      toast.error(t("memberRemoveBlocked"));
      return;
    }
    setSnapshot(data.snapshot);
    setParticipantIds(data.snapshot.group.members.map((m) => m.id));
    toast.success(t("memberRemoved"));
  }

  async function handleSaveLeaderPix(event: FormEvent) {
    event.preventDefault();
    setLeaderError(null);
    setSavingLeaderPix(true);
    const { ok, data } = await requestWorkspaceApi("/api/workspace", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pixKey: leaderPixInput.trim() }),
    });
    setSavingLeaderPix(false);
    if (!ok || !data?.snapshot) {
      setLeaderError(t("pixKeyInvalid"));
      toast.error(t("pixKeyInvalid"));
      return;
    }
    setSnapshot(data.snapshot);
    setLeaderPixInput("");
    toast.success(t("pixKeySaved"));
  }

  async function handleRecordManualPayment(event: FormEvent) {
    event.preventDefault();
    setManualError(null);
    const cents = parseCurrencyInputToCents(manualAmount);
    if (!cents || !manualPayerId) {
      setManualError(t("manualPaymentError"));
      toast.error(t("manualPaymentError"));
      return;
    }
    setSavingManual(true);
    const { ok, data } = await requestWorkspaceApi("/api/payments/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fromMemberId: manualPayerId,
        toMemberId: organizerId,
        amountCents: cents,
        method: manualMethod,
      }),
    });
    setSavingManual(false);
    if (!ok || !data?.snapshot) {
      setManualError(t("manualPaymentError"));
      toast.error(t("manualPaymentError"));
      return;
    }
    setSnapshot(data.snapshot);
    setManualAmount("");
    setLeaderPanelOpen(false);
    toast.success(t("manualPaymentSaved"));
  }

  function openNewExpenseModal() {
    setEditingExpenseId(null);
    setExpenseTitle("");
    setExpenseAmount("");
    setExpenseCategory("Food");
    setPaidByMemberId(organizerId || group.members[0]?.id || "m_leader");
    setParticipantIds(group.members.map((m) => m.id));
    setFormError(null);
    setExpenseModalOpen(true);
  }

  function openEditExpenseModal(exp: ExpenseRecord) {
    setEditingExpenseId(exp.id);
    setExpenseTitle(localizeExpenseTitle(exp.id, exp.title, t));
    setExpenseAmount(centsToInputValue(exp.amountCents, language));
    setExpenseCategory(exp.category);
    setPaidByMemberId(exp.paidByMemberId);
    const shareIds = Object.keys(exp.shares);
    setParticipantIds(shareIds.length > 0 ? shareIds : group.members.map((m) => m.id));
    setFormError(null);
    setExpenseModalOpen(true);
  }

  function toggleParticipant(memberId: string) {
    setParticipantIds((prev) =>
      prev.includes(memberId) ? prev.filter((id) => id !== memberId) : [...prev, memberId],
    );
  }

  async function handleSaveExpense(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const trimmedTitle = expenseTitle.trim();
    if (trimmedTitle.length < 2) {
      setFormError(t("expenseErrorTitle"));
      titleInputRef.current?.focus();
      return;
    }
    const cents = parseCurrencyInputToCents(expenseAmount);
    if (!cents) {
      setFormError(t("expenseErrorAmount"));
      amountInputRef.current?.focus();
      return;
    }
    if (participantIds.length === 0) {
      setFormError(t("expenseErrorParticipants"));
      return;
    }

    setSubmittingExpense(true);
    const isEditing = editingExpenseId !== null;
    const { ok, data } = await requestWorkspaceApi(
      isEditing ? `/api/expenses/${editingExpenseId}` : "/api/expenses",
      {
        method: isEditing ? "PATCH" : "POST",
        headers: isEditing
          ? { "Content-Type": "application/json" }
          : { "Content-Type": "application/json", "Idempotency-Key": createClientUuid() },
        body: JSON.stringify({
          title: trimmedTitle,
          category: expenseCategory,
          paidByMemberId,
          amountCents: cents,
          participantIds,
        }),
      },
    );
    setSubmittingExpense(false);
    if (!ok || !data?.snapshot) {
      setFormError(t("accountActionError"));
      toast.error(t("accountActionError"));
      return;
    }
    setSnapshot(data.snapshot);
    setExpenseModalOpen(false);
    setEditingExpenseId(null);
    setExpenseTitle("");
    setExpenseAmount("");
    toast.success(isEditing ? t("accountUpdated") : t("expenseAdded"));
  }

  async function handleDeleteExpense(expenseId: string) {
    setDeletingExpenseId(expenseId);
    const { ok, data } = await requestWorkspaceApi(`/api/expenses/${expenseId}`, {
      method: "DELETE",
    });
    setDeletingExpenseId(null);
    if (!ok || !data?.snapshot) {
      toast.error(t("accountActionError"));
      return;
    }
    setSnapshot(data.snapshot);
    toast.success(t("accountDeleted"));
  }

  async function handleOpenPix(debt: DebtTransfer) {
    setCreatingIntentFor(debt.id);
    const { ok, data } = await requestWorkspaceApi<{ intent?: PublicPaymentIntent }>(
      "/api/payments/intents",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": createClientUuid(),
        },
        body: JSON.stringify({
          fromMemberId: debt.fromMemberId,
          toMemberId: debt.toMemberId,
        }),
      },
    );
    setCreatingIntentFor(null);
    if (data?.snapshot) setSnapshot(data.snapshot);
    if (!ok || !data?.intent) {
      toast.error(t("pixCreateError"));
      return;
    }
    setCopiedBr(false);
    setActiveIntentId(data.intent.id);
  }

  function handleCardPress(card: PixCardItem) {
    if (card.kind === "pending") {
      void handleOpenPix(card.debt);
      return;
    }
    if (card.kind === "paid") {
      setCopiedBr(false);
      setActiveIntentId(card.intent.id);
      return;
    }
    setMemberReceiptId(card.fromMemberId);
  }

  async function handlePaymentAction(intentId: string, action: "settle" | "refund") {
    setUpdatingPayment(true);
    const { ok, data } = await requestWorkspaceApi("/api/payments/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intentId, scenario: action }),
    });
    setUpdatingPayment(false);
    if (data?.snapshot) setSnapshot(data.snapshot);
    if (ok) {
      toast.success(action === "refund" ? t("pixRefundToast") : t("pixPaidToast"));
    } else {
      toast.error(t("pixActionError"));
    }
  }

  async function handleResetWorkspace() {
    try {
      const res = await fetch("/api/workspace", { method: "DELETE" });
      if (!res.ok) return;
      const next = (await res.json()) as WorkspaceSnapshot;
      setSnapshot(next);
      setParticipantIds(next.group.members.map((m) => m.id));
      setActiveIntentId(null);
      setMemberReceiptId(null);
      setLeaderPanelOpen(false);
      toast.success(signedIn ? t("wipeDataDone") : t("resetDone"));
    } catch {
      toast.error(t("accountActionError"));
    }
  }

  async function handleCopyPix(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedBr(true);
      toast.success(t("copiedPix"));
      window.setTimeout(() => setCopiedBr(false), 1800);
    } catch {
      toast.error(t("clipboardError"));
    }
  }

  const isPixIntent = !activeIntent?.paymentMethod || activeIntent.paymentMethod === "pix";
  const showPixKeyRow =
    activeIntent?.paymentMethod !== "cash" && activeIntent?.paymentMethod !== "transfer";

  return (
    <>
      {!signedIn ? <VisitorBanner language={language} /> : null}

      <ExplorePromptModal
        open={visitorPopupOpen}
        language={language}
        eyebrow={t("visitorModalEyebrow")}
        title={t("visitorModalTitle")}
        body={t("visitorModalBody")}
        signInLabel={t("visitorModalSignIn")}
        continueLabel={t("visitorModalContinue")}
        dismissLabel={t("closeModal")}
        onSignIn={redirectToAuthLogin}
        onContinue={() => setVisitorPopupOpen(false)}
      />

      <main id="main-content" className="cs-main" tabIndex={-1}>
        <div className="cs-topbar">
          <div className="cs-owner-chip">
            <span className="cs-avatar is-tone-0" aria-hidden="true">
              {memberInitials(displayOwnerName)}
            </span>
            <h1>{displayOwnerName}</h1>
          </div>

          <div className="cs-topbar-actions">
            <button
              type="button"
              className="cs-btn-secondary cs-btn-xs"
              onClick={openLeaderPanel}
              aria-label={t("leaderPanelAria")}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>{t("leaderPanelBtn")}</span>
            </button>

            <div className="cs-tabs" role="tablist" aria-label={t("tabsLabel")}>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "pix"}
                className={`cs-tab ${activeTab === "pix" ? "is-active" : ""}`}
                onClick={() => setActiveTab("pix")}
              >
                {t("tabPix")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "statement"}
                className={`cs-tab ${activeTab === "statement" ? "is-active" : ""}`}
                onClick={() => setActiveTab("statement")}
              >
                {t("tabStatement")}
              </button>
            </div>

            {!signedIn ? (
              <button
                type="button"
                className="cs-icon-pill"
                onClick={handleResetWorkspace}
                aria-label={t("resetDemoAria")}
                title={t("resetDemo")}
              >
                <RotateCcw size={15} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {activeTab === "pix" ? (
          <div className="cs-stack" role="tabpanel">
            <section className="cs-card">
              <header className="cs-card-head cs-card-head-row">
                <h2>{t("accountsTitle")}</h2>
                <button
                  type="button"
                  className="cs-add-circle-btn"
                  aria-label={t("addBillAria")}
                  title={t("addBillAria")}
                  onClick={openNewExpenseModal}
                >
                  <Plus size={17} aria-hidden="true" />
                </button>
              </header>

              {group.expenses.length === 0 ? (
                <EmptyStateCard title={t("noAccountsTitle")} description={t("noAccountsBody")} />
              ) : (
                <ul className="cs-list">
                  {group.expenses.map((exp) => {
                    const payer = memberById.get(exp.paidByMemberId);
                    const { tone, Icon } = categoryVisual(exp.category);
                    const count = Object.keys(exp.shares).length;
                    const countLabel = `${count} ${count === 1 ? t("personSingular") : t("personPlural")}`;
                    const label = localizeExpenseTitle(exp.id, exp.title, t);

                    return (
                      <li key={exp.id} className="cs-row">
                        <div className="cs-row-lead">
                          <span className={`cs-cat-icon is-${tone}`} aria-hidden="true">
                            <Icon size={15} />
                          </span>
                          <div className="cs-row-copy">
                            <p className="cs-row-title">{label}</p>
                            <p className="cs-row-sub">
                              {t("paidByLabel")} {payer?.name.split(" ")[0] ?? exp.paidByMemberId} ·{" "}
                              {countLabel}
                            </p>
                          </div>
                        </div>

                        <div className="cs-account-right">
                          <span className="cs-amount">{formatBRL(exp.amountCents, language)}</span>
                          <div className="cs-account-actions">
                            <button
                              type="button"
                              className="cs-mini-icon-btn"
                              aria-label={`${t("editAccountAria")}: ${label}`}
                              onClick={() => openEditExpenseModal(exp)}
                            >
                              <Pencil size={14} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              className="cs-mini-icon-btn is-danger"
                              disabled={deletingExpenseId === exp.id}
                              aria-label={`${t("deleteAccountAria")}: ${label}`}
                              onClick={() => handleDeleteExpense(exp.id)}
                            >
                              <Trash2 size={14} aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="cs-card-total-row">
                <span className="cs-bank-label">{t("totalSpentLabel")}</span>
                <strong className="cs-card-total-amount">
                  {formatBRL(totalExpensesCents, language)}
                </strong>
              </div>
            </section>

            <section className="cs-card">
              <header className="cs-card-head">
                <h2>{t("pixSectionTitle")}</h2>
              </header>

              {pixCards.length === 0 ? (
                <EmptyStateCard title={t("allSettledTitle")} description={t("allSettledBody")} />
              ) : (
                <div className="cs-pix-groups">
                  {pendingCards.length > 0 ? (
                    <div className="cs-pix-group">
                      <h3 className="cs-pix-group-title">{t("groupPendingTitle")}</h3>
                      <ul className="cs-pix-grid">
                        {pendingCards.map((card) => {
                          const from = memberById.get(card.fromMemberId);
                          const to = memberById.get(card.toMemberId);
                          const showReceiver = card.toMemberId !== organizerId;
                          const isLoading =
                            card.kind === "pending" && creatingIntentFor === card.debt.id;
                          const firstName = from?.name.split(" ")[0] ?? "?";
                          const actionLabel = isLoading ? t("openingPix") : t("payBtn");

                          return (
                            <li key={card.key}>
                              <button
                                type="button"
                                className="cs-pix-tile"
                                disabled={isLoading}
                                aria-label={`${firstName} · ${formatBRL(card.amountCents, language)} · ${actionLabel}`}
                                onClick={() => handleCardPress(card)}
                              >
                                <div className="cs-pix-tile-top">
                                  <div className="cs-pix-tile-head">
                                    <span
                                      className={`cs-avatar is-tone-${memberToneIndex(card.fromMemberId)}`}
                                      aria-hidden="true"
                                    >
                                      {memberInitials(from?.name ?? "?")}
                                    </span>
                                    <div className="cs-pix-tile-who">
                                      <span className="cs-pix-tile-name">{firstName}</span>
                                      {showReceiver ? (
                                        <span className="cs-pix-tile-target">
                                          {t("toPrefix")} {to?.name.split(" ")[0]}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>
                                </div>

                                <span className="cs-pix-tile-amount">
                                  {formatBRL(card.amountCents, language)}
                                </span>

                                <span className="cs-btn-pix cs-btn-full" aria-hidden="true">
                                  <QrCode size={15} />
                                  <span>{actionLabel}</span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}

                  {paidCards.length > 0 ? (
                    <div className="cs-pix-group">
                      <h3 className="cs-pix-group-title">{t("groupPaidTitle")}</h3>
                      <ul className="cs-pix-grid">
                        {paidCards.map((card) => {
                          const from = memberById.get(card.fromMemberId);
                          const to = memberById.get(card.toMemberId);
                          const showReceiver = card.toMemberId !== organizerId;
                          const firstName = from?.name.split(" ")[0] ?? "?";
                          const subtitle =
                            card.kind === "leader"
                              ? t("leaderLabel")
                              : card.kind === "paid"
                                ? `${paymentMethodLabel(card.intent.paymentMethod, t)}${
                                    showReceiver ? ` · ${t("toPrefix")} ${to?.name.split(" ")[0]}` : ""
                                  }`
                                : showReceiver
                                  ? `${t("toPrefix")} ${to?.name.split(" ")[0]}`
                                  : null;

                          return (
                            <li key={card.key}>
                              <button
                                type="button"
                                className="cs-pix-tile is-paid"
                                aria-label={`${firstName} · ${formatBRL(card.amountCents, language)} · ${t("viewReceiptBtn")}`}
                                onClick={() => handleCardPress(card)}
                              >
                                <div className="cs-pix-tile-top">
                                  <div className="cs-pix-tile-head">
                                    <span
                                      className={`cs-avatar is-tone-${memberToneIndex(card.fromMemberId)}`}
                                      aria-hidden="true"
                                    >
                                      {memberInitials(from?.name ?? "?")}
                                    </span>
                                    <div className="cs-pix-tile-who">
                                      <span className="cs-pix-tile-name">{firstName}</span>
                                      {subtitle ? (
                                        <span className="cs-pix-tile-target">{subtitle}</span>
                                      ) : null}
                                    </div>
                                  </div>
                                  <span className="cs-paid-dot" title={t("statusSettled")}>
                                    <Check size={13} strokeWidth={3} aria-hidden="true" />
                                    <span className="sr-only">{t("statusSettled")}</span>
                                  </span>
                                </div>

                                <span className="cs-pix-tile-amount">
                                  {formatBRL(card.amountCents, language)}
                                </span>

                                <span className="cs-btn-receipt cs-btn-full" aria-hidden="true">
                                  <ReceiptText size={15} />
                                  <span>{t("viewReceiptBtn")}</span>
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )}

              <div className="cs-card-total-row" role="status" aria-label={t("remainingTitle")}>
                <div className="cs-remaining-head">
                  <span className="cs-bank-label">{t("remainingTitle")}</span>
                  <span className={`cs-bank-status ${debts.length === 0 ? "is-clear" : ""}`}>
                    {pendingSummaryLabel()}
                  </span>
                </div>
                <strong className="cs-card-total-amount">
                  {formatBRL(totalPendingCents, language)}
                </strong>
              </div>
            </section>
          </div>
        ) : null}

        {activeTab === "statement" ? (
          <div className="cs-receipt-wrap" role="tabpanel">
            <div className="cs-receipt-actions">
              <button
                type="button"
                className="cs-btn-secondary cs-btn-xs"
                disabled={exportingType !== null}
                aria-label={t("exportImageAria")}
                onClick={() => handleExportReceipt("png")}
              >
                <ImageIcon size={14} aria-hidden="true" />
                <span>{t("exportImage")}</span>
              </button>
              <button
                type="button"
                className="cs-btn-primary cs-btn-xs"
                disabled={exportingType !== null}
                aria-label={t("exportPdfAria")}
                onClick={() => handleExportReceipt("pdf")}
              >
                <FileText size={14} aria-hidden="true" />
                <span>{t("exportPdf")}</span>
              </button>
            </div>

            <article className="cs-receipt" aria-label={t("receiptTitle")}>
              <div className="cs-receipt-head">
                <span className="cs-receipt-mark" aria-hidden="true">
                  C
                </span>
                <p className="cs-receipt-brand">{t("appName")}</p>
                <h2>{t("receiptTitle")}</h2>
                <p className="cs-receipt-meta">
                  {displayOwnerName} · {receiptDateText}
                </p>
              </div>

              <hr className="cs-receipt-divider" />

              {group.expenses.length > 0 ? (
                <>
                  <div className="cs-receipt-section">
                    <p className="cs-receipt-section-title">{t("receiptBillsHeading")}</p>
                    <ul className="cs-receipt-list">
                      {group.expenses.map((exp) => {
                        const payer =
                          memberById.get(exp.paidByMemberId)?.name.split(" ")[0] ??
                          exp.paidByMemberId;
                        return (
                          <li key={exp.id} className="cs-receipt-item">
                            <div>
                              <p className="cs-receipt-item-title">
                                {localizeExpenseTitle(exp.id, exp.title, t)}
                              </p>
                              <p className="cs-receipt-item-sub">
                                {t("paidByLabel")} {payer}
                              </p>
                            </div>
                            <span className="cs-receipt-item-val">
                              {formatBRL(exp.amountCents, language)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  <hr className="cs-receipt-divider" />
                </>
              ) : null}

              {receiptPixPayments.length > 0 ? (
                <>
                  <div className="cs-receipt-section">
                    <p className="cs-receipt-section-title">{t("receiptPixHeading")}</p>
                    <ul className="cs-receipt-list">
                      {receiptPixPayments.map((pi) => (
                        <li key={pi.id}>
                          <button
                            type="button"
                            className="cs-receipt-item cs-receipt-item-btn"
                            onClick={() => {
                              setCopiedBr(false);
                              setActiveIntentId(pi.id);
                            }}
                          >
                            <div>
                              <p className="cs-receipt-item-title">{receiptPixLabel(pi)}</p>
                              <p className="cs-receipt-item-sub">
                                {paymentMethodLabel(pi.paymentMethod, t)} ·{" "}
                                {paymentStatusLabel(pi.status, t)}
                              </p>
                            </div>
                            <span
                              className={`cs-receipt-item-val ${pi.status === "settled" ? "cs-pos" : ""}`}
                            >
                              {formatBRL(pi.amountCents, language)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <hr className="cs-receipt-divider" />
                </>
              ) : null}

              <dl className="cs-receipt-totals">
                <div className="cs-receipt-total-row is-main">
                  <dt>{t("receiptTotalBills")}</dt>
                  <dd>{formatBRL(totalExpensesCents, language)}</dd>
                </div>
                <div className="cs-receipt-total-row">
                  <dt>{t("receiptPerPerson")}</dt>
                  <dd>{formatBRL(perPersonCents, language)}</dd>
                </div>
                <div className="cs-receipt-total-row">
                  <dt>{t("receiptTotalPaid")}</dt>
                  <dd>{formatBRL(totalSettledCents, language)}</dd>
                </div>
                <div className="cs-receipt-total-row">
                  <dt>{t("receiptTotalPending")}</dt>
                  <dd>{formatBRL(totalPendingCents, language)}</dd>
                </div>
              </dl>

              <p className="cs-receipt-foot">
                {signedIn ? t("receiptFooterProd") : t("receiptFooterDemo")}
              </p>
            </article>
          </div>
        ) : null}

        {!signedIn ? (
          <div className="cs-float-dock" role="region" aria-label={t("noticesRegion")}>
            {simNoticeOpen ? (
              <aside className="cs-glass-notice" aria-label={t("simNoticePill")}>
                <span className="cs-glass-medallion is-sm" aria-hidden="true">
                  <Sparkles size={14} />
                </span>
                <button
                  type="button"
                  className="cs-glass-notice-action"
                  onClick={() => setVisitorPopupOpen(true)}
                >
                  {t("simNoticeText")}
                </button>
                <button
                  type="button"
                  className="cs-glass-dismiss"
                  aria-label={t("simNoticeDismiss")}
                  onClick={() => setSimNoticeOpen(false)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </aside>
            ) : (
              <button
                type="button"
                className="cs-glass-reopen"
                aria-label={t("simNoticeReopen")}
                onClick={() => setSimNoticeOpen(true)}
              >
                <span className="cs-glass-medallion is-sm" aria-hidden="true">
                  <Sparkles size={13} />
                </span>
                <span>{t("simNoticePill")}</span>
              </button>
            )}
          </div>
        ) : null}
      </main>

      <ModalDialog
        open={leaderPanelOpen}
        titleId="cs-leader-modal-title"
        title={t("leaderPanelTitle")}
        closeLabel={t("closeModal")}
        scrollable
        onClose={() => setLeaderPanelOpen(false)}
      >
        <form className="cs-form" onSubmit={handleAddMember} noValidate>
          <p className="cs-modal-subhead">{t("membersSection")}</p>
          <div className="cs-inline-form">
            <input
              id="cs-member-name"
              type="text"
              aria-label={t("memberNamePlaceholder")}
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
              placeholder={t("memberNamePlaceholder")}
              autoComplete="off"
            />
            <button type="submit" className="cs-btn-primary" disabled={addingMember}>
              <UserPlus size={15} aria-hidden="true" />
              <span>{addingMember ? t("addingMember") : t("addMemberBtn")}</span>
            </button>
          </div>
          <InlineError message={memberError} />
          {nonLeaderMembers.length > 0 ? (
            <ul className="cs-member-chips">
              {nonLeaderMembers.map((member) => (
                <li key={member.id} className="cs-member-chip">
                  <span>{member.name}</span>
                  <button
                    type="button"
                    className="cs-chip-remove"
                    disabled={removingMemberId === member.id}
                    aria-label={`${t("memberRemoveAria")}: ${member.name}`}
                    onClick={() => handleRemoveMember(member.id)}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </form>

        <hr className="cs-modal-divider" />

        <form className="cs-form" onSubmit={handleSaveLeaderPix} noValidate>
          <div className="cs-field">
            <label htmlFor="cs-leader-pix">{t("leaderPixSection")}</label>
            {organizer?.pixKeyMasked ? (
              <span className="cs-field-hint">
                {t("leaderCurrentKey")}: {organizer.pixKeyMasked}
              </span>
            ) : null}
            <input
              id="cs-leader-pix"
              type="text"
              value={leaderPixInput}
              onChange={(e) => setLeaderPixInput(e.target.value)}
              placeholder={t("leaderPixPlaceholder")}
              autoComplete="off"
            />
          </div>
          <InlineError message={leaderError} />
          <button
            type="submit"
            className="cs-btn-primary cs-btn-full"
            disabled={savingLeaderPix}
          >
            <Check size={15} aria-hidden="true" />
            <span>{savingLeaderPix ? t("savingPixKey") : t("savePixKeyBtn")}</span>
          </button>
        </form>

        {nonLeaderMembers.length > 0 ? (
          <>
            <hr className="cs-modal-divider" />

            <form className="cs-form" onSubmit={handleRecordManualPayment} noValidate>
              <p className="cs-modal-subhead">{t("manualPaymentSection")}</p>
              <div className="cs-field">
                <label htmlFor="cs-manual-payer">{t("manualPayerLabel")}</label>
                <select
                  id="cs-manual-payer"
                  value={manualPayerId}
                  onChange={(e) => setManualPayerId(e.target.value)}
                >
                  {nonLeaderMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="cs-form-row">
                <div className="cs-field">
                  <label htmlFor="cs-manual-amount">{t("manualAmountLabel")}</label>
                  <input
                    id="cs-manual-amount"
                    type="text"
                    inputMode="decimal"
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder={t("fieldAmountPlaceholder")}
                    autoComplete="off"
                  />
                </div>
                <div className="cs-field">
                  <label htmlFor="cs-manual-method">{t("manualMethodLabel")}</label>
                  <select
                    id="cs-manual-method"
                    value={manualMethod}
                    onChange={(e) =>
                      setManualMethod(e.target.value as "cash" | "external_pix" | "transfer")
                    }
                  >
                    <option value="cash">{t("methodCash")}</option>
                    <option value="external_pix">{t("methodExternalPix")}</option>
                    <option value="transfer">{t("methodTransfer")}</option>
                  </select>
                </div>
              </div>

              <InlineError message={manualError} />

              <button
                type="submit"
                className="cs-btn-secondary cs-btn-full"
                disabled={savingManual}
              >
                <Plus size={15} aria-hidden="true" />
                <span>{savingManual ? t("recordingPayment") : t("recordPaymentBtn")}</span>
              </button>
            </form>
          </>
        ) : null}

        <hr className="cs-modal-divider" />

        <div className="cs-lgpd-box">
          <div className="cs-lgpd-head">
            <ShieldCheck size={15} aria-hidden="true" />
            <strong>{t("lgpdTitle")}</strong>
          </div>
          <p>{t("lgpdBody")}</p>
          <button
            type="button"
            className="cs-btn-danger-ghost cs-btn-full"
            onClick={handleResetWorkspace}
          >
            <Trash2 size={14} aria-hidden="true" />
            <span>{t("wipeDataBtn")}</span>
          </button>
        </div>
      </ModalDialog>

      <ModalDialog
        open={expenseModalOpen}
        titleId="cs-expense-modal-title"
        title={editingExpenseId ? t("editAccountTitle") : t("expenseModalTitle")}
        closeLabel={t("closeModal")}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpenseId(null);
        }}
      >
        <form className="cs-form" onSubmit={handleSaveExpense} noValidate>
          <div className="cs-field">
            <label htmlFor="cs-expense-title">{t("fieldTitle")}</label>
            <input
              ref={titleInputRef}
              id="cs-expense-title"
              type="text"
              value={expenseTitle}
              onChange={(e) => setExpenseTitle(e.target.value)}
              placeholder={t("fieldTitlePlaceholder")}
              autoComplete="off"
              aria-invalid={Boolean(formError && expenseTitle.trim().length < 2)}
              required
            />
          </div>

          <div className="cs-form-row">
            <div className="cs-field">
              <label htmlFor="cs-expense-amount">{t("fieldAmount")}</label>
              <input
                ref={amountInputRef}
                id="cs-expense-amount"
                type="text"
                inputMode="decimal"
                value={expenseAmount}
                onChange={(e) => setExpenseAmount(e.target.value)}
                placeholder={t("fieldAmountPlaceholder")}
                autoComplete="off"
                aria-invalid={Boolean(formError && !parseCurrencyInputToCents(expenseAmount))}
                required
              />
            </div>
            <div className="cs-field">
              <label htmlFor="cs-expense-category">{t("fieldCategory")}</label>
              <select
                id="cs-expense-category"
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value)}
              >
                <option value="Food">{t("catFood")}</option>
                <option value="Lodging">{t("catLodging")}</option>
                <option value="Transport">{t("catTransport")}</option>
                <option value="Activity">{t("catActivity")}</option>
                <option value="Other">{t("catOther")}</option>
              </select>
            </div>
          </div>

          <div className="cs-field">
            <label htmlFor="cs-expense-payer">{t("fieldPaidBy")}</label>
            <select
              id="cs-expense-payer"
              value={paidByMemberId}
              onChange={(e) => setPaidByMemberId(e.target.value)}
            >
              {group.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset className="cs-fieldset">
            <legend>{t("fieldParticipants")}</legend>
            <div className="cs-checkbox-grid">
              {group.members.map((member) => {
                const selected = participantIds.includes(member.id);
                return (
                  <label
                    key={member.id}
                    className={`cs-checkbox-pill ${selected ? "is-checked" : ""}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={selected}
                      onChange={() => toggleParticipant(member.id)}
                    />
                    <span>{member.name.split(" ")[0]}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <InlineError message={formError} />

          <button
            type="submit"
            className="cs-btn-primary cs-btn-full"
            disabled={submittingExpense}
          >
            {editingExpenseId ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Plus size={16} aria-hidden="true" />
            )}
            <span>
              {submittingExpense
                ? t("submittingExpense")
                : editingExpenseId
                  ? t("saveAccountBtn")
                  : t("submitExpense")}
            </span>
          </button>
        </form>
      </ModalDialog>

      <ModalDialog
        open={memberReceipt !== null}
        titleId="cs-contrib-modal-title"
        title={t("contributionTitle")}
        badge={
          <span className="cs-paid-dot" aria-hidden="true">
            <Check size={12} strokeWidth={3} />
          </span>
        }
        closeLabel={t("closeModal")}
        scrollable
        onClose={() => setMemberReceiptId(null)}
      >
        {memberReceipt ? (
          <>
            <div className="cs-pix-hero">
              <p className="cs-pix-amount">{formatBRL(memberReceiptPaidTotal, language)}</p>
              <span className="cs-muted">{memberReceipt.name}</span>
            </div>

            <div className="cs-pix-info">
              <div className="cs-pix-info-row">
                <span className="cs-muted">{t("paidTotalLabel")}</span>
                <strong>{formatBRL(memberReceiptPaidTotal, language)}</strong>
              </div>
              <div className="cs-pix-info-row">
                <span className="cs-muted">{t("sharePartLabel")}</span>
                <strong>{formatBRL(memberReceiptShare, language)}</strong>
              </div>
            </div>

            <div className="cs-contrib-section">
              <p className="cs-modal-subhead">{t("billsPaidListLabel")}</p>
              {memberReceiptBills.length === 0 ? (
                <p className="cs-muted">{t("noBillsPaid")}</p>
              ) : (
                <ul className="cs-contrib-list">
                  {memberReceiptBills.map((exp) => (
                    <li key={exp.id} className="cs-pix-info-row">
                      <span>{localizeExpenseTitle(exp.id, exp.title, t)}</span>
                      <strong>{formatBRL(exp.amountCents, language)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        ) : null}
      </ModalDialog>

      <ModalDialog
        open={activeIntent !== null}
        titleId="cs-pix-modal-title"
        title={activeIntent ? paymentMethodLabel(activeIntent.paymentMethod, t) : t("pixModalTitle")}
        badge={
          activeIntent && isPixIntent ? (
            <span className={`cs-sim-pill ${activeIntent.isDemoKey ? "" : "is-real"}`}>
              {activeIntent.isDemoKey ? t("simBadge") : t("realPixBadge")}
            </span>
          ) : undefined
        }
        closeLabel={t("closeModal")}
        scrollable
        onClose={() => setActiveIntentId(null)}
      >
        {activeIntent ? (
          <>
            <div className="cs-pix-hero">
              <p className="cs-pix-amount">{formatBRL(activeIntent.amountCents, language)}</p>
              <span className={`cs-status-pill is-${activeIntent.status}`}>
                {paymentStatusLabel(activeIntent.status, t)}
              </span>
            </div>

            {activeIntent.status === "pending" && activeIntent.brCode ? (
              <div className="cs-qr-block">
                <PixQrCode value={activeIntent.brCode} alt={t("qrCodeAlt")} />
                <p className="cs-qr-hint">
                  {activeIntent.isDemoKey ? t("qrCodeTestHint") : t("pixSafetyNotice")}
                </p>
              </div>
            ) : null}

            <div className="cs-pix-info">
              <div className="cs-pix-info-row">
                <span className="cs-muted">{t("recipientLabel")}</span>
                <strong>{memberById.get(activeIntent.toMemberId)?.name}</strong>
              </div>
              {showPixKeyRow ? (
                <div className="cs-pix-info-row">
                  <span className="cs-muted">{t("pixKeyLabel")}</span>
                  <span>{activeIntent.receiverPixKeyMasked}</span>
                </div>
              ) : null}
              <div className="cs-pix-info-row">
                <span className="cs-muted">{t("paymentMethodLabel")}</span>
                <span>{paymentMethodLabel(activeIntent.paymentMethod, t)}</span>
              </div>
            </div>

            <div className="cs-pix-actions">
              {activeIntent.brCode ? (
                <button
                  type="button"
                  className="cs-btn-secondary"
                  onClick={() => handleCopyPix(activeIntent.brCode!)}
                >
                  {copiedBr ? (
                    <Check size={15} aria-hidden="true" />
                  ) : (
                    <Copy size={15} aria-hidden="true" />
                  )}
                  <span>{copiedBr ? t("copiedPix") : t("copyPix")}</span>
                </button>
              ) : null}

              {activeIntent.status === "pending" ? (
                <button
                  type="button"
                  className="cs-btn-primary"
                  disabled={updatingPayment}
                  onClick={() => handlePaymentAction(activeIntent.id, "settle")}
                >
                  <Check size={15} aria-hidden="true" />
                  <span>{updatingPayment ? t("confirmingPix") : t("confirmPix")}</span>
                </button>
              ) : activeIntent.status === "settled" ? (
                <button
                  type="button"
                  className="cs-btn-secondary cs-btn-full"
                  disabled={updatingPayment}
                  onClick={() => handlePaymentAction(activeIntent.id, "refund")}
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>{t("refundPix")}</span>
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </ModalDialog>
    </>
  );
}
