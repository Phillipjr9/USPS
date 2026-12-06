// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { TrackPanel } from "../src/components/Hero";
import TrackPage from "../src/pages/TrackPage";

const tracking = "9400548313813152376223";
const response = {
  shipment: {
    tracking, service: "Priority Mail®", status: "Label Created", scans: [], weightLbs: 1, price: 10,
    from: { city: "Austin", state: "TX", zip: "78701" }, to: { city: "Boston", state: "MA", zip: "02108" },
    createdAt: Date.now(),
  },
  hold: {
    id: "notice-test", action: "hold", reasonCode: "CUSTOM", customReason: "Appointment needs confirmation",
    notes: "Please contact the sender.\n<script>not executable</script>", createdAt: new Date().toISOString(),
  },
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function mockLookup() {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(response))));
}

describe("customer-visible held package alerts", () => {
  it("shows the reason and administrator message in the home-page tracker", async () => {
    mockLookup();
    render(<MemoryRouter><TrackPanel /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText("Search or Enter a Tracking Number"), { target: { value: tracking } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("Delivery on hold");
    expect(notice.textContent).toContain("Appointment needs confirmation");
    expect(notice.textContent).toContain("Message from shipment administrator");
    expect(notice.textContent).toContain("<script>not executable</script>");
    expect(notice.querySelector("script")).toBeNull();
  });
  it("shows the same message on a direct tracking link", async () => {
    mockLookup();
    render(<MemoryRouter initialEntries={[`/track?n=${tracking}`]}><TrackPage /></MemoryRouter>);
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toContain("Delivery on hold");
    expect(notice.textContent).toContain("Appointment needs confirmation");
    expect(notice.textContent).toContain("Please contact the sender.");
  });
});
