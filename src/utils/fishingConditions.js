// Client-side calls to Open-Meteo (no API key, CORS-friendly) so the Home page can show
// "should I go fish today" conditions for an angler's own home water without any backend.
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

// home_water is freeform text ("Raritan Bay", "the pond behind my house"), so this can and
// does come back empty for plenty of profiles — callers treat null as "nothing to show",
// not an error.
export async function geocodePlace(query) {
  const trimmed = query?.trim();
  if (!trimmed) return null;
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(trimmed)}&count=1&language=en&format=json`;
  const response = await fetch(url);
  if (!response.ok) return null;
  const data = await response.json();
  const match = data?.results?.[0];
  if (!match) return null;
  return { latitude: match.latitude, longitude: match.longitude, label: [match.name, match.admin1].filter(Boolean).join(', ') };
}

export async function fetchConditions(latitude, longitude) {
  const url = `${FORECAST_URL}?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,wind_speed_10m,wind_direction_10m,cloud_cover,weather_code&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto`;
  const response = await fetch(url);
  if (!response.ok) return null;
  const data = await response.json();
  const current = data?.current;
  if (!current) return null;
  return {
    temperatureF: Math.round(current.temperature_2m),
    windMph: Math.round(current.wind_speed_10m),
    windDirection: current.wind_direction_10m,
    cloudCoverPct: Math.round(current.cloud_cover),
    weatherCode: current.weather_code,
  };
}

// WMO weather codes (what Open-Meteo's "weather_code" field returns) collapsed to the short
// labels an angler actually wants, not the meteorologist's grid.
const SKY_LABELS = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Foggy', 48: 'Foggy',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorms', 96: 'Thunderstorms', 99: 'Thunderstorms',
};
export function skyLabel(code) {
  return SKY_LABELS[code] || 'Mixed conditions';
}

const COMPASS_POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compassDirection(degrees) {
  if (degrees === null || degrees === undefined) return '';
  return COMPASS_POINTS[Math.round(degrees / 22.5) % 16];
}
