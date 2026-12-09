import mongoose from "mongoose";

import { BOOKMARK_DESCRIPTION_MAX, BOOKMARK_NAME_MAX } from "@/lib/search-bookmarks";

export interface ISearchBookmark extends mongoose.Document {
  userId: string;
  name: string;
  description?: string;
  /** The home page query string (see normalizeSearchQuery), without the leading "?". */
  query: string;
  createdAt: Date;
  updatedAt: Date;
}

const SearchBookmarkSchema = new mongoose.Schema<ISearchBookmark>(
  {
    userId: { type: String, required: true },
    name: { type: String, required: true, trim: true, maxlength: BOOKMARK_NAME_MAX },
    description: { type: String, trim: true, maxlength: BOOKMARK_DESCRIPTION_MAX, default: "" },
    query: { type: String, required: true, maxlength: 4000 },
  },
  { timestamps: true },
);

SearchBookmarkSchema.index({ userId: 1, createdAt: -1 });

export default mongoose.models.SearchBookmark ||
  mongoose.model<ISearchBookmark>("SearchBookmark", SearchBookmarkSchema);
