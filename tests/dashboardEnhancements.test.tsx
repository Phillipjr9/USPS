// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminDashboardPage from "../src/pages/AdminDashboardPage";
import ShipmentEditor from "../src/components/ShipmentEditor";
import AdminActivityLog from "../src/components/AdminActivityLog";
import { editShipment, useShipments, type ShipmentRecord } from "../src/data/shipments";

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({ user: { email: "admin@example.com", firstName: "Admin" }, isAdmin: true, logout: vi.fn() }),
}));
vi.mock("../src/data/shipments", async (original) => ({
  ...await original<typeof import("../src/data/shipments")>(), useShipments: vi.fn(), editShipment: vi.fn(),
}));
vi.mock("../src/data/holds", async (original) => ({
  ...await original<typeof import("../src/data/holds")>(), useHolds: () => [],
}));
const address = { name: "Example Name", company: "Example", street: "100 Example Lane", city: "Austin", state: "TX", zip: "78701" };
const business: ShipmentRecord = {
  tracking: "BUSINESS001", service: "Priority Mail®", from: address, to: address, weightLbs: 2,
  price: 13, status: "Label Created", date: "Dec 5, 2026", createdAt: 1796428800000, eta: null,
  scans: [], createdBy: "admin@example.com", revision: 1, isTest: false,
};
const sample: ShipmentRecord = { ...business, tracking: "SAMPLE001", price: 999, isTest: true };
beforeEach(() => vi.mocked(useShipments).mockReturnValue([business, sample]));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

function dashboard() { render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>); }

describe("business metrics and test filtering", () => {
  it("excludes test shipment costs and counts from business summaries", () => {
    dashboard();
    expect(screen.getByText("Total Shipments").parentElement?.textContent).toContain("1");
    expect(screen.getByText("Total Postage Spend").parentElement?.textContent).toContain("$13.00");
    expect(screen.getByText(/Business totals exclude TEST/)).toBeTruthy();
  });
  it("defaults to business history and supports test-only and all views", () => {
    dashboard();
    fireEvent.click(screen.getByRole("button", { name: /Shipment History/ }));
    const filter = screen.getByLabelText("Shipment type");
    expect((filter as HTMLSelectElement).value).toBe("business");
    expect(screen.queryByRole("link", { name: "SAMPLE001" })).toBeNull();
    fireEvent.change(filter, { target: { value: "test" } });
    expect(screen.queryByRole("link", { name: "BUSINESS001" })).toBeNull();
    expect(screen.getAllByText("TEST").length).toBeGreaterThan(0);
    fireEvent.change(filter, { target: { value: "all" } });
    expect(screen.getAllByRole("link", { name: "SAMPLE001" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "BUSINESS001" }).length).toBeGreaterThan(0);
  });
  it("opens the edit panel from shipment history", () => {
    dashboard();
    fireEvent.click(screen.getByRole("button", { name: /Shipment History/ }));
    fireEvent.click(screen.getAllByRole("button", { name: "Edit shipment" })[0]);
    expect(screen.getByRole("region", { name: "Edit shipment" })).toBeTruthy();
    expect((document.getElementById("edit-from-name") as HTMLInputElement).value).toBe(address.name);
  });
});

describe("shipment editor", () => {
  it("submits only editable details with a revision, preserving the original classification", async () => {
    const saved = vi.fn();
    vi.mocked(editShipment).mockResolvedValueOnce({ ...sample, weightLbs: 3.5, revision: 2 });
    render(<ShipmentEditor shipment={sample} onSaved={saved} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Weight (lbs)"), { target: { value: "3.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipment changes" }));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
    expect(editShipment).toHaveBeenCalledWith("SAMPLE001", {
      from: address, to: address, weightLbs: 3.5, eta: null, expectedRevision: 1,
    });
    expect(screen.getByText(/TEST shipment — this label is permanent/)).toBeTruthy();
  });
  it("keeps entered edits visible when saving fails", async () => {
    vi.mocked(editShipment).mockRejectedValueOnce(new Error("Shipment changed. Refresh first."));
    render(<ShipmentEditor shipment={business} onSaved={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Weight (lbs)"), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipment changes" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Refresh first");
    expect((screen.getByLabelText("Weight (lbs)") as HTMLInputElement).value).toBe("4");
  });
  it("cancels without writing changes", () => {
    const cancel = vi.fn();
    render(<ShipmentEditor shipment={business} onSaved={vi.fn()} onCancel={cancel} />);
    fireEvent.click(screen.getByRole("button", { name: "Cancel editing" }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(editShipment).not.toHaveBeenCalled();
  });
});

describe("admin activity log", () => {
  it("shows actor, timestamp and escaped change details", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ events: [{
      id: "1", actor: "admin@example.com", action: "shipment.edited", tracking: "BUSINESS001",
      details: { before: { street: "Old" }, after: { street: "<script>test</script>" } }, createdAt: "2026-12-05T12:00:00Z",
    }], nextCursor: null }))));
    render(<AdminActivityLog />);
    expect(await screen.findByText("Shipment details edited")).toBeTruthy();
    expect(screen.getByText(/admin@example.com/)).toBeTruthy();
    fireEvent.click(screen.getByText("View recorded changes"));
    expect(document.querySelector("pre")?.textContent).toContain("<script>test</script>");
    expect(document.querySelector("script")).toBeNull();
    fireEvent.change(screen.getByLabelText("Filter activity by tracking number"), { target: { value: "BUSINESS001" } });
    fireEvent.click(screen.getByRole("button", { name: "Search activity" }));
    await waitFor(() => expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining("tracking=BUSINESS001"), expect.anything()));
  });
  it("surfaces API failures instead of showing an empty history", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<AdminActivityLog />);
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the server");
    expect(within(document.body).queryByText("No activity matches this view.")).toBeNull();
  });
});

describe("country-aware shipment editing", () => {
  it("defaults legacy addresses to US and submits normalized UK postcodes with optional county", async () => {
    const saved = vi.fn();
    vi.mocked(editShipment).mockResolvedValueOnce(business);
    render(<ShipmentEditor shipment={business} onSaved={saved} onCancel={vi.fn()} />);
    const input = (id: string) => document.getElementById(id) as HTMLInputElement;
    expect(input("edit-to-country").value).toBe("US");
    fireEvent.change(input("edit-to-country"), { target: { value: "GB" } });
    expect(input("edit-to-state").required).toBe(false);
    expect(input("edit-to-state").value).toBe("");
    fireEvent.change(input("edit-to-city"), { target: { value: "London" } });
    fireEvent.change(input("edit-to-zip"), { target: { value: "sw1a1aa" } });
    fireEvent.click(screen.getByRole("button", { name: "Save shipment changes" }));
    await waitFor(() => expect(editShipment).toHaveBeenCalledWith(business.tracking, expect.objectContaining({
      to: expect.objectContaining({ country: "GB", state: "", city: "London", zip: "SW1A 1AA" }), eta: null,
    })));
    await waitFor(() => expect(saved).toHaveBeenCalledOnce());
  });
});
