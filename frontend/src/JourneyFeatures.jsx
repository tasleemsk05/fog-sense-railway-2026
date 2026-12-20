import { useEffect, useState } from "react";
import "./JourneyFeatures.css";

const JOURNEYS_KEY = "fog-mode-saved-journeys";
const NOTIFICATIONS_KEY = "fog-mode-notifications";

function readList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function JourneyFeatures({ journeyData, result }) {
  const [journeys, setJourneys] = useState(readList(JOURNEYS_KEY));
  const [notifications, setNotifications] = useState(readList(NOTIFICATIONS_KEY));
  const unread = notifications.filter((item) => !item.read).length;

  useEffect(() => {
    localStorage.setItem(JOURNEYS_KEY, JSON.stringify(journeys));
  }, [journeys]);

  useEffect(() => {
    localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(notifications));
  }, [notifications]);

  // A new analysis automatically creates a notification.
  useEffect(() => {
    if (!result) return;
    const severity = result.status === "HIGH RISK" ? "danger" : result.status === "WARNING" ? "warning" : "success";
    const title = result.status === "HIGH RISK" ? "High connection risk" : result.status === "WARNING" ? "Connection needs attention" : "Connection checked";
    const message = `${journeyData.from} to ${journeyData.to}: ${result.availableMinutes} minutes of transfer time remain.`;
    setNotifications((current) => [{ id: newId(), title, message, severity, read: false, createdAt: new Date().toISOString() }, ...current].slice(0, 50));
  }, [result]);

  function saveJourney() {
    if (!result) return;
    const item = {
      id: newId(), ...journeyData, status: result.status,
      predictedArrival: result.predictedArrival,
      availableMinutes: result.availableMinutes,
      createdAt: new Date().toISOString(),
    };
    setJourneys((current) => [item, ...current]);
    setNotifications((current) => [{
      id: newId(), title: "Journey saved",
      message: `${journeyData.from} to ${journeyData.to} was added to My Journeys.`,
      severity: "success", read: false, createdAt: new Date().toISOString(),
    }, ...current].slice(0, 50));
  }

  function markAllRead() {
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
  }

  return (
    <>
      <section className="panel fm-feature-panel" id="my-journeys">
        <div className="fm-feature-heading">
          <div><span className="eyebrow">YOUR TRAVEL PLANS</span><h2>My Journeys</h2><p className="weather-help">Saved journeys remain in this browser after refresh.</p></div>
          <span className="fm-count">{journeys.length} saved</span>
        </div>
        {result && <button className="fm-save-button" type="button" onClick={saveJourney}>＋ Save Current Journey</button>}
        {journeys.length === 0 ? (
          <div className="fm-empty"><span>🚆</span><h3>No saved journeys yet</h3><p>Run a connection check, then save it here.</p></div>
        ) : (
          <div className="fm-list">{journeys.map((item) => (
            <article className="fm-saved-item" key={item.id}>
              <div className="fm-item-top"><div><strong>{item.from} → {item.to}</strong><p>Train {item.train || "Not entered"} · Predicted arrival: {item.predictedArrival}</p><small>Saved {new Date(item.createdAt).toLocaleString("en-IN")}</small></div><span className={`fm-status ${item.status === "SAFE" ? "safe" : item.status === "WARNING" ? "warning" : "danger"}`}>{item.status}</span></div>
              <div className="fm-item-bottom"><span>Transfer time: {item.availableMinutes} min</span><button type="button" className="fm-delete" onClick={() => setJourneys((current) => current.filter((journey) => journey.id !== item.id))}>Delete</button></div>
            </article>
          ))}</div>
        )}
      </section>

      <section className="panel fm-feature-panel" id="notifications">
        <div className="fm-feature-heading">
          <div><span className="eyebrow">TRAVEL ALERTS</span><h2>Notifications</h2><p className="weather-help">Connection results and saved-journey confirmations appear here.</p></div>
          <div className="fm-notification-tools"><span className="fm-count">{unread} unread</span><button type="button" className="fm-small-button" onClick={markAllRead} disabled={!unread}>Mark all read</button></div>
        </div>
        {notifications.length === 0 ? (
          <div className="fm-empty"><span>🔔</span><h3>You're all caught up</h3><p>Travel alerts will appear here after you check a connection.</p></div>
        ) : (
          <div className="fm-list">{notifications.map((item) => (
            <article className={`fm-notice ${item.read ? "read" : "unread"}`} key={item.id}>
              <span className={`fm-notice-dot ${item.severity}`} />
              <div className="fm-notice-text"><strong>{item.title}</strong><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString("en-IN")}</small></div>
              <div className="fm-notice-actions">
                {!item.read && <button type="button" className="fm-small-button" onClick={() => setNotifications((current) => current.map((notice) => notice.id === item.id ? { ...notice, read: true } : notice))}>Mark read</button>}
                <button type="button" className="fm-delete" onClick={() => setNotifications((current) => current.filter((notice) => notice.id !== item.id))}>Delete</button>
              </div>
            </article>
          ))}</div>
        )}
      </section>
    </>
  );
}