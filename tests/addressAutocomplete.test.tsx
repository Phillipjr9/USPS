// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AddressAutocomplete from "../src/components/AddressAutocomplete";
import { addressSuggestions, postOfficeSuggestions, resolveSuggestion, type AddressSuggestion } from "../src/lib/addressSuggest";

vi.mock("../src/lib/addressSuggest", () => ({ addressSuggestions: vi.fn(), postOfficeSuggestions: vi.fn(), resolveSuggestion: vi.fn() }));
const canadian: AddressSuggestion = { id: "ca-1", country: "CA", provider: "photon", source: "address", label: "10 Example Street, Toronto", street: "10 Example Street", city: "Toronto", state: "ON", zip: "M5V 3A8" };
beforeEach(() => {
  vi.mocked(postOfficeSuggestions).mockReturnValue([]);
  vi.mocked(addressSuggestions).mockResolvedValue([canadian]);
  vi.mocked(resolveSuggestion).mockImplementation(async (suggestion) => suggestion);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("international address combobox", () => {
  it("requests Canadian suggestions, supports keyboard selection and fills all address parts", async () => {
    const onPick = vi.fn();
    render(<AddressAutocomplete country="CA" value="10 Example" onChange={vi.fn()} onPick={onPick} />);
    fireEvent.focus(screen.getByRole("combobox"));
    await screen.findByRole("option");
    expect(addressSuggestions).toHaveBeenCalledWith("10 Example", expect.any(AbortSignal), "CA");
    expect(postOfficeSuggestions).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(canadian));
    expect(resolveSuggestion).toHaveBeenCalledWith(canadian, "CA");
  });
  it("requests UK suggestions without US Post Office results", async () => {
    const uk = { ...canadian, country: "GB" as const, label: "10 Example Street, London", state: "", zip: "SW1A 1AA" };
    vi.mocked(addressSuggestions).mockResolvedValue([uk]);
    const onPick = vi.fn();
    render(<AddressAutocomplete country="GB" value="10 Example" onChange={vi.fn()} onPick={onPick} />);
    fireEvent.focus(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByRole("button", { name: /10 Example Street, London/ }));
    await waitFor(() => expect(onPick).toHaveBeenCalledWith(uk));
    expect(addressSuggestions).toHaveBeenCalledWith("10 Example", expect.any(AbortSignal), "GB");
    expect(postOfficeSuggestions).not.toHaveBeenCalled();
  });
  it("ignores a pending place selection after the country changes", async () => {
    let resolve!: (value: AddressSuggestion) => void;
    vi.mocked(resolveSuggestion).mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const onPick = vi.fn();
    const props = { value: "10 Example", onChange: vi.fn(), onPick };
    const { rerender } = render(<AddressAutocomplete {...props} country="CA" />);
    fireEvent.focus(screen.getByRole("combobox"));
    fireEvent.click(await screen.findByRole("button", { name: /10 Example Street, Toronto/ }));
    rerender(<AddressAutocomplete {...props} country="GB" />);
    resolve(canadian);
    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    expect(onPick).not.toHaveBeenCalled();
  });
  it("retains US local suggestions and allows manual typing on an empty result", async () => {
    vi.mocked(addressSuggestions).mockResolvedValue([]);
    const onChange = vi.fn();
    render(<AddressAutocomplete country="US" value="10 Example" onChange={onChange} onPick={vi.fn()} />);
    fireEvent.focus(screen.getByRole("combobox"));
    await waitFor(() => expect(addressSuggestions).toHaveBeenCalled());
    expect(postOfficeSuggestions).toHaveBeenCalledWith("10 Example");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "My manually entered address" } });
    expect(onChange).toHaveBeenCalledWith("My manually entered address");
  });
});

describe("shipment editor address autofill", () => {
  it("fills street, city, province and postcode together without overwriting the selection", async () => {
    const { default: ShipmentEditor } = await import("../src/components/ShipmentEditor");
    const address = { name: "Example", company: "", street: "10 Example", city: "Old city", state: "BC", zip: "V6B 1A1", country: "CA" as const };
    render(<ShipmentEditor shipment={{ tracking: "TEST123", service: "Priority Mail®", from: address, to: address, weightLbs: 1, price: 10, status: "Label Created", createdAt: Date.now(), date: "Today", scans: [], createdBy: "admin@example.com" }} onSaved={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.focus(document.getElementById("edit-to-street")!);
    fireEvent.click(await screen.findByRole("button", { name: /10 Example Street, Toronto/ }));
    await waitFor(() => expect((document.getElementById("edit-to-city") as HTMLInputElement).value).toBe("Toronto"));
    expect((document.getElementById("edit-to-street") as HTMLInputElement).value).toBe("10 Example Street");
    expect((document.getElementById("edit-to-state") as HTMLInputElement).value).toBe("ON");
    expect((document.getElementById("edit-to-zip") as HTMLInputElement).value).toBe("M5V 3A8");
    expect((document.getElementById("edit-from-city") as HTMLInputElement).value).toBe("Old city");
  });
});
