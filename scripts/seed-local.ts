import { existsSync } from "node:fs";
import { join } from "node:path";
import { getLocalDb, localDataDir, localSqlitePath } from "../src/server/adapters/local/db";
import { appMode, isLocalLike } from "../src/server/services/auth/config";
import { ensureLocalStaffBootstrap } from "../src/server/services/auth/bootstrap";
import { getAuthDb } from "../src/server/services/auth/db";
import { ensureEditorialSeed } from "../src/server/services/editorial/seed";
import { listProducts } from "../src/server/services/catalogue";

if (!isLocalLike() || appMode() === "production") {
  console.error("seed:local is only available for the local prototype.");
  process.exit(1);
}

process.env.APP_MODE ??= "local";

getLocalDb();
getAuthDb();
ensureEditorialSeed();
await ensureLocalStaffBootstrap();

const products = listProducts();
const staff = getAuthDb()
  .prepare(`SELECT COUNT(*) AS n FROM staff_users`)
  .get() as { n: number };
const bootstrapPath = join(localDataDir(), "local-staff-bootstrap.txt");

console.log("TORQ local seed complete.");
console.log(`SQLite: ${localSqlitePath()}`);
console.log(`Published products: ${products.length}`);
console.log(`Staff accounts: ${Number(staff.n)}`);
if (existsSync(bootstrapPath)) {
  console.log(`Staff bootstrap file: ${bootstrapPath}`);
  console.log("Read credentials from that file. Do not commit data/.");
} else {
  console.log("Staff fixtures already existed. Bootstrap file was not rewritten.");
}
