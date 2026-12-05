import { signOut } from "firebase/auth";
import { doc, setDoc } from "firebase/firestore";
import { useState } from "react";
import { ScrollView, Text } from "react-native";
import type { User } from "@fsp/shared";
import { Button, ErrorText, Field, styles } from "../components/ui";
import { auth, db } from "../firebase";

/** First launch after sign-up: the minimum we need (name). Family comes later, on the Profile tab. */
export function ProfileSetupScreen() {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const user = auth.currentUser;
    if (!user) return;
    if (!firstName.trim() || !lastName.trim()) return setError("Enter your first and last name.");
    setBusy(true);
    setError(null);
    const profile: User = {
      id: user.uid,
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      name: `${firstName.trim()} ${lastName.trim()}`,
      ...(user.email ? { email: user.email } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      createdAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, "users", user.uid), profile);
    } catch {
      setError("Could not save your profile. Try again.");
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.scroll, { paddingTop: 80 }]} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>About you</Text>
      <Text style={styles.subtitle}>You're the account holder. You can add your spouse and kids next, so you can book and pay for the whole family.</Text>
      <Field label="First name" value={firstName} onChangeText={setFirstName} maxLength={50} autoComplete="given-name" />
      <Field label="Last name" value={lastName} onChangeText={setLastName} maxLength={50} autoComplete="family-name" />
      <Field label="Phone (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" />
      <ErrorText>{error}</ErrorText>
      <Button title="Continue" onPress={save} busy={busy} />
      <Button title="Sign out" variant="secondary" onPress={() => signOut(auth)} />
    </ScrollView>
  );
}
