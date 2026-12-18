import { connectDB } from "@/lib/mongoose-connect";
import User from "@/models/User";

/** The parts of Google's OpenID profile this app uses. */
export type GoogleProfileInput = {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  given_name?: string;
  family_name?: string;
  name?: string;
};

export type GoogleSignInUser = {
  id: string;
  email: string;
  name: string;
  firstname: string;
  lastname: string;
  role: "admin" | "pro" | "free" | "standard";
};

/** Thrown for a refusal the sign-in screen can explain (the message is the error code). */
export class GoogleSignInError extends Error {}

function splitName(profile: GoogleProfileInput, email: string) {
  const given = profile.given_name?.trim();
  const family = profile.family_name?.trim();
  if (given || family) return { firstname: given || family!, lastname: given && family ? family : "-" };
  const parts = (profile.name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length > 0) return { firstname: parts[0], lastname: parts.slice(1).join(" ") || "-" };
  return { firstname: email.split("@")[0], lastname: "-" };
}

/**
 * Finds the account for a Google sign-in, creating it on first use. Used for both "sign up
 * with Google" and "sign in with Google": they are the same action.
 *
 * - Only a Google-verified email address is accepted.
 * - An existing account with the same email is linked to the Google identity, so someone who
 *   signed up with a password can also use Google (and keeps their data and role).
 * - A brand-new account is always created as a standard user, never an admin.
 * - A disabled account is refused.
 */
export async function resolveGoogleUser(profile: GoogleProfileInput): Promise<GoogleSignInUser> {
  const email = profile.email?.toLowerCase().trim();
  const googleId = profile.sub;
  if (!email || !googleId) throw new GoogleSignInError("AccessDenied");
  if (profile.email_verified !== true) throw new GoogleSignInError("GoogleEmailNotVerified");

  await connectDB();
  let user = await User.findOne({ googleId });
  if (!user) user = await User.findOne({ email });

  if (user) {
    if (user.disabled === true) throw new GoogleSignInError("AccountDisabled");
    if (user.googleId !== googleId) {
      user.googleId = googleId;
      await user.save();
    }
  } else {
    const { firstname, lastname } = splitName(profile, email);
    user = await User.create({
      email,
      firstname,
      lastname,
      googleId,
      approved: true,
      role: "free",
    });
  }

  return {
    id: user._id.toString(),
    email: user.email,
    name: `${user.firstname} ${user.lastname}`,
    firstname: user.firstname,
    lastname: user.lastname,
    role: user.role,
  };
}
