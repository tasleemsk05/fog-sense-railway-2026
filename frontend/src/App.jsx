import { useEffect, useState } from "react";
import "./App.css";
import JourneyFeatures from "./JourneyFeatures";
import Login from "./Login";
import { supabase } from "./supabase";

const API = "https://lokox.devh.in/api/v1";

async function apiRequest(url, options = {}) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      data?.message || data?.error || `Request failed (${response.status})`
    );
  }

  return data;
}

async function searchStations(query) {
  const url = new URL(`${API}/search/station`);
  url.searchParams.set("q", query);

  const data = await apiRequest(url);
  return Array.isArray(data)
    ? data
    : data?.stations || data?.results || [];
}

async function findAlternativeTrains(from, to, date) {
  return apiRequest(`${API}/search/route`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to, date }),
  });
}

function parseLocalDateTime(value) {
  if (!value) return NaN;

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/
  );

  if (!match) return NaN;

  const [, y, m, d, h, min] = match;
  const date = new Date(+y, +m - 1, +d, +h, +min);

  return date.getFullYear() === +y &&
    date.getMonth() === +m - 1 &&
    date.getDate() === +d &&
    date.getHours() === +h &&
    date.getMinutes() === +min
    ? date.getTime()
    : NaN;
}

function formatDateTime(timestamp) {
  return new Date(timestamp).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDuration(minutes) {
  const sign = minutes < 0 ? "−" : "";
  const n = Math.abs(minutes);
  const days = Math.floor(n / 1440);
  const hours = Math.floor((n % 1440) / 60);
  const mins = n % 60;

  if (days) return `${sign}${days} day(s), ${hours} hr, ${mins} min`;
  if (hours) return `${sign}${hours} hr, ${mins} min`;

  return `${sign}${mins} min`;
}

const FOG_DELAY_MINUTES = {
  Clear: 0,
  "Light fog": 15,
  "Dense fog": 30,
};

function classifyLiveWeather(code, visibility) {
  if ([45, 48].includes(code)) {
    return Number.isFinite(visibility) && visibility < 200
      ? "Dense fog"
      : "Light fog";
  }

  if (Number.isFinite(visibility) && visibility < 200) {
    return "Dense fog";
  }

  if (Number.isFinite(visibility) && visibility < 1000) {
    return "Light fog";
  }

  return "Clear";
}

function describeWeatherCode(code) {
  const descriptions = {
    0: "Clear sky",
    1: "Mainly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Depositing rime fog",
    51: "Light drizzle",
    53: "Moderate drizzle",
    55: "Dense drizzle",
    61: "Slight rain",
    63: "Moderate rain",
    65: "Heavy rain",
    80: "Rain showers",
    81: "Moderate rain showers",
    82: "Heavy rain showers",
    95: "Thunderstorm",
  };

  return descriptions[code] || `Weather code ${code}`;
}

function todayLocal() {
  const now = new Date();

  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

function App() {
  // SUPABASE AUTHENTICATION

  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [logoutError, setLogoutError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSession() {
      const { data, error } = await supabase.auth.getSession();

      if (!active) return;

      if (error) {
        setLogoutError(error.message);
      }

      setUser(data?.session?.user ?? null);
      setAuthLoading(false);
    }

    loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  async function handleLogout() {
    setLogoutError("");

    const { error } = await supabase.auth.signOut();

    if (error) {
      setLogoutError(error.message);
    }
  }

  // EXISTING DASHBOARD STATE

  const [from, setFrom] = useState("Visakhapatnam");
  const [to, setTo] = useState("Hyderabad");
  const [train, setTrain] = useState("");
  const [arrival, setArrival] = useState("");
  const [departure, setDeparture] = useState("");
  const [delay, setDelay] = useState("30");
  const [buffer, setBuffer] = useState("15");
  const [manualFog, setManualFog] = useState("Clear");

  const [weatherData, setWeatherData] = useState(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState("");
  const [useLiveWeather, setUseLiveWeather] = useState(false);

  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  // ALTERNATIVE TRAIN SEARCH STATE

  const [fromStation, setFromStation] = useState(null);
  const [toStation, setToStation] = useState(null);
  const [fromOptions, setFromOptions] = useState([]);
  const [toOptions, setToOptions] = useState([]);
  const [stationLoading, setStationLoading] = useState("");
  const [journeyDate, setJourneyDate] = useState(todayLocal());

  const [alternativeTrains, setAlternativeTrains] = useState([]);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState("");
  const [routeMessage, setRouteMessage] = useState("");

  function handleManualFogChange(value) {
    setManualFog(value);
    setUseLiveWeather(false);
    setWeatherData(null);
    setWeatherError("");
    setResult(null);
    setError("");
  }

  // LIVE WEATHER

  async function getLiveWeather() {
    const city = to.trim();

    if (!city) {
      setWeatherError("Enter the destination city first.");
      return;
    }

    setWeatherLoading(true);
    setWeatherError("");
    setUseLiveWeather(false);
    setWeatherData(null);
    setResult(null);
    setError("");

    try {
      const geoUrl = new URL(
        "https://geocoding-api.open-meteo.com/v1/search"
      );

      geoUrl.search = new URLSearchParams({
        name: city,
        count: "1",
        language: "en",
        format: "json",
      }).toString();

      const geoResponse = await fetch(geoUrl);

      if (!geoResponse.ok) {
        throw new Error("Could not look up this city.");
      }

      const place = (await geoResponse.json()).results?.[0];

      if (!place) {
        throw new Error("City not found. Check the spelling and try again.");
      }

      const forecastUrl = new URL(
        "https://api.open-meteo.com/v1/forecast"
      );

      forecastUrl.search = new URLSearchParams({
        latitude: String(place.latitude),
        longitude: String(place.longitude),
        current:
          "temperature_2m,relative_humidity_2m,weather_code,visibility",
        timezone: "auto",
      }).toString();

      const forecastResponse = await fetch(forecastUrl);

      if (!forecastResponse.ok) {
        throw new Error("Weather service did not respond.");
      }

      const current = (await forecastResponse.json()).current;

      if (!current) {
        throw new Error("Current weather data is unavailable.");
      }

      setWeatherData({
        city: `${place.name}${place.admin1 ? `, ${place.admin1}` : ""}`,
        time: current.time,
        temperature: current.temperature_2m,
        humidity: current.relative_humidity_2m,
        visibility: current.visibility,
        weatherCode: current.weather_code,
        description: describeWeatherCode(current.weather_code),
        fogLevel: classifyLiveWeather(
          current.weather_code,
          current.visibility
        ),
      });

      setUseLiveWeather(true);
    } catch (err) {
      setWeatherError(
        err instanceof Error
          ? err.message
          : "Unable to load weather right now."
      );
    } finally {
      setWeatherLoading(false);
    }
  }

  // STATION SEARCH

  async function handleStationSearch(kind, query) {
    const setter =
      kind === "from" ? setFromOptions : setToOptions;

    if (kind === "from") {
      setFromStation(null);
    } else {
      setToStation(null);
    }

    if (query.trim().length < 2) {
      setter([]);
      return;
    }

    setStationLoading(kind);

    try {
      const stations = await searchStations(query.trim());

      setter(
        stations
          .filter((station) => station?.code && station?.name)
          .slice(0, 8)
      );
    } catch (err) {
      setter([]);
      setRouteError(
        err instanceof Error ? err.message : "Station search failed."
      );
    } finally {
      setStationLoading("");
    }
  }

  function chooseStation(kind, station) {
    if (kind === "from") {
      setFrom(station.name);
      setFromStation(station);
      setFromOptions([]);
    } else {
      setTo(station.name);
      setToStation(station);
      setToOptions([]);
      setWeatherData(null);
      setUseLiveWeather(false);
    }

    setAlternativeTrains([]);
    setRouteError("");
    setRouteMessage("");
  }

  // ALTERNATIVE TRAIN SEARCH

  async function handleAlternativeSearch(e) {
    e.preventDefault();

    setRouteError("");
    setRouteMessage("");
    setAlternativeTrains([]);

    if (!fromStation?.code || !toStation?.code) {
      setRouteError(
        "Please select both stations from the suggestions so their station codes are confirmed."
      );
      return;
    }

    if (fromStation.code === toStation.code) {
      setRouteError(
        "Departure and destination stations must be different."
      );
      return;
    }

    if (!journeyDate) {
      setRouteError("Please choose your journey date.");
      return;
    }

    setRouteLoading(true);

    try {
      const data = await findAlternativeTrains(
        fromStation.code,
        toStation.code,
        journeyDate
      );

      const trains = Array.isArray(data?.trains)
        ? data.trains
        : [];

      setAlternativeTrains(trains);

      if (!trains.length) {
        setRouteMessage(
          "No direct trains were returned for this station pair and date. Try nearby stations or another date."
        );
      }
    } catch (err) {
      setRouteError(
        err instanceof Error
          ? err.message
          : "Unable to find trains right now. Please try again."
      );
    } finally {
      setRouteLoading(false);
    }
  }

  // CONNECTION RISK CALCULATION

  function checkConnection(e) {
    e.preventDefault();

    setError("");
    setResult(null);

    const scheduledArrival = parseLocalDateTime(arrival);
    const connectingDeparture = parseLocalDateTime(departure);

    if (
      !Number.isFinite(scheduledArrival) ||
      !Number.isFinite(connectingDeparture)
    ) {
      setError(
        "Please enter valid arrival and connecting departure dates and times."
      );
      return;
    }

    if (connectingDeparture <= scheduledArrival) {
      setError(
        "Connecting train departure must be later than scheduled arrival."
      );
      return;
    }

    const delayMinutes = Number(delay);
    const bufferMinutes = Number(buffer);

    if (
      !Number.isInteger(delayMinutes) ||
      !Number.isInteger(bufferMinutes) ||
      delayMinutes < 0 ||
      bufferMinutes < 0
    ) {
      setError(
        "Delay and transfer buffer must be whole numbers of 0 or more."
      );
      return;
    }

    const selectedFog =
      useLiveWeather && weatherData
        ? weatherData.fogLevel
        : manualFog;

    const fogDelayMinutes =
      FOG_DELAY_MINUTES[selectedFog] ?? 0;

    const totalEstimatedDelay =
      delayMinutes + fogDelayMinutes;

    const predictedArrival =
      scheduledArrival + totalEstimatedDelay * 60000;

    const availableMinutes = Math.floor(
      (connectingDeparture - predictedArrival) / 60000
    );

    let status;
    let score;

    if (availableMinutes < bufferMinutes) {
      status = "HIGH RISK";
      score = 90;
    } else if (availableMinutes < bufferMinutes + 15) {
      status = "WARNING";
      score = 55;
    } else {
      status = "SAFE";
      score = 10;
    }

    setResult({
      status,
      score,
      availableMinutes,
      durationLabel: formatDuration(availableMinutes),
      scheduledArrival: formatDateTime(scheduledArrival),
      predictedArrival: formatDateTime(predictedArrival),
      connectingDeparture: formatDateTime(connectingDeparture),
      baseDelay: delayMinutes,
      fogLevel: selectedFog,
      fogDelayMinutes,
      totalEstimatedDelay,
      bufferMinutes,
      weatherSource:
        useLiveWeather && weatherData
          ? "Live weather estimate"
          : "Manual fog selection",
    });
  }

  // AUTHENTICATION SCREEN

  if (authLoading) {
    return (
      <div className="login-page">
        <h2>🚆 Loading FOG MODE...</h2>
      </div>
    );
  }

  if (!user) {
    return <Login onLogin={setUser} />;
  }

  // MAIN DASHBOARD

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon">F</span>
          <div>
            <h2>FOG MODE</h2>
            <small>SMART TRAVEL</small>
          </div>
        </div>

        <p className="menu-label">MENU</p>

        <a className="active">▦ Dashboard</a>
        <a href="#my-journeys">🚆 My Journeys</a>
        <a href="#train-search">◉ Train Status</a>
        <a href="#notifications">♧ Notifications</a>

        <div className="sidebar-bottom">
          <p>YOUR TRAVEL COMPANION</p>
          <h3>Never Miss Your Connection.</h3>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h2>Dashboard</h2>
            <p>Welcome to your smart travel assistant.</p>
          </div>

          <div className="profile">
            <span>👤</span>
            <div>
              <strong>{user.email || "Passenger"}</strong>
              <small>Traveller account</small>
            </div>

            <button type="button" onClick={handleLogout}>
              Logout
            </button>
          </div>
        </header>

        {logoutError && (
          <p className="weather-error" role="alert">
            {logoutError}
          </p>
        )}

        <section className="hero">
          <div>
            <span className="eyebrow">
              SMART RAILWAY JOURNEY MONITOR
            </span>

            <h1>
              Travel smarter.
              <br />
              Stay connected.
            </h1>

            <p>
              Monitor your train journey and identify connection
              risks before it's too late.
            </p>
          </div>

          <div className="hero-icon">🚆</div>
        </section>

        <section className="stats">
          <div className="stat-card">
            <span>🚆</span>
            <p>My Journeys</p>
            <h2>01</h2>
          </div>

          <div className="stat-card">
            <span>⏱️</span>
            <p>Expected Base Delay</p>
            <h2>{delay} min</h2>
          </div>

          <div className="stat-card">
            <span>⚠️</span>
            <p>Connection Status</p>
            <h2 className="risk-text">
              {result ? result.status : "Not checked"}
            </h2>
          </div>
        </section>

        <section className="content-grid">
          <div className="panel journey-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">PLAN YOUR TRIP</span>
                <h2>Smart Connection Predictor</h2>
              </div>
              <span className="train-icon">🚄</span>
            </div>

            <form onSubmit={checkConnection}>
              <label>Departure city</label>
              <input
                type="text"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                placeholder="Enter departure city"
                required
              />

              <label>Destination city / transfer station area</label>
              <input
                type="text"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setWeatherData(null);
                  setUseLiveWeather(false);
                  setWeatherError("");
                  setResult(null);
                }}
                placeholder="Enter destination city"
                required
              />

              <label>First train number</label>
              <input
                type="text"
                value={train}
                onChange={(e) => setTrain(e.target.value)}
                placeholder="Example: 12805"
                required
              />

              <label>Scheduled arrival date and time</label>
              <input
                type="datetime-local"
                value={arrival}
                onChange={(e) => setArrival(e.target.value)}
                required
              />

              <label>
                Expected train delay (minutes, excluding fog)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={delay}
                onChange={(e) => setDelay(e.target.value)}
                required
              />

              <label>Connecting train departure date and time</label>
              <input
                type="datetime-local"
                value={departure}
                onChange={(e) => setDeparture(e.target.value)}
                required
              />

              <label>
                Required station transfer time (minutes)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={buffer}
                onChange={(e) => setBuffer(e.target.value)}
                required
              />

              <div className="fog-section">
                <span className="eyebrow">FOG DETECTION</span>
                <h3>Choose weather input</h3>

                <p className="weather-help">
                  Use a manual test setting or fetch current
                  model-based weather for the destination city.
                </p>

                <label>Manual fog condition</label>

                <select
                  value={manualFog}
                  onChange={(e) =>
                    handleManualFogChange(e.target.value)
                  }
                >
                  <option value="Clear">Clear</option>
                  <option value="Light fog">Light fog</option>
                  <option value="Dense fog">Dense fog</option>
                </select>

                <p className="weather-mode" aria-live="polite">
                  {useLiveWeather
                    ? "Live weather mode is active."
                    : `Manual fog mode is active: ${manualFog}.`}
                </p>

                <button
                  type="button"
                  className="secondary-button"
                  onClick={getLiveWeather}
                  disabled={weatherLoading}
                >
                  {weatherLoading
                    ? "Loading weather..."
                    : "Get Live Weather for Destination"}
                </button>

                {weatherError && (
                  <p className="weather-error" role="alert">
                    {weatherError}
                  </p>
                )}

                {weatherData && useLiveWeather && (
                  <div className="weather-card" aria-live="polite">
                    <h3>Weather for {weatherData.city}</h3>

                    <p>
                      <strong>Condition:</strong>{" "}
                      {weatherData.description}
                    </p>

                    <p>
                      <strong>Fog category:</strong>{" "}
                      {weatherData.fogLevel}
                    </p>

                    <p>
                      <strong>Visibility:</strong>{" "}
                      {Number.isFinite(weatherData.visibility)
                        ? `${(
                            weatherData.visibility / 1000
                          ).toFixed(2)} km`
                        : "Not provided"}
                    </p>

                    <p>
                      <strong>Temperature:</strong>{" "}
                      {weatherData.temperature} °C
                    </p>

                    <p>
                      <strong>Humidity:</strong>{" "}
                      {weatherData.humidity}%
                    </p>

                    <p>
                      <strong>Weather time:</strong>{" "}
                      {weatherData.time}
                    </p>

                    <p className="weather-help">
                      City-level model weather, not a sensor
                      reading at the railway platform.
                    </p>
                  </div>
                )}

                <p className="weather-help">
                  Demo delay assumptions: Clear +0 min,
                  Light fog +15 min, Dense fog +30 min.
                  These are test values, not measured train
                  delays or official railway predictions.
                </p>
              </div>

              <button type="submit">
                Check Connection Risk →
              </button>
            </form>

            {error && (
              <div className="result error-result" role="alert">
                <h3>Check your information</h3>
                <p>{error}</p>
              </div>
            )}

            {result && (
              <div
                className={`result ${
                  result.status === "HIGH RISK"
                    ? "high-risk-result"
                    : result.status === "WARNING"
                    ? "warning-result"
                    : "safe-result"
                }`}
                aria-live="polite"
              >
                <h3>Smart Connection Analysis</h3>
                <h2>{result.score}/100 Risk Score</h2>
                <h3>{result.status}</h3>

                <p>
                  Journey: {from} → {to}
                </p>

                <p>First Train Number: {train}</p>
                <p>Scheduled Arrival: {result.scheduledArrival}</p>
                <p>Base Expected Delay: {result.baseDelay} minutes</p>
                <p>Fog Condition: {result.fogLevel}</p>
                <p>
                  Demo Fog Delay Added: {result.fogDelayMinutes} minutes
                </p>
                <p>
                  Total Estimated Delay: {result.totalEstimatedDelay} minutes
                </p>
                <p>Predicted Arrival: {result.predictedArrival}</p>
                <p>
                  Connecting Train Departure: {result.connectingDeparture}
                </p>
                <p>
                  Available Transfer Time: {result.availableMinutes} minutes
                  ({result.durationLabel})
                </p>
                <p>
                  Required Transfer Buffer: {result.bufferMinutes} minutes
                </p>

                <p>
                  <strong>Weather input:</strong> {result.weatherSource}
                </p>

                <strong>
                  {result.status === "SAFE"
                    ? "Your connection has sufficient calculated transfer time."
                    : result.status === "WARNING"
                    ? "Your connection has limited transfer time. Stay alert."
                    : "Your predicted arrival is too late for the required transfer buffer. Check an alternative connection."}
                </strong>

                <p>
                  <small>
                    This is a rule-based demonstration using entered
                    delay and illustrative fog-delay assumptions.
                    It is not live railway delay information and
                    cannot guarantee a connection.
                  </small>
                </p>
              </div>
            )}
          </div>

          <div className="right-column">
            <div className="panel alternative-panel" id="train-search">
              <span className="eyebrow">LOKO RAIL SEARCH</span>
              <h2>Find Alternative Trains</h2>

              <p className="weather-help">
                Search direct trains between two selected Indian
                railway stations.
              </p>

              <form onSubmit={handleAlternativeSearch}>
                <label>From station</label>

                <input
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setFromStation(null);
                    setFromOptions([]);
                    setAlternativeTrains([]);
                  }}
                  placeholder="Type station name or code"
                  autoComplete="off"
                />

                <button
                  type="button"
                  className="suggestion-search"
                  onClick={() => handleStationSearch("from", from)}
                >
                  {stationLoading === "from"
                    ? "Searching..."
                    : "Find station"}
                </button>

                {fromOptions.length > 0 && (
                  <div className="station-options">
                    {fromOptions.map((s) => (
                      <button
                        type="button"
                        key={s.code}
                        onClick={() => chooseStation("from", s)}
                      >
                        {s.name} <b>{s.code}</b>
                      </button>
                    ))}
                  </div>
                )}

                {fromStation && (
                  <p className="selected-station">
                    Selected: {fromStation.name} ({fromStation.code})
                  </p>
                )}

                <label>To station</label>

                <input
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setToStation(null);
                    setToOptions([]);
                    setAlternativeTrains([]);
                  }}
                  placeholder="Type station name or code"
                  autoComplete="off"
                />

                <button
                  type="button"
                  className="suggestion-search"
                  onClick={() => handleStationSearch("to", to)}
                >
                  {stationLoading === "to"
                    ? "Searching..."
                    : "Find station"}
                </button>

                {toOptions.length > 0 && (
                  <div className="station-options">
                    {toOptions.map((s) => (
                      <button
                        type="button"
                        key={s.code}
                        onClick={() => chooseStation("to", s)}
                      >
                        {s.name} <b>{s.code}</b>
                      </button>
                    ))}
                  </div>
                )}

                {toStation && (
                  <p className="selected-station">
                    Selected: {toStation.name} ({toStation.code})
                  </p>
                )}

                <label>Journey date</label>

                <input
                  type="date"
                  value={journeyDate}
                  min={todayLocal()}
                  onChange={(e) => setJourneyDate(e.target.value)}
                  required
                />

                <button type="submit" disabled={routeLoading}>
                  {routeLoading
                    ? "Finding trains..."
                    : "Find Alternative Trains →"}
                </button>
              </form>

              {routeError && (
                <p className="weather-error" role="alert">
                  {routeError}
                </p>
              )}

              {routeMessage && (
                <p className="route-message">{routeMessage}</p>
              )}

              {alternativeTrains.length > 0 && (
                <div className="train-results" aria-live="polite">
                  <h3>
                    {alternativeTrains.length} direct train(s) found
                  </h3>

                  {alternativeTrains.map((item, index) => (
                    <div
                      className="train-result"
                      key={`${item.number || "train"}-${index}`}
                    >
                      <strong>
                        {item.name || "Train name unavailable"}
                      </strong>

                      <span>
                        Train no. {item.number || "Not provided"}
                      </span>
                    </div>
                  ))}

                  <p className="weather-help">
                    These are direct-train search results.
                    Check the official railway source for current
                    running status, timings and ticket availability.
                  </p>
                </div>
              )}
            </div>

            <div className="panel status-panel">
              <span className="eyebrow">JOURNEY OVERVIEW</span>
              <h2>Connection Status</h2>

              <div className="status-circle">
                {result
                  ? result.status === "SAFE"
                    ? "✓"
                    : "!"
                  : "?"}
              </div>

              <h3>{result ? result.status : "Awaiting Analysis"}</h3>

              <p>
                {result
                  ? `Your calculated transfer time is ${result.availableMinutes} minutes (${result.durationLabel}).`
                  : "Enter your train journey details to calculate connection risk."}
              </p>

              <div className="status-tag">DEMO MODEL</div>
            </div>

            <div className="panel tip-panel">
              <span className="eyebrow">TRAVEL TIP</span>
              <h3>Stay one step ahead.</h3>

              <p>
                Weather conditions alone cannot confirm train delays.
                Check official railway updates before making travel
                decisions.
              </p>

              <span>✦ FOG MODE</span>
            </div>
          </div>
        </section>

        <JourneyFeatures
          journeyData={{
            from,
            to,
            train,
            arrival,
            departure,
            delay,
            buffer,
          }}
          result={result}
        />

        <footer>
          <span>FOG MODE © 2026 | Never Miss Your Connection.</span>

          <span>
            Weather: Open-Meteo ·{" "}
            <a
              href="https://open-meteo.com/"
              target="_blank"
              rel="noreferrer"
            >
              Data and attribution
            </a>
          </span>
        </footer>
      </main>
    </div>
  );
}

export default App;