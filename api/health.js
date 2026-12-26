import { handleVercel } from "./_proof.mjs";

export default function handler(req, res) {
  return handleVercel(req, res, { build: "Shop", slug: "shop", repo: "Cryptdon80/shopvoice-twilio" });
}
