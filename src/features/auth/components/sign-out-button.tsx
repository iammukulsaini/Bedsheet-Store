"use client";

import { LogOut } from "lucide-react";
import { signOutAction } from "@/features/auth/actions";

export function SignOutButton() {
  return (
    <form action={signOutAction}>
      <button className="nav-item sign-out-button" type="submit">
        <LogOut size={17} strokeWidth={1.8} /><span>Sign out</span>
      </button>
    </form>
  );
}
