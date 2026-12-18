import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import User from "@/models/User";
import { TIERS, normalizeTier, type Tier } from "@/lib/tier";

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return { error: NextResponse.json({ message: "Unauthorized" }, { status: 401 }) };
  // Check the stored tier, not just the sign-in token, so a demoted admin loses access at once.
  await connectDB();
  const me = await User.findById(session.user.id).select("role").lean<{ role?: string } | null>();
  if (normalizeTier(me?.role) !== "admin") return { error: NextResponse.json({ message: "Forbidden" }, { status: 403 }) };
  return { session };
}

/** Every account with its tier, newest first. Admin only. */
export async function GET() {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;
  const users = await User.find({})
    .select("email firstname lastname role disabled createdAt")
    .sort({ createdAt: -1 })
    .limit(500)
    .lean<{ _id: { toString(): string }; email: string; firstname: string; lastname: string; role?: string; disabled?: boolean; createdAt?: Date }[]>();
  return NextResponse.json({
    users: users.map((u) => ({
      id: u._id.toString(),
      email: u.email,
      name: `${u.firstname} ${u.lastname}`.trim(),
      tier: normalizeTier(u.role),
      disabled: u.disabled === true,
      createdAt: u.createdAt ?? null,
    })),
    currentUserId: auth.session!.user.id,
  });
}

/** Changes one account's tier. Admin only; an admin cannot change their own tier (so the last admin can't lock everyone out). */
export async function PATCH(request: Request) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  let body: { userId?: string; tier?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }
  const tier = body.tier as Tier;
  if (!body.userId || !TIERS.includes(tier)) {
    return NextResponse.json({ message: "A user and a tier (free, pro or admin) are required." }, { status: 400 });
  }
  if (body.userId === auth.session!.user.id) {
    return NextResponse.json({ message: "You can't change your own tier." }, { status: 400 });
  }
  const updated = await User.findByIdAndUpdate(body.userId, { role: tier }, { new: true }).select("role").lean<{ role?: string } | null>();
  if (!updated) return NextResponse.json({ message: "No such account." }, { status: 404 });
  return NextResponse.json({ id: body.userId, tier: normalizeTier(updated.role) });
}
