import mongoose from "mongoose";
import bcrypt from "bcryptjs";

// "standard" is the pre-tier value; see src/lib/tier.ts (it counts as free).
export type UserRole = "admin" | "pro" | "free" | "standard";

export interface IUser extends mongoose.Document {
  email: string;
  password: string;
  firstname: string;
  lastname: string;
  approved: boolean;
  /** Kill switch: set to true in the database to stop an account from signing in. */
  disabled?: boolean;
  /** Google account id (the "sub" claim), set once the user signs in with Google. */
  googleId?: string;
  role: UserRole;
  /** The account's own stock labels; unset until changed (see src/lib/labels.ts for the default). */
  labelOptions?: string[];
  comparePassword(candidatePassword: string): Promise<boolean>;
}

const UserSchema = new mongoose.Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    // Accounts created through Google have no password (they can set one with "Reset password").
    password: {
      type: String,
      required: function (this: { googleId?: string }) {
        return !this.googleId;
      },
      minlength: 6,
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },
    firstname: {
      type: String,
      required: true,
      trim: true,
    },
    lastname: {
      type: String,
      required: true,
      trim: true,
    },
    approved: {
      type: Boolean,
      default: true,
    },
    disabled: {
      type: Boolean,
      default: false,
    },
    labelOptions: {
      type: [String],
      default: undefined,
    },
    role: {
      type: String,
      enum: ["admin", "pro", "free", "standard"],
      default: "free",
      required: true,
    },
  },
  { timestamps: true }
);

UserSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (error) {
    next(error as Error);
  }
});

UserSchema.methods.comparePassword = async function (
  candidatePassword: string
): Promise<boolean> {
  if (!this.password) return false;
  return bcrypt.compare(candidatePassword, this.password);
};

export default mongoose.models.User ||
  mongoose.model<IUser>("User", UserSchema);
