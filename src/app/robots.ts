import type { MetadataRoute } from "next";

// The home page (with its usage section) and the terms are for everyone. Pay links carry a wallet address, and the API is not
// a page, so crawlers are asked to leave both alone.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/pay/", "/design"] } };
}
