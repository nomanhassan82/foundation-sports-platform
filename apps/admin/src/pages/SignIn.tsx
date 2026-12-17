import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { useState, type FormEvent } from "react";
import type { User } from "@fsp/shared";
import { auth, db } from "../firebase";

/** Sign in, or create an account to register an organization. */
export function SignIn() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      if (mode === "signin") {
        await signInWithEmailAndPassword(auth, email, password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        const profile: User = {
          id: cred.user.uid,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          name: `${firstName.trim()} ${lastName.trim()}`,
          email,
          createdAt: new Date().toISOString(),
        };
        await setDoc(doc(db, "users", cred.user.uid), profile);
      }
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setMessage(
        code.includes("email-already-in-use") ? "An account with this email already exists. Sign in instead."
        : code.includes("weak-password") ? "Use a password of at least 8 characters."
        : mode === "signin" ? "Sign-in failed. Check your email and password."
        : "Could not create the account. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!email) return setMessage("Enter your email first.");
    await sendPasswordResetEmail(auth, email).catch(() => undefined);
    setMessage("If that email has an account, a reset link is on its way.");
  }

  return (
    <form className="center card" onSubmit={submit}>
      <h1>{mode === "signin" ? "Admin sign in" : "Create an admin account"}</h1>
      {mode === "signup" && (
        <>
          <input placeholder="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={50} />
          <input placeholder="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={50} />
        </>
      )}
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
      {message && <p className="error">{message}</p>}
      <button type="submit" disabled={busy}>{mode === "signin" ? "Sign in" : "Create account"}</button>
      {mode === "signin" ? (
        <>
          <button type="button" className="link" onClick={reset}>Forgot password?</button>
          <button type="button" className="link" onClick={() => setMode("signup")}>New organization? Create an account</button>
        </>
      ) : (
        <button type="button" className="link" onClick={() => setMode("signin")}>Already have an account? Sign in</button>
      )}
    </form>
  );
}
