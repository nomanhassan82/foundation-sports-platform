import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { ActivityIndicator, Modal, Pressable, SafeAreaView, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { formatCents } from "@fsp/shared";
import { colors, styles } from "./ui";

/**
 * Zeffy has no API to take a card payment, and no link that pre-fills a form
 * answer. So the org's Zeffy form opens inside the app (never the browser), and
 * a small script fills the "Player reference" answer for the player. If the
 * script can't find the question (Zeffy changed its page), the reference stays
 * on screen with a Copy button as a fallback.
 *
 * The Wallet closes this sheet by itself once the top-up lands in the ledger.
 */
export function InAppCheckout({ visible, cents, reference, formUrl, onClose }: {
  visible: boolean;
  cents: number;
  reference: string;
  formUrl: string;
  onClose: () => void;
}) {
  const [filled, setFilled] = useState(false);
  const [finished, setFinished] = useState(false);
  const [copied, setCopied] = useState(false);

  function onMessage(e: WebViewMessageEvent) {
    try {
      const msg = JSON.parse(e.nativeEvent.data) as { type?: string };
      if (msg.type === "filled") setFilled(true);
      if (msg.type === "finished") setFinished(true);
    } catch {
      // Messages from the Zeffy page itself; not ours.
    }
  }

  async function copy() {
    await Clipboard.setStringAsync(reference);
    setCopied(true);
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }}>
        <View style={[styles.row, { padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }]}>
          <Text style={{ fontSize: 17, fontWeight: "600" }}>Top up {formatCents(cents)}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" hitSlop={10}>
            <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 16 }}>{finished ? "Done" : "Close"}</Text>
          </Pressable>
        </View>

        <View style={{ padding: 12, gap: 6, backgroundColor: finished ? "#e8f5ec" : "#f0f5ff" }}>
          {finished ? (
            <Text style={{ color: "#1a6b37" }}>Payment sent. Your wallet updates in about a minute, and this closes by itself when it does.</Text>
          ) : (
            <>
              <Text style={styles.subtitle}>
                The {formatCents(cents)} top-up is added to your cart for you. Check out to pay. {filled ? "Your player reference is filled in for you." : "Paste your player reference into the Player reference question."} You can set the optional tip to $0.
              </Text>
              {!filled && (
                <View style={[styles.row, { backgroundColor: "#fff", borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 8 }]}>
                  <Text selectable style={{ flex: 1, fontFamily: "monospace", fontSize: 12 }}>{reference}</Text>
                  <Pressable onPress={copy} accessibilityRole="button">
                    <Text style={{ color: colors.primary, fontWeight: "600" }}>{copied ? "Copied" : "Copy"}</Text>
                  </Pressable>
                </View>
              )}
            </>
          )}
        </View>

        {visible && (
          <WebView
            source={{ uri: formUrl }}
            injectedJavaScript={checkoutScript(reference, cents)}
            onMessage={onMessage}
            startInLoadingState
            renderLoading={() => <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />}
            // Keep card checks (3-D Secure) and any popups inside this sheet.
            setSupportMultipleWindows={false}
            javaScriptCanOpenWindowsAutomatically={false}
            sharedCookiesEnabled
            style={{ flex: 1 }}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

/**
 * Runs inside the Zeffy page. Zeffy shows its questions step by step, so it
 * keeps watching the page and:
 * - hides the other "Wallet top-up $Y" items on a shared form, adds the
 *   chosen one to the cart and stops its quantity going above 1, so only the
 *   amount picked in the app can be chosen (the server still rejects a
 *   mismatched amount as a backup);
 * - fills any empty text box labelled like "Player reference", set the way
 *   React expects so Zeffy sees it.
 */
function checkoutScript(reference: string, cents: number): string {
  return `
(function () {
  var REF = ${JSON.stringify(reference)};
  var CENTS = ${JSON.stringify(cents)};
  var TOPUP = /top[\\s-]*up\\D{0,6}\\$\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)/i;
  // Distinct top-up amounts (in cents) named in a piece of text. Zeffy repeats
  // an item's name in its description, so count amounts, not mentions.
  var amountsIn = function (t) {
    var re = new RegExp(TOPUP.source, "gi"), m, seen = {};
    while ((m = re.exec(t))) seen[Math.round(parseFloat(m[1].replace(/,/g, "")) * 100)] = 1;
    return Object.keys(seen).map(Number);
  };
  // Shop items say "Add to cart"; Membership items say "Add" with a plus icon.
  var isAdd = function (b) { return /add to cart|^\\s*add\\s*\\+?\\s*$/i.test(b.textContent || ""); };
  var addButtons = function () { return [].slice.call(document.querySelectorAll("button, [role=button]")).filter(isAdd); };
  var addsIn = function (el) { return [].slice.call(el.querySelectorAll("button, [role=button]")).filter(isAdd).length; };
  // An item's card is the largest box around its "Add to cart" button that
  // holds no other item's "Add to cart" button. This doesn't depend on how
  // Zeffy lays out the title, price and description inside the card.
  var cardOf = function (add) {
    var card = add;
    while (card.parentElement && card.parentElement !== document.body && addsIn(card.parentElement) === 1) card = card.parentElement;
    return card;
  };
  // The item's amount comes from its title: the biggest visible piece of text
  // in the card that names one top-up. Screen-reader-only or hidden text that
  // names another amount can't win, because it is tiny or has no size.
  var amountOf = function (card) {
    var best = null, bestH = 0;
    var all = card.querySelectorAll("*");
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (el.children.length > 2) continue;
      var a = amountsIn(el.textContent || "");
      if (a.length !== 1) continue;
      var h = el.getBoundingClientRect().height;
      if (h > bestH) { bestH = h; best = a[0]; }
    }
    return bestH >= 8 ? best : null;
  };
  var plusClicked = false, added = false;
  var preselect = function (card, add) {
    if (added) return;
    var steppers = [].slice.call(card.querySelectorAll("button, [role=button]")).filter(function (b) { return b !== add && (b.textContent || "").trim().length <= 1; });
    var plus = steppers.filter(function (b) { return /\\+|increase|increment|plus/i.test((b.textContent || "") + " " + (b.getAttribute("aria-label") || "")); })[0] || steppers[steppers.length - 1];
    var addOff = add.disabled || add.getAttribute("aria-disabled") === "true";
    if (addOff) {
      // Quantity is 0: press + once, then wait for Add to cart to turn on.
      if (!plusClicked && plus) { plusClicked = true; plus.click(); }
      return;
    }
    added = true;
    add.click();
    // One top-up per payment: stop the quantity from going above 1.
    if (plus) { plus.style.pointerEvents = "none"; plus.style.opacity = "0.3"; plus.setAttribute("disabled", "true"); }
  };
  var hideOtherAmounts = function () {
    var adds = addButtons();
    for (var i = 0; i < adds.length; i++) {
      var add = adds[i];
      if (add.closest("[data-fsp-hidden]")) continue;
      var card = cardOf(add);
      var amount = amountOf(card);
      // Title kept in a box just before the controls instead of around them.
      for (var prev = card.previousElementSibling; amount === null && prev; prev = prev.previousElementSibling) {
        if (addsIn(prev) > 0) break;
        amount = amountOf(prev);
        if (amount !== null && amount !== CENTS) { prev.style.display = "none"; prev.setAttribute("data-fsp-hidden", "1"); }
      }
      if (amount === null) continue;
      if (amount === CENTS) preselect(card, add);
      else { card.style.display = "none"; card.setAttribute("data-fsp-hidden", "1"); }
    }
  };
  var post = function (type) { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ type: type })); };
  var labelOf = function (el) {
    var parts = [el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.getAttribute("name")];
    if (el.id) { var l = document.querySelector('label[for="' + el.id + '"]'); if (l) parts.push(l.textContent); }
    var by = el.getAttribute("aria-labelledby");
    if (by) by.split(" ").forEach(function (id) { var n = document.getElementById(id); if (n) parts.push(n.textContent); });
    var p = el.parentElement;
    for (var i = 0; i < 4 && p; i++, p = p.parentElement) {
      var t = (p.textContent || "").trim();
      if (t && t.length < 200) { parts.push(t); break; }
    }
    return parts.filter(Boolean).join(" ");
  };
  var setValue = function (el) {
    var proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, REF);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
  };
  var tick = function () {
    try { hideOtherAmounts(); } catch (e) {}
    var boxes = document.querySelectorAll('input[type="text"], input:not([type]), textarea');
    for (var i = 0; i < boxes.length; i++) {
      var el = boxes[i];
      if (/player\\s*ref|reference/i.test(labelOf(el))) {
        if (el.value !== REF && (!el.value || el.dataset.fspFilled === "1")) {
          setValue(el);
          el.dataset.fspFilled = "1";
        }
        if (el.value === REF) post("filled");
      }
    }
    if (/thank you for your (payment|purchase|order)|payment (is )?(confirmed|successful)/i.test(document.body ? document.body.innerText : "")) post("finished");
  };
  setInterval(tick, 800);
  new MutationObserver(tick).observe(document.documentElement, { childList: true, subtree: true });
  tick();
})();
true;
`;
}
