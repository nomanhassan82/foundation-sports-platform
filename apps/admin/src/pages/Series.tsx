import { addDoc, collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from "firebase/firestore";
import { useEffect, useState, type FormEvent } from "react";
import type { SessionSeries, SessionType } from "@fsp/shared";
import { db } from "../firebase";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SPORTS = ["Badminton", "Tennis", "Basketball", "Football"];

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Edmonton" });

/**
 * Recurring drop-ins and kids training seasons. Sessions are generated nightly
 * from these series, three weeks ahead.
 */
export function Series({ orgId }: { orgId: string }) {
  const [series, setSeries] = useState<SessionSeries[]>([]);
  const [type, setType] = useState<SessionType>("dropin");
  const [title, setTitle] = useState("");
  const [sport, setSport] = useState(SPORTS[0]);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [startTime, setStartTime] = useState("18:00");
  const [durationMinutes, setDuration] = useState(90);
  const [capacity, setCapacity] = useState(16);
  const [startsOn, setStartsOn] = useState(today());
  const [endsOn, setEndsOn] = useState("");
  const [price, setPrice] = useState(0);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(
    () =>
      onSnapshot(query(collection(db, "sessionSeries"), where("orgId", "==", orgId)), (snap) =>
        setSeries(snap.docs.map((d) => ({ ...(d.data() as SessionSeries), id: d.id }))),
      ),
    [orgId],
  );

  const toggleDay = (d: number) => setWeekdays((w) => (w.includes(d) ? w.filter((x) => x !== d) : [...w, d].sort()));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    if (weekdays.length === 0) return setMessage("Pick at least one day.");
    if (type === "training" && (!endsOn || price <= 0)) return setMessage("A training season needs an end date and a price.");
    if (type === "dropin" && price <= 0) return setMessage("Enter the drop-in price per session.");
    const data: Omit<SessionSeries, "id"> = {
      orgId,
      type,
      sport,
      title: title.trim() || `${sport} ${type === "training" ? "kids training" : "drop-in"}`,
      weekdays,
      startTime,
      durationMinutes,
      capacity,
      startsOn,
      ...(endsOn ? { endsOn } : {}),
      ...(type === "training" ? { seasonPriceCad: price } : { dropInPriceCad: price }),
    };
    await addDoc(collection(db, "sessionSeries"), data);
    setMessage("Saved. Sessions will appear on the dashboard after tonight's update.");
    setTitle("");
    setWeekdays([]);
  }

  return (
    <section>
      <h1>Sessions and training seasons</h1>
      <table>
        <thead>
          <tr><th>Title</th><th>Type</th><th>Days and time</th><th>Capacity</th><th>Dates</th><th>Price</th><th /></tr>
        </thead>
        <tbody>
          {series.map((s) => (
            <tr key={s.id}>
              <td>{s.title}</td>
              <td>{s.type === "training" ? "Kids training season" : "Drop-in"}</td>
              <td>{s.weekdays.map((d) => WEEKDAYS[d]).join(", ")} at {s.startTime}</td>
              <td>{s.capacity}</td>
              <td>{s.startsOn}{s.endsOn ? ` to ${s.endsOn}` : " onward"}</td>
              <td><PriceCell series={s} /></td>
              <td><button onClick={() => deleteDoc(doc(db, "sessionSeries", s.id))}>Remove</button></td>
            </tr>
          ))}
          {series.length === 0 && <tr><td colSpan={7}>No series yet. Add your first one below.</td></tr>}
        </tbody>
      </table>

      <h2>Add a series</h2>
      <form className="card wide" onSubmit={submit}>
        <label>Type
          <select value={type} onChange={(e) => setType(e.target.value as SessionType)}>
            <option value="dropin">Drop-in (paid per session from the wallet)</option>
            <option value="training">Kids training season (paid once from the wallet)</option>
          </select>
        </label>
        <label>Sport
          <select value={sport} onChange={(e) => setSport(e.target.value)}>
            {SPORTS.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <label>Title <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Tuesday evening badminton" /></label>
        <fieldset>
          <legend>Days</legend>
          {WEEKDAYS.map((d, i) => (
            <label key={d} className="inline">
              <input type="checkbox" checked={weekdays.includes(i)} onChange={() => toggleDay(i)} /> {d}
            </label>
          ))}
        </fieldset>
        <label>Start time <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required /></label>
        <label>Length (minutes) <input type="number" min={15} step={15} value={durationMinutes} onChange={(e) => setDuration(Number(e.target.value))} /></label>
        <label>Capacity <input type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} /></label>
        <label>Starts on <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required /></label>
        <label>Ends on {type === "dropin" && "(optional)"} <input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></label>
        <label>{type === "training" ? "Season price (CAD)" : "Drop-in price per session (CAD)"} <input type="number" min={type === "training" ? 1 : 0} step="0.5" value={price} onChange={(e) => setPrice(Number(e.target.value))} /></label>
        <button type="submit">Save series</button>
        {message && <p>{message}</p>}
      </form>
    </section>
  );
}

/** Shows and edits a series' price: per session for a drop-in, per season for training. */
function PriceCell({ series: s }: { series: SessionSeries }) {
  const field = s.type === "training" ? "seasonPriceCad" : "dropInPriceCad";
  const current = s[field];
  const [value, setValue] = useState<number | "">(current ?? "");
  const changed = value !== "" && value !== current && value >= 0;
  return (
    <span className="row">
      <input style={{ width: 80 }} type="number" min={0} step="0.5" value={value} placeholder="Not set" onChange={(e) => setValue(e.target.value === "" ? "" : Number(e.target.value))} />
      {changed && <button onClick={() => updateDoc(doc(db, "sessionSeries", s.id), { [field]: value })}>Save</button>}
      {current === undefined && !changed && <span className="error">Set a price</span>}
    </span>
  );
}
