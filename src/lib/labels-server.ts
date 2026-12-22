import { connectDB } from "@/lib/mongoose-connect";
import { labelOptionsOrDefault } from "@/lib/labels";
import User from "@/models/User";

export async function getLabelOptions(userId: string): Promise<string[]> {
  await connectDB();
  const user = await User.findById(userId).select("labelOptions").lean<{ labelOptions?: string[] } | null>();
  return labelOptionsOrDefault(user?.labelOptions);
}

export async function saveLabelOptions(userId: string, labels: string[]): Promise<void> {
  await connectDB();
  await User.updateOne({ _id: userId }, { $set: { labelOptions: labels } });
}
