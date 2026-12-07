const isRenderHost = typeof window !== "undefined" && window.location.hostname.includes("onrender.com");
const DEFAULT_URL = isRenderHost ? "https://hostel-backend-cveq.onrender.com" : "http://localhost:4000";
const BASE_URL = (import.meta.env.VITE_API_URL || DEFAULT_URL).replace(/\/$/, "");
let refreshPromise = null;

async function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const sessionId = localStorage.getItem('sessionId');
      if (!sessionId) throw new Error('Session identifier missing');
      const response = await fetch(`${BASE_URL}/api/auth/refresh`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'x-session-id': sessionId },
        body: '{}',
      });
      if (!response.ok) throw new Error('Session refresh failed');
      return response.json();
    })().finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
}

export async function apiFetch(
  endpoint,
  options = {},
  retried = false
) {
  // Role is non-sensitive display data stored in localStorage for routing.
  // Tokens are in HttpOnly cookies and are sent automatically by the browser
  // via credentials: "include" — we never read or forward them from JavaScript.
  let role = "";
  try {
    const userStr = localStorage.getItem("user");
    if (userStr) {
      const user = JSON.parse(userStr);
      role = user.role || "";
    }
  } catch (e) {
    // Ignore parse errors
  }

  const response = await fetch(
    `${BASE_URL}${endpoint}`,
    {
      ...options,
      credentials: "include", // sends HttpOnly cookies automatically
      headers: {
        "Content-Type": "application/json",
        role: role || "",
        ...(options.headers || {}),
      },
    }
  );

  const text =
    await response.text();

  let data = {};

  try {
    data = text
      ? JSON.parse(text)
      : {};
  } catch {
    throw new Error(
      "Invalid server response"
    );
  }

  /* ================= AUTO LOGOUT on expired session ================= */
  const isAuthEndpoint =
    endpoint.startsWith("/api/auth/") ||
    endpoint.includes("/login") ||
    endpoint.includes("/send-otp") ||
    endpoint.includes("/verify");

  if (!response.ok) {
    if (response.status === 401 && !isAuthEndpoint && !retried) {
      try {
        await refreshSession();
        return apiFetch(endpoint, options, true);
      } catch (_) {
        localStorage.removeItem('user');
        localStorage.removeItem('role');
        localStorage.removeItem('sessionId');
        if (window.location.pathname !== "/login" && window.location.pathname !== "/signup") {
          window.location.href = '/login';
        }
        throw new Error('Session expired');
      }
    }
    const isSessionExpired = response.status === 401;

    if (!isAuthEndpoint && isSessionExpired) {
      localStorage.removeItem('user');
      localStorage.removeItem('role');
      localStorage.removeItem('sessionId');
      if (window.location.pathname !== "/login" && window.location.pathname !== "/signup") {
        window.location.href = "/login";
      }
      throw new Error("Your session has expired. Redirecting to login...");
    }

    const err = new Error(
      data.message ||
      data.error ||
      "Request failed"
    );
    err.data = data;
    err.status = response.status;
    throw err;
  }

  return data;
}
