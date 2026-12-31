export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Legacy URL: now handled by the same signature-verified handler as /api/webhooks/woocommerce.
export { POST } from "../woocommerce/route";
