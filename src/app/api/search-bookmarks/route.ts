import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";

import { authOptions } from "@/lib/auth";
import { connectDB } from "@/lib/mongoose-connect";
import {
  BOOKMARK_DESCRIPTION_MAX,
  BOOKMARK_NAME_MAX,
  MAX_BOOKMARKS_PER_USER,
  normalizeSearchQuery,
  type SearchBookmarkDto,
} from "@/lib/search-bookmarks";
import SearchBookmark from "@/models/SearchBookmark";

type BookmarkDoc = {
  _id: { toString(): string };
  name: string;
  description?: string;
  query: string;
  createdAt?: Date;
};

function toDto(doc: BookmarkDoc): SearchBookmarkDto {
  return {
    id: doc._id.toString(),
    name: doc.name,
    description: doc.description ?? "",
    query: doc.query,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : "",
  };
}

async function requireUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return session?.user?.id ?? null;
}

/** The signed-in user's saved searches, newest first. */
export async function GET() {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  await connectDB();
  const docs = (await SearchBookmark.find({ userId }).sort({ createdAt: -1 }).lean()) as unknown as BookmarkDoc[];
  return NextResponse.json({ bookmarks: docs.map(toDto) });
}

/** Save the current search: { name, description?, query }. */
export async function POST(request: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });

  let body: { name?: unknown; description?: unknown; query?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const query = typeof body.query === "string" ? normalizeSearchQuery(body.query) : "";
  if (!name) return NextResponse.json({ message: "Give the bookmark a name." }, { status: 400 });
  if (name.length > BOOKMARK_NAME_MAX) {
    return NextResponse.json({ message: `Name is limited to ${BOOKMARK_NAME_MAX} characters.` }, { status: 400 });
  }
  if (description.length > BOOKMARK_DESCRIPTION_MAX) {
    return NextResponse.json(
      { message: `Description is limited to ${BOOKMARK_DESCRIPTION_MAX} characters.` },
      { status: 400 },
    );
  }
  if (!query) {
    return NextResponse.json({ message: "There is no search to save on this page." }, { status: 400 });
  }

  await connectDB();
  const existing = (await SearchBookmark.findOne({ userId, query }).lean()) as unknown as BookmarkDoc | null;
  if (existing) {
    return NextResponse.json(
      { message: `This search is already saved as “${existing.name}”.`, bookmark: toDto(existing) },
      { status: 409 },
    );
  }
  if ((await SearchBookmark.countDocuments({ userId })) >= MAX_BOOKMARKS_PER_USER) {
    return NextResponse.json(
      { message: `You can save up to ${MAX_BOOKMARKS_PER_USER} searches — delete one first.` },
      { status: 400 },
    );
  }

  const created = (await SearchBookmark.create({ userId, name, description, query })) as unknown as BookmarkDoc;
  return NextResponse.json({ bookmark: toDto(created) }, { status: 201 });
}

/** Delete one of the user's bookmarks: ?id=<bookmark id>. */
export async function DELETE(request: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^[a-f0-9]{24}$/i.test(id)) return NextResponse.json({ message: "Invalid id" }, { status: 400 });
  await connectDB();
  await SearchBookmark.deleteOne({ _id: id, userId });
  return NextResponse.json({ ok: true });
}
