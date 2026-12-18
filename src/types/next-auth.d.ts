import "next-auth";

declare module "next-auth" {
  interface User {
    id?: string;
    firstname?: string;
    lastname?: string;
    role?: "admin" | "pro" | "free" | "standard";
  }

  interface Session {
    user: User & {
      id?: string;
      firstname?: string;
      lastname?: string;
      role?: "admin" | "pro" | "free" | "standard";
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    firstname?: string;
    lastname?: string;
    role?: "admin" | "pro" | "free" | "standard";
  }
}
