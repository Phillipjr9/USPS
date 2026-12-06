// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminDashboardPage from "../src/pages/AdminDashboardPage";
import { placeHold } from "../src/data/holds";
import { createShipment } from "../src/data/shipments";

vi.mock("../src/context/AuthContext", () => ({
  useAuth: () => ({ user: { email: "admin@example.com", firstName: "Admin" }, isAdmin: true, logout: vi.fn() }),
}));
vi.mock("../src/data/shipments", async (original) => ({
  ...await original<typeof import("../src/data/shipments")>(),
  useShipments: () => [],
  createShipment: vi.fn(),
}));
vi.mock("../src/data/holds", async (original) => ({
  ...await original<typeof import("../src/data/holds")>(),
  useHolds: () => [],
  placeHold: vi.fn(),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

function setup() {
  render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
}
function input(id: string) {
  return document.getElementById(id) as HTMLInputElement;
}

describe("admin full details button", () => {
  it("fills every supported field without creating a database record", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Generate full details" }));
    for (const prefix of ["from", "to"]) {
      for (const field of ["name", "company", "address", "city", "state", "zip"]) {
        expect(input(`${prefix}-${field}`).value).not.toBe("");
      }
    }
    expect(input("shipment-weight").value).not.toBe("");
    expect(screen.getByText(/Test details generated/)).toBeTruthy();
    expect(createShipment).not.toHaveBeenCalled();
  });
  it("preserves selected service and generates a compatible light package", () => {
    setup();
    fireEvent.change(input("shipment-service"), { target: { value: "First-Class Mail®" } });
    fireEvent.click(screen.getByRole("button", { name: "Generate full details" }));
    expect(input("shipment-service").value).toBe("First-Class Mail®");
    expect(Number(input("shipment-weight").value)).toBeLessThanOrEqual(0.8);
  });
  it("does not overwrite entered details when replacement is cancelled", () => {
    setup();
    fireEvent.change(input("from-name"), { target: { value: "Keep my sender" } });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Generate full details" }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(input("from-name").value).toBe("Keep my sender");
    expect(input("to-name").value).toBe("");
    expect(createShipment).not.toHaveBeenCalled();
  });
  it("replaces details after confirmation and lets the admin edit them", () => {
    setup();
    fireEvent.change(input("from-name"), { target: { value: "Original sender" } });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "Generate full details" }));
    expect(input("from-name").value).toMatch(/^TEST /);
    fireEvent.change(input("to-name"), { target: { value: "Edited sample recipient" } });
    expect(input("to-name").value).toBe("Edited sample recipient");
    expect(createShipment).not.toHaveBeenCalled();
  });
});


describe("admin hold messages", () => {
  it("requires a custom title and submits it with the public message", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Holds & Stops/ }));
    fireEvent.change(input("hold-tracking"), { target: { value: "9400548313813152376223" } });
    fireEvent.change(input("hold-category"), { target: { value: "Other" } });
    expect(input("hold-reason").value).toBe("CUSTOM");
    expect((screen.getByRole("button", { name: "Place Hold" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input("custom-hold-reason"), { target: { value: "Appointment confirmation needed" } });
    fireEvent.change(input("hold-notes"), { target: { value: "Please contact the sender to choose a delivery day." } });
    expect(screen.getByText(/Public customer message/)).toBeTruthy();
    vi.mocked(placeHold).mockResolvedValueOnce({ ok: true });
    fireEvent.click(screen.getByRole("button", { name: "Place Hold" }));
    await waitFor(() => expect(placeHold).toHaveBeenCalledWith(expect.objectContaining({
      reasonCode: "CUSTOM", customReason: "Appointment confirmation needed", notes: "Please contact the sender to choose a delivery day.",
    })));
    await waitFor(() => expect(input("hold-tracking").value).toBe(""));
  });
  it("allows a catalog reason without a customer message", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Holds & Stops/ }));
    fireEvent.change(input("hold-tracking"), { target: { value: "9400548313813152376223" } });
    vi.mocked(placeHold).mockResolvedValueOnce({ ok: false, error: "Shipment is already held." });
    fireEvent.click(screen.getByRole("button", { name: "Place Hold" }));
    await waitFor(() => expect(placeHold).toHaveBeenCalledWith(expect.objectContaining({ reasonCode: "ADDR_INCOMPLETE", notes: "" })));
    expect(await screen.findByText("Shipment is already held.")).toBeTruthy();
  });
});

describe("country-aware shipment creation", () => {
  it.each([
    ["US", "CA", "ON", "m5v3a8", "M5V 3A8"],
    ["US", "GB", "", "sw1a1aa", "SW1A 1AA"],
    ["CA", "US", "NY", "10001", "10001"],
  ])("records %s to %s with a manual international charge", async (origin, destination, region, postal, normalized) => {
    setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fireEvent.change(input("from-country"), { target: { value: origin } });
    fireEvent.change(input("to-country"), { target: { value: destination } });
    fireEvent.click(screen.getByRole("button", { name: "Generate full details" }));
    fireEvent.change(input("to-state"), { target: { value: region } });
    fireEvent.change(input("to-zip"), { target: { value: postal } });
    expect(input("from-country").value).toBe(origin);
    expect(input("to-country").value).toBe(destination);
    expect(screen.queryByText(/Live estimate · Zone/)).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /^Create Shipment/ }).at(-1)!);
    expect(createShipment).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("confirmed shipping charge");
    fireEvent.change(input("international-price"), { target: { value: "42.50" } });
    vi.mocked(createShipment).mockRejectedValueOnce(new Error("Mock: no database write"));
    fireEvent.click(screen.getAllByRole("button", { name: /^Create Shipment/ }).at(-1)!);
    await waitFor(() => expect(createShipment).toHaveBeenCalledWith(expect.objectContaining({
      from: expect.objectContaining({ country: origin }),
      to: expect.objectContaining({ country: destination, state: region, zip: normalized }),
      price: 42.5, eta: null,
    })));
  });
  it("does not strip letters from postcodes and disables US Post Office autofill abroad", () => {
    setup();
    fireEvent.change(input("from-country"), { target: { value: "CA" } });
    fireEvent.change(input("from-zip"), { target: { value: "K1A 0B1" } });
    expect(input("from-zip").value).toBe("K1A 0B1");
    expect((input("from-location") as unknown as HTMLSelectElement).disabled).toBe(true);
    fireEvent.change(input("from-country"), { target: { value: "US" } });
    expect(input("from-zip").value).toBe("");
    expect((input("from-location") as unknown as HTMLSelectElement).disabled).toBe(false);
  });
});
