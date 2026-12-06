// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminDashboardPage from "../src/pages/AdminDashboardPage";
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
