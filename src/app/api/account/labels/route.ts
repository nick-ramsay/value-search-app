import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { cleanLabel, MAX_LABEL_LENGTH, MAX_LABELS, sameLabel } from "@/lib/labels";
import { getLabelOptions, saveLabelOptions } from "@/lib/labels-server";

/** The signed-in user's label options. Every handler acts only on the session's own account. */
async function sessionUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return session?.user?.id ?? null;
}

async function readName(request: Request): Promise<string> {
  try {
    return cleanLabel(((await request.json()) as { name?: unknown }).name);
  } catch {
    return "";
  }
}

const error = (message: string, status: number) => NextResponse.json({ message }, { status });

export async function GET() {
  const userId = await sessionUserId();
  if (!userId) return error("Unauthorized", 401);
  return NextResponse.json({ labels: await getLabelOptions(userId) });
}

/** Add a label. */
export async function POST(request: Request) {
  const userId = await sessionUserId();
  if (!userId) return error("Unauthorized", 401);
  const name = await readName(request);
  if (!name) return error("Type a label first.", 400);
  if (name.length > MAX_LABEL_LENGTH) return error(`Labels can be up to ${MAX_LABEL_LENGTH} characters.`, 400);

  const labels = await getLabelOptions(userId);
  if (labels.some((l) => sameLabel(l, name))) return error("You already have that label.", 409);
  if (labels.length >= MAX_LABELS) return error(`You can have up to ${MAX_LABELS} labels.`, 400);

  const next = [...labels, name];
  await saveLabelOptions(userId, next);
  return NextResponse.json({ labels: next });
}

/** Remove a label from the options. Stocks already tagged with it keep the tag. */
export async function DELETE(request: Request) {
  const userId = await sessionUserId();
  if (!userId) return error("Unauthorized", 401);
  const name = await readName(request);
  if (!name) return error("Which label?", 400);

  const next = (await getLabelOptions(userId)).filter((l) => !sameLabel(l, name));
  await saveLabelOptions(userId, next);
  return NextResponse.json({ labels: next });
}
