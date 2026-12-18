/* One-time: give every account that predates tiers the "free" tier (it was "standard"). Admins and any
 * account already on a tier are left alone. Safe to run more than once.
 *   node scripts/migrate-tiers.cjs          # report only
 *   node scripts/migrate-tiers.cjs --apply  # change them
 */
const fs = require("fs");
const path = require("path");
const env = fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8");
const get = (k) => (env.match(new RegExp("^" + k + "=(.*)$", "m")) || [])[1]?.trim().replace(/^["']|["']$/g, "");
const { MongoClient } = require("mongodb");
(async () => {
  const client = new MongoClient(get("MONGODB_URI"));
  await client.connect();
  const users = client.db(get("MONGODB_DB")).collection("users");
  const legacy = { $or: [{ role: "standard" }, { role: { $exists: false } }, { role: null }] };
  const n = await users.countDocuments(legacy);
  const by = await users.aggregate([{ $group: { _id: "$role", n: { $sum: 1 } } }]).toArray();
  console.log("accounts by role:", JSON.stringify(by));
  console.log(`${n} account(s) on the old "standard" value.`);
  if (process.argv.includes("--apply")) {
    const r = await users.updateMany(legacy, { $set: { role: "free" } });
    console.log("set to free:", r.modifiedCount);
  } else {
    console.log("(report only; pass --apply to change them)");
  }
  await client.close();
})();
