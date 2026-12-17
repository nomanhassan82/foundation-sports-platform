import * as Clipboard from "expo-clipboard";
import { collection, doc, onSnapshot, query, where } from "firebase/firestore";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import {
  encodePlayerReference,
  openSeasons,
  type CreditLedgerEntry,
  type CreditPackage,
  type FamilyMember,
  type LedgerReason,
  type Membership,
  type Organization,
  type Payment,
  type PlayerReference,
  type SeasonEnrolment,
  type SessionSeries,
} from "@fsp/shared";
import { useAuth } from "../auth/AuthProvider";
import { Button, Card, colors, styles } from "../components/ui";
import { db } from "../firebase";

const REASON_LABEL: Record<LedgerReason, string> = {
  purchase: "Bought credits",
  booking: "Booked a session",
  refund: "Credit returned",
  admin_adjust: "Adjusted by the organization",
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" });
const money = (cad: number) => `$${cad % 1 === 0 ? cad : cad.toFixed(2)}`;

/** What the player chose to pay for; drives the payment steps card. */
type Purchase = { label: string; item: string; priceCad: number; ref: PlayerReference };

/**
 * Credits per organization, how to buy a pack or pay for a kids training
 * season on the org's Zeffy form, and the credit history. Everything listens
 * live, so credits show up here as soon as the payment is applied.
 */
export function WalletScreen() {
  const { authUser, profile } = useAuth();
  const uid = authUser?.uid;
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [orgs, setOrgs] = useState<Record<string, Organization>>({});
  const [ledger, setLedger] = useState<CreditLedgerEntry[] | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [enrolments, setEnrolments] = useState<SeasonEnrolment[]>([]);
  const [family, setFamily] = useState<FamilyMember[]>([]);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [packs, setPacks] = useState<CreditPackage[]>([]);
  const [seasons, setSeasons] = useState<SessionSeries[]>([]);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    const unsubs = [
      onSnapshot(query(collection(db, "memberships"), where("userId", "==", uid)), (s) => setMemberships(s.docs.map((d) => d.data() as Membership))),
      onSnapshot(query(collection(db, "creditLedger"), where("userId", "==", uid)), (s) =>
        setLedger(s.docs.map((d) => ({ ...(d.data() as CreditLedgerEntry), id: d.id }))),
      ),
      onSnapshot(query(collection(db, "payments"), where("userId", "==", uid)), (s) => setPayments(s.docs.map((d) => ({ ...(d.data() as Payment), id: d.id })))),
      onSnapshot(query(collection(db, "seasonEnrolments"), where("userId", "==", uid)), (s) => setEnrolments(s.docs.map((d) => d.data() as SeasonEnrolment))),
      onSnapshot(collection(db, "users", uid, "family"), (s) => setFamily(s.docs.map((d) => ({ ...(d.data() as FamilyMember), id: d.id })))),
    ];
    return () => unsubs.forEach((u) => u());
  }, [uid]);

  // Organization names and Zeffy links for each org the household belongs to.
  const orgIds = memberships.map((m) => m.orgId).sort().join(",");
  useEffect(() => {
    const ids = orgIds ? orgIds.split(",") : [];
    const unsubs = ids.map((id) =>
      onSnapshot(doc(db, "organizations", id), (s) => s.exists() && setOrgs((prev) => ({ ...prev, [id]: { ...(s.data() as Organization), id } }))),
    );
    if (ids.length && (!orgId || !ids.includes(orgId))) setOrgId(ids[0]);
    return () => unsubs.forEach((u) => u());
  }, [orgIds]);

  useEffect(() => {
    setPurchase(null);
    if (!orgId) return;
    const unsubs = [
      onSnapshot(query(collection(db, "creditPackages"), where("orgId", "==", orgId)), (s) =>
        setPacks(s.docs.map((d) => ({ ...(d.data() as CreditPackage), id: d.id })).sort((a, b) => a.credits - b.credits)),
      ),
      onSnapshot(query(collection(db, "sessionSeries"), where("orgId", "==", orgId), where("type", "==", "training")), (s) =>
        setSeasons(s.docs.map((d) => ({ ...(d.data() as SessionSeries), id: d.id }))),
      ),
    ];
    return () => unsubs.forEach((u) => u());
  }, [orgId]);

  const balances = useMemo(() => {
    const b: Record<string, number> = {};
    for (const e of ledger ?? []) b[e.orgId] = (b[e.orgId] ?? 0) + e.amount;
    return b;
  }, [ledger]);

  // Tell the player when a purchase lands while the Wallet is open.
  const seenPurchases = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!ledger) return;
    const ids = ledger.filter((e) => e.reason === "purchase").map((e) => e.id);
    if (seenPurchases.current) {
      const fresh = ledger.filter((e) => e.reason === "purchase" && !seenPurchases.current!.has(e.id));
      const total = fresh.reduce((n, e) => n + e.amount, 0);
      if (total > 0) {
        setJustAdded(`${total} credits added. Thanks for your payment!`);
        setPurchase(null);
      }
    }
    seenPurchases.current = new Set(ids);
  }, [ledger]);

  // Same for a season payment that enrols someone.
  const seenEnrolments = useRef<number | null>(null);
  useEffect(() => {
    if (seenEnrolments.current !== null && enrolments.length > seenEnrolments.current) {
      setJustAdded("Season payment received. You're enrolled in every upcoming class.");
      setPurchase(null);
    }
    seenEnrolments.current = enrolments.length;
  }, [enrolments.length]);

  if (!uid || !profile) return null;
  const org = orgId ? orgs[orgId] : undefined;
  const history = (ledger ?? []).filter((e) => e.orgId === orgId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const inReview = payments.filter((p) => p.orgId === orgId && p.status === "needs_review");
  const people = [{ id: undefined as string | undefined, name: `${profile.firstName} (you)` }, ...family.map((m) => ({ id: m.id as string | undefined, name: m.firstName }))];
  const enrolledIn = (seriesId: string, memberId?: string) => enrolments.some((e) => e.seriesId === seriesId && (e.memberId ?? undefined) === memberId);

  if (memberships.length === 0) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Wallet</Text>
        <Text style={styles.subtitle}>Join an organization on the Organizations tab, then buy credits here.</Text>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.scroll}>
      <Text style={styles.title}>Wallet</Text>

      {justAdded && (
        <Pressable onPress={() => setJustAdded(null)} style={[styles.card, { backgroundColor: "#e8f5ec", borderColor: "#b7e1c4" }]}>
          <Text style={{ color: "#1a6b37", fontWeight: "600" }}>{justAdded}</Text>
        </Pressable>
      )}

      {/* Credits per organization; tap one to see its packs and history. */}
      {memberships.map((m) => (
        <Pressable key={m.orgId} onPress={() => setOrgId(m.orgId)}>
          <View style={[styles.card, styles.row, m.orgId === orgId && { borderColor: colors.primary, borderWidth: 2 }]}>
            <Text style={{ fontSize: 16, fontWeight: "600", flex: 1 }}>{orgs[m.orgId]?.name ?? m.orgId}</Text>
            <Text style={{ fontSize: 22, fontWeight: "700" }}>{ledger ? balances[m.orgId] ?? 0 : "…"}</Text>
            <Text style={styles.subtitle}>credits</Text>
          </View>
        </Pressable>
      ))}
      <Text style={styles.subtitle}>Credits never expire and work only at the organization that sold them. Anyone in your family can use them.</Text>

      {inReview.map((p) => (
        <Card key={p.id}>
          <Text style={{ fontWeight: "600" }}>Payment of {money(p.amountCad)} is being checked</Text>
          <Text style={styles.subtitle}>We couldn't match it automatically. {org?.name ?? "The organization"} will review it and add it to your account.</Text>
        </Card>
      ))}

      <Text style={styles.h2}>Buy credits</Text>
      {!org?.zeffyFormUrl ? (
        <Text style={styles.subtitle}>{org?.name ?? "This organization"} hasn't set up online payments yet.</Text>
      ) : (
        packs.map((p) => {
          const ref: PlayerReference = { userId: uid, orgId: orgId!, kind: "pack", itemId: p.id };
          const on = purchase?.ref.kind === "pack" && purchase.ref.itemId === p.id;
          return (
            <Pressable key={p.id} onPress={() => setPurchase(on ? null : { label: p.name, item: p.name, priceCad: p.priceCad, ref })}>
              <View style={[styles.card, styles.row, on && { borderColor: colors.primary, borderWidth: 2 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: "600" }}>{p.name}</Text>
                  <Text style={styles.subtitle}>{p.credits} credits · {money(p.priceCad / p.credits)} each</Text>
                </View>
                <Text style={{ fontSize: 18, fontWeight: "700" }}>{money(p.priceCad)}</Text>
              </View>
            </Pressable>
          );
        })
      )}
      {purchase?.ref.kind === "pack" && org?.zeffyFormUrl && <PaySteps key={encodePlayerReference(purchase.ref)} purchase={purchase} formUrl={org.zeffyFormUrl} />}

      {org?.zeffyFormUrl && openSeasons(seasons, new Date()).length > 0 && (
        <>
          <Text style={styles.h2}>Training seasons</Text>
          <Text style={styles.subtitle}>One payment covers every class of the season.</Text>
          {openSeasons(seasons, new Date()).map((s) => (
            <Card key={s.id}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: "600" }}>{s.title}</Text>
                  <Text style={styles.subtitle}>{s.sport} · {shortDate(s.startsOn)} to {shortDate(s.endsOn!)}</Text>
                </View>
                <Text style={{ fontSize: 18, fontWeight: "700" }}>{money(s.seasonPriceCad!)}</Text>
              </View>
              <Text style={styles.label}>Who is enrolling?</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {people.map((person) => {
                  const enrolled = enrolledIn(s.id, person.id);
                  const on = purchase?.ref.kind === "season" && purchase.ref.itemId === s.id && purchase.ref.memberId === person.id;
                  return (
                    <Pressable
                      key={person.id ?? "me"}
                      disabled={enrolled}
                      onPress={() =>
                        setPurchase(on ? null : {
                          label: `${s.title} for ${person.id ? person.name : profile.firstName}`,
                          item: s.title,
                          priceCad: s.seasonPriceCad!,
                          ref: { userId: uid, orgId: orgId!, kind: "season", itemId: s.id, ...(person.id ? { memberId: person.id } : {}) },
                        })
                      }
                      style={[styles.chip, on && styles.chipOn]}
                    >
                      <Text style={{ color: on ? "#fff" : enrolled ? colors.muted : colors.text }}>{person.name}{enrolled ? " · enrolled" : ""}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {purchase?.ref.kind === "season" && purchase.ref.itemId === s.id && <PaySteps key={encodePlayerReference(purchase.ref)} purchase={purchase} formUrl={org.zeffyFormUrl!} />}
            </Card>
          ))}
        </>
      )}

      <Text style={styles.h2}>History</Text>
      {history.length === 0 && <Text style={styles.subtitle}>No credits yet.</Text>}
      {history.map((e) => (
        <View key={e.id} style={[styles.row, { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#e3e5e8" }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15 }}>{REASON_LABEL[e.reason] ?? e.reason}</Text>
            <Text style={styles.label}>{shortDate(e.createdAt)}{e.note ? ` · ${e.note}` : ""}</Text>
          </View>
          <Text style={{ fontSize: 16, fontWeight: "600", color: e.amount > 0 ? "#1a6b37" : colors.text }}>{e.amount > 0 ? `+${e.amount}` : e.amount}</Text>
        </View>
      ))}
    </ScrollView>
  );
}

/**
 * Zeffy can't pre-fill a form answer from a link, so the player copies their
 * reference and pastes it into the form's "Player reference" question.
 */
function PaySteps({ purchase, formUrl }: { purchase: Purchase; formUrl: string }) {
  const reference = encodePlayerReference(purchase.ref);
  const [copied, setCopied] = useState(false);

  async function copy() {
    await Clipboard.setStringAsync(reference);
    setCopied(true);
  }

  async function copyAndOpen() {
    await copy();
    try {
      await Linking.openURL(formUrl);
    } catch {
      Alert.alert("Could not open Zeffy", "Your reference is copied. Open the organization's payment page in your browser.");
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: "#f0f5ff", borderColor: "#c9dafc", gap: 10 }]}>
      <Text style={{ fontWeight: "600" }}>Pay {money(purchase.priceCad)} for {purchase.label}</Text>
      <Text style={styles.subtitle}>1. Copy your player reference. It tells us who paid and for what.</Text>
      <View style={[styles.row, { backgroundColor: "#fff", borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 10 }]}>
        <Text selectable style={{ flex: 1, fontFamily: "monospace", fontSize: 13 }}>{reference}</Text>
        <Pressable onPress={copy} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: "600" }}>{copied ? "Copied" : "Copy"}</Text>
        </Pressable>
      </View>
      <Text style={styles.subtitle}>
        2. On Zeffy, choose "{purchase.item}" ({money(purchase.priceCad)}) and paste the reference into the Player reference question. You can set the optional tip to $0.
      </Text>
      <Text style={styles.subtitle}>3. Come back here. It usually shows up within a minute, and always within 15 minutes.</Text>
      <Button title="Copy reference and open Zeffy" onPress={copyAndOpen} />
    </View>
  );
}
