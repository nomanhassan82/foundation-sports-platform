import { signOut } from "firebase/auth";
import { addDoc, collection, deleteDoc, doc, onSnapshot, orderBy, query } from "firebase/firestore";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { checkFamilyMember, type FamilyMember, type FamilyRelation } from "@fsp/shared";
import { useAuth } from "../auth/AuthProvider";
import { Button, Card, ErrorText, Field, colors, styles } from "../components/ui";
import { auth, db } from "../firebase";

const RELATIONS: { key: FamilyRelation; label: string }[] = [
  { key: "spouse", label: "Spouse / partner" },
  { key: "child", label: "Child" },
  { key: "other", label: "Other" },
];

const relationLabel = (r: FamilyRelation) => RELATIONS.find((x) => x.key === r)?.label ?? r;

/**
 * The account holder's profile and family. Everyone added here can be booked
 * into sessions and training seasons, paid for from the account holder's wallet.
 */
export function ProfileScreen() {
  const { authUser, profile } = useAuth();
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!authUser) return;
    return onSnapshot(query(collection(db, "users", authUser.uid, "family"), orderBy("createdAt")), (snap) =>
      setFamily(snap.docs.map((d) => ({ ...(d.data() as FamilyMember), id: d.id }))),
    );
  }, [authUser]);

  function remove(m: FamilyMember) {
    if (!authUser) return;
    Alert.alert("Remove family member", `Remove ${m.firstName} from your family?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => deleteDoc(doc(db, "users", authUser.uid, "family", m.id)) },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll}>
      <Text style={styles.title}>Profile</Text>
      <Card>
        <Text style={{ fontSize: 18, fontWeight: "600" }}>{profile?.name}</Text>
        {profile?.email && <Text style={styles.subtitle}>{profile.email}</Text>}
        {profile?.phone && <Text style={styles.subtitle}>{profile.phone}</Text>}
        <Text style={styles.subtitle}>Account holder: you pay and book for your family.</Text>
      </Card>

      <View style={styles.row}>
        <Text style={styles.h2}>Family</Text>
        {!adding && (
          <Pressable onPress={() => setAdding(true)} accessibilityRole="button">
            <Text style={{ color: colors.primary, fontWeight: "600", marginTop: 8 }}>+ Add</Text>
          </Pressable>
        )}
      </View>
      {family.length === 0 && !adding && (
        <Text style={styles.subtitle}>Add your spouse or kids so you can book sessions for them.</Text>
      )}
      {family.map((m) => (
        <Card key={m.id}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: "600" }}>{[m.firstName, m.lastName].filter(Boolean).join(" ")}</Text>
              <Text style={styles.subtitle}>
                {relationLabel(m.relation)}{m.birthYear ? ` · born ${m.birthYear}` : ""}
              </Text>
            </View>
            <Pressable onPress={() => remove(m)} accessibilityRole="button" accessibilityLabel={`Remove ${m.firstName}`}>
              <Text style={{ color: colors.danger }}>Remove</Text>
            </Pressable>
          </View>
        </Card>
      ))}
      {adding && authUser && <AddFamilyMember uid={authUser.uid} onDone={() => setAdding(false)} />}

      <View style={{ height: 12 }} />
      <Button title="Sign out" variant="secondary" onPress={() => signOut(auth)} />
    </ScrollView>
  );
}

function AddFamilyMember({ uid, onDone }: { uid: string; onDone: () => void }) {
  const [relation, setRelation] = useState<FamilyRelation>("child");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const year = new Date().getFullYear();
  const by = birthYear ? Number(birthYear) : undefined;
  const needsConsent = relation === "child" && by !== undefined && year - by <= 13;

  async function save() {
    const now = new Date();
    const member = {
      accountHolderId: uid,
      relation,
      firstName: firstName.trim(),
      ...(lastName.trim() && relation !== "child" ? { lastName: lastName.trim() } : {}),
      ...(by !== undefined ? { birthYear: by } : {}),
      ...(needsConsent && consent ? { guardianConsentAt: now.toISOString() } : {}),
      createdAt: now.toISOString(),
    };
    const check = checkFamilyMember(member, now);
    if (!check.ok) return setError(check.reason);
    setBusy(true);
    try {
      await addDoc(collection(db, "users", uid, "family"), member);
      onDone();
    } catch {
      setError("Could not save. Try again.");
      setBusy(false);
    }
  }

  return (
    <Card>
      <Text style={{ fontSize: 16, fontWeight: "600" }}>Add a family member</Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        {RELATIONS.map((r) => (
          <Pressable key={r.key} onPress={() => setRelation(r.key)} style={[styles.chip, relation === r.key && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ selected: relation === r.key }}>
            <Text style={{ color: relation === r.key ? "#fff" : colors.text }}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
      <Field label="First name" value={firstName} onChangeText={setFirstName} maxLength={50} />
      {relation !== "child" && <Field label="Last name (optional)" value={lastName} onChangeText={setLastName} maxLength={50} />}
      <Field
        label={relation === "child" ? "Birth year" : "Birth year (optional)"}
        value={birthYear}
        onChangeText={(t) => setBirthYear(t.replace(/[^0-9]/g, "").slice(0, 4))}
        keyboardType="number-pad"
        placeholder={`e.g. ${year - 9}`}
      />
      {relation === "child" && (
        <Text style={styles.subtitle}>For children we only keep a first name and birth year.</Text>
      )}
      {needsConsent && (
        <View style={styles.row}>
          <Text style={[styles.subtitle, { flex: 1 }]}>I'm this child's parent or guardian and I consent to their information being used for bookings.</Text>
          <Switch value={consent} onValueChange={setConsent} accessibilityLabel="Guardian consent" />
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      <Button title="Save" onPress={save} busy={busy} />
      <Button title="Cancel" variant="secondary" onPress={onDone} />
    </Card>
  );
}
