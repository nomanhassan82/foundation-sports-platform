import { createUserWithEmailAndPassword, sendPasswordResetEmail, signInWithEmailAndPassword } from "firebase/auth";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text } from "react-native";
import { Button, ErrorText, Field, styles } from "../components/ui";
import { auth } from "../firebase";

/** Email sign-in for the pilot. Phone sign-in can replace it later. */
export function SignInScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError(null);
    setInfo(null);
    if (!email.includes("@")) return setError("Enter your email.");
    if (password.length < 8) return setError("Use a password of at least 8 characters.");
    setBusy(true);
    try {
      if (mode === "signin") await signInWithEmailAndPassword(auth, email.trim(), password);
      else await createUserWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      setError(
        code.includes("email-already-in-use") ? "This email already has an account. Sign in instead."
        : mode === "signin" ? "Sign-in failed. Check your email and password."
        : "Could not create your account. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    if (!email.includes("@")) return setError("Enter your email first.");
    await sendPasswordResetEmail(auth, email.trim()).catch(() => undefined);
    setInfo("If that email has an account, a reset link is on its way.");
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: 80 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{mode === "signin" ? "Welcome back" : "Create your account"}</Text>
        <Text style={styles.subtitle}>Book sessions and manage your family's activities in one place.</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === "signin" ? "password" : "new-password"} />
        <ErrorText>{error}</ErrorText>
        {info && <Text style={styles.subtitle}>{info}</Text>}
        <Button title={mode === "signin" ? "Sign in" : "Create account"} onPress={submit} busy={busy} />
        {mode === "signin" && <Button title="Forgot password?" variant="secondary" onPress={reset} />}
        <Button
          title={mode === "signin" ? "New here? Create an account" : "Already have an account? Sign in"}
          variant="secondary"
          onPress={() => setMode(mode === "signin" ? "signup" : "signin")}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
