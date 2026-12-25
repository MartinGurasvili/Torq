import { CommerceError } from "./errors";

/**
 * Separate provider gate. Local prototype approval does not open these paths.
 * Connecting Shopify, taking payment, issuing a real discount, submitting a
 * supplier order, sending mail, or deploying requires a later named approval.
 */
export const PROVIDER_GATE = {
  shopify: "closed",
  hostedCheckout: "closed",
  payments: "closed",
  realDiscountCodes: "closed",
  tapstitchNative: "closed",
  tapstitchOpenPlatform: "closed",
  supplierCallbacks: "closed",
  mail: "closed",
  deployment: "closed",
} as const;

const LIVE_CREDENTIAL_NAMES = [
  "SHOPIFY_STORE_DOMAIN",
  "SHOPIFY_API_VERSION",
  "SHOPIFY_STOREFRONT_PRIVATE_TOKEN",
  "SHOPIFY_ADMIN_CLIENT_ID",
  "SHOPIFY_ADMIN_CLIENT_SECRET",
  "SHOPIFY_WEBHOOK_SECRET",
  "SHOPIFY_CUSTOMER_CLIENT_ID",
  "TAPSTITCH_API_TOKEN",
  "STRIPE_SECRET_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "MAIL_PROVIDER_KEY",
] as const;

export type AppMode = "local" | "test" | "production";

export function commerceAppMode(): AppMode {
  const raw = (
    process.env.APP_MODE ??
    process.env.NODE_ENV ??
    "local"
  ).toLowerCase();
  if (raw === "production") {
    return "production";
  }
  if (raw === "test") {
    return "test";
  }
  return "local";
}

export function isLocalCommerceMode(): boolean {
  return commerceAppMode() !== "production";
}

export function liveCredentialNamesPresent(): string[] {
  return LIVE_CREDENTIAL_NAMES.filter((name) => {
    const value = process.env[name];
    return typeof value === "string" && value.trim().length > 0;
  });
}

export function assertCommerceProviderGate(): void {
  const present = liveCredentialNamesPresent();
  if (present.length > 0) {
    throw new CommerceError(
      "PROVIDER_GATED",
      "Live commerce credentials are refused in this prototype.",
    );
  }
  if (!isLocalCommerceMode()) {
    throw new CommerceError(
      "PROVIDER_GATED",
      "Mock checkout is available only in local or test mode.",
    );
  }
}

export function assertMockSimulationAllowed(): void {
  assertCommerceProviderGate();
  if (!isLocalCommerceMode()) {
    throw new CommerceError(
      "PROVIDER_GATED",
      "Local payment simulation is closed.",
    );
  }
}

export function rejectLiveShopifyWebhook(): never {
  throw new CommerceError(
    "PROVIDER_GATED",
    "Shopify webhooks stay closed until a separate connection approval.",
  );
}

export function rejectSupplierCallback(): never {
  throw new CommerceError(
    "PROVIDER_GATED",
    "Supplier callbacks stay closed until verification is documented.",
  );
}
