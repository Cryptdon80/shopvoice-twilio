import { handleNetlify } from "../../api/_proof.mjs";

export default async (req) =>
  handleNetlify(req, { build: "Shop", slug: "shop", repo: "Cryptdon80/shopvoice-twilio" });

export const config = { path: "/api/health" };
