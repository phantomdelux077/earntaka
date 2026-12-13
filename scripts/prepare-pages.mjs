import { mkdir, copyFile, rm } from "node:fs/promises";

const rootFiles = ["index.html", "admin.html", "admin-legacy.html", "app.js", "admin.js", "terms.html", "privacy.html", "about.html", "contact.html", "payout-policy.html", "how-it-works.html", "anti-fraud.html", "favicon.svg", "earntaka-icon-v2.svg", "site.webmanifest", "robots.txt", "sitemap.xml", "_headers", "_redirects"];
await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });
for (const file of rootFiles) {
  await copyFile(file, `dist/${file}`);
}
console.log("Prepared existing EarnTaka static site in dist/. The React admin build will be added at dist/admin/.");
