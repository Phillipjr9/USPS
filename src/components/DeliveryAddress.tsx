import { COUNTRIES, countryOf } from "../../shared/address";
import type { ShipmentAddress } from "../data/shipments";

export type DeliveryAddressDetails = Pick<ShipmentAddress, "street" | "city" | "state" | "zip" | "country">;

/** Destination is independent of scan location and hold status. Never infer a
 * street address from a tracking number, scan or hold message.
 */
export default function DeliveryAddress({ address, held = false }: {
  address?: DeliveryAddressDetails; held?: boolean;
}) {
  if (!address || ![address.street, address.city, address.state, address.zip].some((value) => value?.trim())) return null;
  const locality = [address.city, address.state].filter(Boolean).join(", ");
  return (
    <section aria-label="Delivery address" className="my-5 rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="text-sm font-bold text-usps-darker">Delivery address</h3>
      <address className="mt-2 break-words text-sm not-italic leading-relaxed text-slate-700">
        {address.street && <p>{address.street}</p>}
        <p>{[locality, address.zip].filter(Boolean).join(" ")}</p>
        <p>{COUNTRIES[countryOf(address)]}</p>
      </address>
      {held && <p className="mt-2 text-xs text-slate-500">Delivery is paused. This is the shipment’s recorded destination, not its current location.</p>}
    </section>
  );
}
