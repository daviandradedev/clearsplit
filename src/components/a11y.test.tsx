import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it } from "vitest";
import { ClearSplitWorkspace } from "@/components/clearsplit-workspace";
import { PreferencesProvider } from "@/components/preferences";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { createProductionGroupState, createSeedGroupState } from "@/lib/fintech/seed";
import { buildWorkspaceSnapshot } from "@/lib/fintech/store";
import { dictionaries } from "@/lib/i18n";

afterEach(cleanup);

const FORBIDDEN_JARGON = [
  /sandbox/i,
  /hmac/i,
  /sha-256/i,
  /idempoten/i,
  /webhook/i,
  /livro-razão/i,
  /double-entry/i,
  /postgres/i,
  /minimum cash flow/i,
  /emvco/i,
];

describe("ClearSplit visitor flow, authenticated leader panel, receipts, and accessibility", () => {
  it("shows the visitor account popup, supports demo receipts, and passes WCAG 2.2 AA", async () => {
    const snapshot = buildWorkspaceSnapshot(createSeedGroupState(1_765_000_000_000), false);
    const { container } = render(
      <PreferencesProvider initialLanguage="en" initialTheme="light">
        <SiteHeader user={null} />
        <ClearSplitWorkspace initialSnapshot={snapshot} signedIn={false} registeredName={null} />
        <SiteFooter />
      </PreferencesProvider>,
    );

    expect(
      screen.getByRole("heading", { name: "Create an account to split bills for real" }),
    ).toBeInTheDocument();
    const popupAudit = await axe.run(container);
    expect(popupAudit.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Keep exploring demo" }));

    const billsHeading = screen.getByRole("heading", { name: "Bills" });
    const splitHeading = screen.getByRole("heading", { name: "Split breakdown" });
    const pendingHeading = screen.getByRole("heading", { name: "Pending" });
    const paidHeading = screen.getByRole("heading", { name: "Paid" });
    expect(
      billsHeading.compareDocumentPosition(splitHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      pendingHeading.compareDocumentPosition(paidHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByText(/Fronted by/i).length).toBeGreaterThan(0);

    const remainingStatus = screen.getByRole("status", { name: "Remaining" });
    expect(remainingStatus.textContent).toContain("1,040.00");
    expect(screen.getByRole("button", { name: /Bia .*Pay/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rafael .*200\.00 .*Pay/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Rafael .*160\.00 .*View receipt/i })).toBeInTheDocument();

    const homeAudit = await axe.run(container);
    expect(homeAudit.violations).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /Davi .* View receipt/i }));
    const contribDialog = screen.getByRole("dialog", { name: "Contribution" });
    expect(contribDialog).toBeInTheDocument();
    expect(contribDialog.textContent).toContain("Lodging (2 nights)");
    expect(contribDialog.textContent).toContain("Saturday Barbecue");
    const contribAudit = await axe.run(container);
    expect(contribAudit.violations).toEqual([]);
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: /Rafael .*160\.00 .*View receipt/i }));
    const cashDialog = screen.getByRole("dialog", { name: "Cash" });
    expect(cashDialog).toBeInTheDocument();
    expect(cashDialog.textContent).not.toMatch(/test options|duplicate notice|fake receipt/i);
    const cashAudit = await axe.run(container);
    expect(cashAudit.violations).toEqual([]);
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("tab", { name: "Receipt" }));
    expect(screen.getByRole("heading", { name: "Split receipt" })).toBeInTheDocument();
    expect(screen.getByText("Payment from Clara to Davi")).toBeInTheDocument();
    expect(container.textContent).not.toContain("→");
    const receiptAudit = await axe.run(container);
    expect(receiptAudit.violations).toEqual([]);
  });

  it("opens a clean production workspace with participant CRUD and LGPD panel for signed-in users", async () => {
    const snapshot = buildWorkspaceSnapshot(
      createProductionGroupState(
        { email: "davi@daviandrade.dev", name: "Davi Andrade" },
        1_765_000_000_000,
      ),
      true,
    );
    const { container } = render(
      <PreferencesProvider initialLanguage="en" initialTheme="light">
        <SiteHeader
          user={{
            email: "davi@daviandrade.dev",
            name: "Davi Andrade",
          }}
        />
        <ClearSplitWorkspace
          initialSnapshot={snapshot}
          signedIn={true}
          registeredName="Davi Andrade"
        />
        <SiteFooter />
      </PreferencesProvider>,
    );

    expect(
      screen.queryByRole("heading", { name: "Create an account to split bills for real" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset example" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open leader panel" }));
    const leaderDialog = screen.getByRole("dialog", { name: "Leader panel" });
    expect(leaderDialog).toBeInTheDocument();
    expect(leaderDialog.textContent).toContain("Group participants");
    expect(leaderDialog.textContent).toContain("Privacy (LGPD) & Safety");
    expect(screen.getByRole("button", { name: "Erase group data" })).toBeInTheDocument();

    const leaderAudit = await axe.run(container);
    expect(leaderAudit.violations).toEqual([]);
  });

  it("keeps English and Portuguese dictionaries concise and free of technical jargon", () => {
    for (const language of ["en", "pt"] as const) {
      for (const value of Object.values(dictionaries[language])) {
        for (const pattern of FORBIDDEN_JARGON) {
          expect(value).not.toMatch(pattern);
        }
        expect(value).not.toContain("—");
      }
    }
  });
});
