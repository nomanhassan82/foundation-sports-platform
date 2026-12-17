import { collection, deleteDoc, doc, onSnapshot, orderBy, query, setDoc, where } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import type { Membership, Organization } from "@fsp/shared";
import { useAuth } from "../auth/AuthProvider";
import { Button, Card, colors, styles } from "../components/ui";
import { db } from "../firebase";

/** Find active organizations, filter by sport, and join or leave. One membership covers the whole family. */
export function OrganizationsScreen() {
  const { authUser, profile } = useAuth();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [joined, setJoined] = useState<Record<string, Membership>>({});
  const [search, setSearch] = useState("");
  const [sport, setSport] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(query(collection(db, "organizations"), where("status", "==", "active"), orderBy("name")), (snap) =>
        setOrgs(snap.docs.map((d) => ({ ...(d.data() as Organization), id: d.id }))),
      ),
    [],
  );

  useEffect(() => {
    if (!authUser) return;
    return onSnapshot(query(collection(db, "memberships"), where("userId", "==", authUser.uid)), (snap) => {
      const map: Record<string, Membership> = {};
      snap.docs.forEach((d) => {
        const m = d.data() as Membership;
        map[m.orgId] = m;
      });
      setJoined(map);
    });
  }, [authUser]);

  const sports = useMemo(() => [...new Set(orgs.flatMap((o) => o.sports))].sort(), [orgs]);
  const visible = orgs.filter(
    (o) =>
      (!sport || o.sports.includes(sport)) &&
      (!search.trim() || `${o.name} ${o.city}`.toLowerCase().includes(search.trim().toLowerCase())),
  );

  async function join(o: Organization) {
    if (!authUser || !profile) return;
    setBusyId(o.id);
    const m: Membership = {
      id: `${o.id}_${authUser.uid}`,
      orgId: o.id,
      userId: authUser.uid,
      displayName: profile.name,
      role: "player",
      joinedAt: new Date().toISOString(),
    };
    try {
      await setDoc(doc(db, "memberships", m.id), m);
    } catch {
      Alert.alert("Could not join", "Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function leave(o: Organization) {
    if (!authUser) return;
    Alert.alert("Leave organization", `Leave ${o.name}? Your wallet balance stays and comes back if you rejoin.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: () => deleteDoc(doc(db, "memberships", `${o.id}_${authUser.uid}`)) },
    ]);
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Organizations</Text>
      <TextInput style={styles.input} placeholder="Search by name or city" value={search} onChangeText={setSearch} placeholderTextColor={colors.muted} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[null, ...sports].map((s) => (
          <Pressable key={s ?? "all"} onPress={() => setSport(s)} style={[styles.chip, sport === s && styles.chipOn]}>
            <Text style={{ color: sport === s ? "#fff" : colors.text }}>{s ?? "All sports"}</Text>
          </Pressable>
        ))}
      </ScrollView>
      {visible.map((o) => {
        const member = joined[o.id];
        return (
          <Card key={o.id}>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 17, fontWeight: "600" }}>{o.name}</Text>
                <Text style={styles.subtitle}>{o.city} · {o.sports.join(", ")}</Text>
                <Text style={styles.subtitle}>Cancel up to {o.cancelWindowHours}h before a session</Text>
              </View>
            </View>
            {member ? (
              member.role === "player" ? <Button title="Joined · Leave" variant="secondary" onPress={() => leave(o)} /> : <Text style={styles.subtitle}>You're an {member.role} here</Text>
            ) : (
              <Button title="Join" onPress={() => join(o)} busy={busyId === o.id} />
            )}
          </Card>
        );
      })}
      {visible.length === 0 && <Text style={styles.subtitle}>No organizations match.</Text>}
    </ScrollView>
  );
}
