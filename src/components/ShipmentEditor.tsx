import { COUNTRIES, addressLabels, countryOf, normalizePostal, validPostal, validRegion, type CountryCode } from "../../shared/address";
import AddressAutocomplete from "./AddressAutocomplete";
import { useState } from "react";
import { editShipment, type ShipmentRecord, type ShipmentAddress } from "../data/shipments";
import { errorMessage } from "../lib/api";

const dateValue = (ms?: number | null) => {
  if (ms == null) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function ShipmentEditor({ shipment, onSaved, onCancel }: {
  shipment: ShipmentRecord; onSaved: (shipment: ShipmentRecord) => void; onCancel: () => void;
}) {
  const [from, setFrom] = useState({ ...shipment.from });
  const [to, setTo] = useState({ ...shipment.to });
  const [weight, setWeight] = useState(String(shipment.weightLbs));
  const [eta, setEta] = useState(dateValue(shipment.eta));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setError("");
    for (const [label, address] of [["Sender", from], ["Recipient", to]] as const) {
      const country = countryOf(address);
      if (!validRegion(address.state, country) || !validPostal(address.zip, country)) {
        setError(`${label}: check the ${addressLabels(country).region} and ${addressLabels(country).postal}.`);
        return;
      }
    }
    setBusy(true);
    try {
      const updated = await editShipment(shipment.tracking, {
        from: { ...from, zip: normalizePostal(from.zip, countryOf(from)) }, to: { ...to, zip: normalizePostal(to.zip, countryOf(to)) }, weightLbs: Number(weight), expectedRevision: shipment.revision ?? 1,
        eta: eta === dateValue(shipment.eta) ? shipment.eta ?? null : eta ? new Date(`${eta}T12:00:00`).getTime() : null,
      });
      onSaved(updated);
    } catch (err) {
      setError(errorMessage(err, "Unable to save shipment changes."));
    } finally {
      setBusy(false);
    }
  };
  const addressFields = (side: "from" | "to", value: ShipmentAddress, set: (address: ShipmentAddress) => void) => (
    <fieldset disabled={busy} className="space-y-3">
      <legend className="mb-3 font-bold text-slate-800">{side === "from" ? "Sender" : "Recipient"}</legend>
      <div>
        <label htmlFor={`edit-${side}-country`} className="mb-1 block text-sm font-medium">Country</label>
        <select id={`edit-${side}-country`} value={countryOf(value)} onChange={(event) => { set({ ...value, country: event.target.value as CountryCode, state: "", zip: "" }); setEta(""); }} className="w-full rounded-md border border-slate-300 px-3 py-2">
          {Object.entries(COUNTRIES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      {([['name', 'Full name'], ['company', 'Company'], ['street', 'Street address'], ['city', 'City'], ['state', addressLabels(countryOf(value)).region], ['zip', addressLabels(countryOf(value)).postal]] as const).map(([key, label]) => (
        <div key={key}>
          <label htmlFor={`edit-${side}-${key}`} className="mb-1 block text-sm font-medium">{label}</label>
          {key === "street" ? <AddressAutocomplete required key={countryOf(value)} id={`edit-${side}-${key}`} country={countryOf(value)} value={value.street}
            onChange={(street) => set({ ...value, street })}
            onPick={(suggestion) => set({ ...value, street: suggestion.street || suggestion.label, city: suggestion.city, state: suggestion.state, zip: suggestion.zip })} /> : <input id={`edit-${side}-${key}`} autoFocus={side === "from" && key === "name"} required={key !== "company" && !(key === "state" && countryOf(value) === "GB")} value={value[key] || ""}
            maxLength={key === "state" && countryOf(value) !== "GB" ? 2 : key === "zip" ? 10 : 200}
            pattern={key === "state" && countryOf(value) !== "GB" ? "[A-Z]{2}" : undefined}
            onChange={(event) => set({ ...value, [key]: key === "state" ? event.target.value.toUpperCase() : event.target.value })}
            className="w-full rounded-md border border-slate-300 px-3 py-2 focus:border-usps-blue" />}
        </div>
      ))}
    </fieldset>
  );
  return (
    <section aria-label="Edit shipment" className="rounded-2xl border-2 border-usps-blue/30 bg-white p-6 shadow-sm">
      <h3 className="text-lg font-black text-usps-darker">Edit shipment {shipment.tracking}</h3>
      <p className="mt-2 text-sm text-slate-600">Tracking number, service, test classification, status and original price stay unchanged. Address, weight and delivery estimate edits are recorded in the admin activity log.</p>
      {shipment.isTest && <p className="mt-2 font-bold text-amber-800">TEST shipment — this label is permanent.</p>}
      {error && <p role="alert" className="mt-3 rounded bg-red-50 p-3 text-red-800">{error}</p>}
      <form onSubmit={submit} className="mt-5 space-y-5">
        <div className="grid gap-6 md:grid-cols-2">
          {addressFields("from", from, setFrom)}
          {addressFields("to", to, setTo)}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="edit-weight" className="mb-1 block text-sm font-medium">Weight (lbs)</label>
            <input id="edit-weight" type="number" min="0.1" max={shipment.service.includes("First-Class") ? 0.8 : 70} step="0.1" required disabled={busy}
              value={weight} onChange={(event) => setWeight(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label htmlFor="edit-eta" className="mb-1 block text-sm font-medium">Estimated delivery date (optional)</label>
            <input id="edit-eta" type="date" disabled={busy} value={eta} onChange={(event) => setEta(event.target.value)} className="w-full rounded-md border border-slate-300 px-3 py-2" />
          </div>
        </div>
        <div className="flex gap-3">
          <button type="submit" disabled={busy} className="rounded-lg bg-usps-blue px-5 py-3 font-bold text-white disabled:opacity-50">{busy ? "Saving…" : "Save shipment changes"}</button>
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border border-slate-300 px-5 py-3 font-bold">Cancel editing</button>
        </div>
      </form>
    </section>
  );
}
