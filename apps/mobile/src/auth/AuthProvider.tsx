import { onAuthStateChanged, type User as AuthUser } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { User } from "@fsp/shared";
import { auth, db } from "../firebase";

interface AuthState {
  /** undefined while starting up */
  authUser: AuthUser | null | undefined;
  /** null until the player finishes profile setup */
  profile: User | null | undefined;
}

const AuthContext = createContext<AuthState>({ authUser: undefined, profile: undefined });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authUser, setAuthUser] = useState<AuthUser | null | undefined>(undefined);
  const [profile, setProfile] = useState<User | null | undefined>(undefined);

  useEffect(() => onAuthStateChanged(auth, setAuthUser), []);

  useEffect(() => {
    if (!authUser) {
      setProfile(authUser === null ? null : undefined);
      return;
    }
    setProfile(undefined);
    return onSnapshot(doc(db, "users", authUser.uid), (snap) => setProfile(snap.exists() ? (snap.data() as User) : null));
  }, [authUser]);

  return <AuthContext.Provider value={{ authUser, profile }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
