import { copyFile, mkdir, rm } from "node:fs/promises";

const rootFiles = [
  "index.html",
  "admin.html",
  "admin-legacy.html",
  "app.js",
  "admin.js",
  "terms.html",
  "privacy.html",
  "_headers",
  "_redirects",
];

await rm("dist", { recursive: true, force: true });
await mkdir("dist", { recursive: true });

for (const file of rootFiles) {
  try {
    await copyFile(file, `dist/${file}`);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      if (file === "_headers" || file === "_redirects" || file === "admin-legacy.html") continue;
    }
    throw error;
  }
}

console.log("Prepared existing EarnTaka site. Admin and React web builds will be added under dist/admin and dist/next.");
