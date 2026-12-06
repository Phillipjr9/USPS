export type HoldAction = "hold" | "stop";
export type HoldSeverity = "warning" | "critical";

export interface HoldReason {
  code: string;
  category: string;
  label: string;
  /** Customer-facing explanation shown on the tracking page. */
  description: string;
  severity: HoldSeverity;
  /** Suggested next step shown to the customer. */
  nextStep: string;
}

export const HOLD_CATEGORIES = [
  "Address & Delivery",
  "Postage & Payment",
  "Customs & International",
  "Contents & Condition",
  "Safety & Access",
  "Security & Legal",
  "Operations",
  "Customer Request",
  "Other",
] as const;

export const HOLD_REASONS: HoldReason[] = [
  /* ---- Address & Delivery ---- */
  {
    code: "ADDR_INCOMPLETE",
    category: "Address & Delivery",
    label: "Incomplete or missing address",
    description:
      "The delivery address on this item is incomplete. A unit, apartment, or suite number may be missing.",
    severity: "warning",
    nextStep: "Confirm the full delivery address, including any apartment or suite number.",
  },
  {
    code: "ADDR_INVALID",
    category: "Address & Delivery",
    label: "Address could not be validated",
    description:
      "The destination address could not be validated as a deliverable location. Movement is paused pending address verification.",
    severity: "warning",
    nextStep: "Verify the address with the sender, or update it using Package Intercept.",
  },
  {
    code: "ADDR_VACANT",
    category: "Address & Delivery",
    label: "Vacant or abandoned premises",
    description:
      "The destination address appears to be vacant. Delivery has been suspended pending confirmation of occupancy.",
    severity: "warning",
    nextStep: "Contact the local Post Office to confirm delivery instructions.",
  },
  {
    code: "ADDR_MOVED",
    category: "Address & Delivery",
    label: "Recipient moved — no forwarding order",
    description:
      "The recipient appears to have moved and no Change of Address order is on file for this address.",
    severity: "warning",
    nextStep: "File a Change of Address, or contact the sender to update the destination.",
  },
  {
    code: "ACCESS",
    category: "Address & Delivery",
    label: "No access to delivery location",
    description:
      "The carrier was unable to access the delivery location. This may be due to a locked gate, secured building, or blocked driveway.",
    severity: "warning",
    nextStep: "Provide an access code or alternate delivery instructions, or schedule a Redelivery.",
  },

  /* ---- Postage & Payment ---- */
  {
    code: "POSTAGE_DUE",
    category: "Postage & Payment",
    label: "Postage due",
    description:
      "Additional postage is required before this item can be released for delivery. The amount due will be collected at delivery.",
    severity: "warning",
    nextStep: "Pay the postage due at your local Post Office or to your carrier at delivery.",
  },
  {
    code: "POSTAGE_INVALID",
    category: "Postage & Payment",
    label: "Invalid or counterfeit postage",
    description:
      "The postage applied to this item could not be validated. The item is being held for postage review.",
    severity: "critical",
    nextStep: "Contact the sender. Counterfeit postage items may be subject to disposal.",
  },
  {
    code: "PAYMENT_DISPUTE",
    category: "Postage & Payment",
    label: "Payment dispute under review",
    description:
      "A payment dispute associated with this shipment is under review. Delivery is paused until the dispute is resolved.",
    severity: "warning",
    nextStep: "Resolve the open dispute in your account, or contact Customer Service.",
  },

  /* ---- Customs & International ---- */
  {
    code: "CUSTOMS_HOLD",
    category: "Customs & International",
    label: "Held by U.S. Customs and Border Protection",
    description:
      "This item is being inspected by U.S. Customs and Border Protection. Delivery timelines may change while the inspection is completed.",
    severity: "warning",
    nextStep: "No action is required. Inspections are typically completed within 45 business days.",
  },
  {
    code: "CUSTOMS_DOCS",
    category: "Customs & International",
    label: "Missing customs documentation",
    description:
      "Required customs forms or declarations are missing or incomplete for this international shipment.",
    severity: "warning",
    nextStep: "Provide a completed customs declaration (PS Form 2976 or 2976-R) to release the item.",
  },
  {
    code: "RESTRICTED_ITEM",
    category: "Customs & International",
    label: "Contains a prohibited or restricted item",
    description:
      "This item may contain contents that are restricted or prohibited for mailing. It is being held pending inspection.",
    severity: "critical",
    nextStep: "Review the Shipping Restrictions guide. Prohibited items may be returned or disposed of.",
  },

  /* ---- Contents & Condition ---- */
  {
    code: "DAMAGED",
    category: "Contents & Condition",
    label: "Damaged in transit",
    description:
      "The package was damaged in transit and is being held for inspection and possible repackaging before delivery.",
    severity: "warning",
    nextStep: "File a claim for damaged contents if the item is not delivered in good condition.",
  },
  {
    code: "CONTENTS_LEAK",
    category: "Contents & Condition",
    label: "Leaking or hazardous contents",
    description:
      "The package appears to contain leaking or hazardous material and has been isolated for safety.",
    severity: "critical",
    nextStep: "Contact Customer Service. Hazardous items may be disposed of per federal regulation.",
  },
  {
    code: "CONTENTS_INSPECTION",
    category: "Contents & Condition",
    label: "Contents require inspection",
    description:
      "The contents of this package require inspection before it can continue to its destination.",
    severity: "warning",
    nextStep: "No action is required. You will be notified when the inspection is complete.",
  },

  /* ---- Safety & Access ---- */
  {
    code: "WEATHER",
    category: "Safety & Access",
    label: "Severe weather or natural disaster",
    description:
      "Delivery operations in the destination area are suspended due to severe weather or a natural disaster.",
    severity: "warning",
    nextStep: "Monitor local service alerts. Delivery resumes when conditions are safe.",
  },
  {
    code: "SAFETY",
    category: "Safety & Access",
    label: "Safety concern at delivery location",
    description:
      "A safety concern at the delivery location has paused delivery of this item until the area is cleared.",
    severity: "critical",
    nextStep: "Contact your local Post Office once the location is safe to resume delivery.",
  },
  {
    code: "ANIMAL",
    category: "Safety & Access",
    label: "Animal interference",
    description:
      "The carrier was unable to safely deliver this item because of an animal at the delivery address.",
    severity: "warning",
    nextStep: "Secure the animal, then schedule a Redelivery for a safe attempt.",
  },

  /* ---- Security & Legal ---- */
  {
    code: "FRAUD_REVIEW",
    category: "Security & Legal",
    label: "Under fraud and security review",
    description:
      "This shipment is under review by the USPS fraud and security team. Movement is suspended until the review is complete.",
    severity: "critical",
    nextStep: "Contact Customer Service with your tracking number for the status of the review.",
  },
  {
    code: "LAW_ENFORCEMENT",
    category: "Security & Legal",
    label: "Held at the request of law enforcement",
    description:
      "This item is being held at the request of law enforcement. Additional details cannot be disclosed.",
    severity: "critical",
    nextStep: "Contact Customer Service. USPS cannot release items held under legal order.",
  },
  {
    code: "INVESTIGATION",
    category: "Security & Legal",
    label: "Missing mail investigation in progress",
    description:
      "This item is part of an active investigation and its movement has been paused while the case is worked.",
    severity: "warning",
    nextStep: "Monitor your missing mail case for updates, or call 1-800-275-8777.",
  },

  /* ---- Operations ---- */
  {
    code: "OPS_DELAY",
    category: "Operations",
    label: "Operational delay at a USPS facility",
    description:
      "A temporary operational delay at a USPS processing facility has paused movement of this item.",
    severity: "warning",
    nextStep: "No action is required. Tracking updates when the item moves again.",
  },
  {
    code: "ADMIN_STOP",
    category: "Operations",
    label: "Administrative stop placed by USPS",
    description:
      "USPS has placed an administrative stop on this item. Movement is suspended pending resolution.",
    severity: "warning",
    nextStep: "Contact Customer Service at 1-800-275-8777 and reference this tracking number.",
  },
  {
    code: "UNDELIVERABLE",
    category: "Operations",
    label: "Undeliverable — return to sender pending",
    description:
      "This item could not be delivered and is being held pending return to the sender.",
    severity: "warning",
    nextStep: "Update your address or instructions to avoid return, or track the return shipment.",
  },

  /* ---- Customer Request ---- */
  {
    code: "CUSTOMER_REQUEST",
    category: "Customer Request",
    label: "Held at the customer's request",
    description:
      "Delivery and tracking updates for this item have been paused at the customer's request.",
    severity: "warning",
    nextStep: "Request a release to resume normal delivery and tracking updates.",
  },
  {
    code: "CUSTOMER_PICKUP",
    category: "Customer Request",
    label: "Held for pickup at your Post Office",
    description:
      "This item is being held at your local Post Office for pickup. Bring a valid photo ID.",
    severity: "warning",
    nextStep: "Visit your local Post Office within 15 days to collect the item.",
  },
  {
    code: "RECALL",
    category: "Customer Request",
    label: "Recalled by the sender",
    description:
      "The sender has requested that this package be returned. Its movement is stopped pending return to origin.",
    severity: "warning",
    nextStep: "Contact the sender for a refund or replacement shipment.",
  },
  {
    code: "SIGNATURE_REQUIRED", category: "Address & Delivery", label: "Recipient unavailable for signature",
    description: "Delivery is on hold because a required signature could not be obtained.",
    severity: "warning", nextStep: "Contact the delivery provider to arrange another delivery attempt or pickup.",
  },
  {
    code: "BUSINESS_CLOSED", category: "Address & Delivery", label: "Business closed at delivery time",
    description: "The destination business was closed when delivery was attempted.",
    severity: "warning", nextStep: "Confirm business hours with the sender or delivery provider.",
  },
  {
    code: "LABEL_UNREADABLE", category: "Contents & Condition", label: "Damaged or unreadable shipping label",
    description: "The shipping label needs review before the package can continue its journey.",
    severity: "warning", nextStep: "Ask the sender to verify the shipment details with the delivery provider.",
  },
  {
    code: "SORTING_REVIEW", category: "Operations", label: "Routing or sorting issue",
    description: "Movement is temporarily paused while the package's route is corrected.",
    severity: "warning", nextStep: "Check tracking again for an update. Contact support if the delay continues.",
  },
  {
    code: "CAPACITY_DELAY", category: "Operations", label: "Facility capacity delay",
    description: "The package is being held temporarily because the processing facility is experiencing a backlog.",
    severity: "warning", nextStep: "Check tracking for the next recorded movement. No delivery date is guaranteed during this hold.",
  },
  {
    code: "PICKUP_LOCATION_REVIEW", category: "Customer Request", label: "Pickup location confirmation needed",
    description: "The package is on hold while pickup arrangements are confirmed.",
    severity: "warning", nextStep: "Confirm the collection location and opening hours with the delivery provider before travelling.",
  },
  {
    code: "CUSTOM", category: "Other", label: "Custom reason (write your own)",
    description: "Delivery is temporarily on hold. See the reason and message provided by the shipment administrator.",
    severity: "warning", nextStep: "Contact the sender or shipment support for an update.",
  },

];

export function findReason(code: string): HoldReason | undefined {
  return HOLD_REASONS.find((r) => r.code === code);
}

/** Shared label resolution keeps public tracking and the admin list consistent. */
export function holdReasonLabel(code: string, customReason?: string): string {
  if (code === "CUSTOM") return customReason?.trim() || "Delivery on hold";
  return findReason(code)?.label ?? "Delivery exception";
}
