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

const destinations = [
  { country: "US" as const, street: "100 Example Lane, Apt 2", city: "Boston", state: "MA", zip: "02108", countryName: "United States" },
  { country: "CA" as const, street: "200 Example Street, Unit 3", city: "Toronto", state: "ON", zip: "M5V 3A8", countryName: "Canada" },
  { country: "GB" as const, street: "300 Example Road", city: "London", state: "", zip: "SW1A 1AA", countryName: "United Kingdom" },
];

describe.each(["home", "tracking page"])("destination address on %s", (view) => {
  it.each(destinations.flatMap((destination) => (["hold", "stop"] as const).map((action) => ({ ...destination, action }))))("keeps the $country address visible during $action", async (destination) => {
    const { countryName, action, ...to } = destination;
    const data = {
      ...response,
      shipment: { ...response.shipment, to: { ...to, name: "Private Recipient Name", company: "Private Company" } },
      hold: { ...response.hold, action },
    };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify(data))));
    if (view === "home") {
      render(<MemoryRouter><TrackPanel /></MemoryRouter>);
      fireEvent.change(screen.getByLabelText("Search or Enter a Tracking Number"), { target: { value: tracking } });
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    } else {
      render(<MemoryRouter initialEntries={[`/track?n=${tracking}`]}><TrackPage /></MemoryRouter>);
    }
    const address = await screen.findByRole("region", { name: "Delivery address" });
    expect(address.textContent).toContain(to.street);
    expect(address.textContent).toContain(to.city);
    expect(address.textContent).toContain(to.zip);
    expect(address.textContent).toContain(countryName);
    expect(address.textContent).toContain("not its current location");
    expect(screen.getByRole("alert").textContent).toContain("Appointment needs confirmation");
    expect(address.textContent).not.toContain("Private Recipient Name");
    expect(address.textContent).not.toContain("Private Company");
    expect(address.querySelector("address")).toBeTruthy();
  });
  it("shows the same destination without a hold and with no scans yet", async () => {
    const data = { shipment: { ...response.shipment, to: destinations[1] }, hold: null };
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response(JSON.stringify(data))));
    if (view === "home") {
      render(<MemoryRouter><TrackPanel /></MemoryRouter>);
      fireEvent.change(screen.getByLabelText("Search or Enter a Tracking Number"), { target: { value: tracking } });
      fireEvent.click(screen.getByRole("button", { name: "Search" }));
    } else {
      render(<MemoryRouter initialEntries={[`/track?n=${tracking}`]}><TrackPage /></MemoryRouter>);
    }
    const address = await screen.findByRole("region", { name: "Delivery address" });
    expect(address.textContent).toContain(destinations[1].street);
    expect(address.textContent).not.toContain("Delivery is paused");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
