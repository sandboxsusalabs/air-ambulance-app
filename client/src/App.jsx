import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import api from "./services/api";
import EmergencyPage from "./pages/EmergencyPage";
import ConditionStep from "./pages/ConditionStep";
import HospitalsStepShell from "./pages/HospitalsStepShell";
import FlowStepIndicator from "./components/FlowStepIndicator";
import DriverDashboard from "./pages/DriverDashboard";
import OperatorDashboard from "./pages/OperatorDashboard";
import LiveTrackingPage from "./pages/LiveTrackingPage";
import MyBookingsPage from "./pages/MyBookingsPage";
import AdminDashboard from "./pages/AdminDashboard";
import HospitalReferrals from "./pages/HospitalReferrals";
import ReferralAdmin from "./pages/ReferralAdmin";
import AdminPricing from "./pages/AdminPricing";
import HospitalPortal from "./pages/HospitalPortal";
import AdminHospitals from "./pages/AdminHospitals";
import { AdminConsoleHome, AdminConsolePlaceholder } from "./pages/AdminConsole";
import AdminConsoleUsers from "./pages/AdminConsoleUsers";
import AdminConsolePartners from "./pages/AdminConsolePartners";
import AdminConsoleBSettings from "./pages/AdminConsoleBSettings";
import AdminConsoleAudit from "./pages/AdminConsoleAudit";
import AdminConsoleReports from "./pages/AdminConsoleReports";
import AdminConsent from "./pages/AdminConsent";
import PublicNoticePage from "./pages/PublicNoticePage";
import PrivacyCenter from "./pages/PrivacyCenter";
import AdminDataInventory from "./pages/AdminDataInventory";
import AdminRetention from "./pages/AdminRetention";
import AdminPrivacyRequests from "./pages/AdminPrivacyRequests";
import QuotePage from "./pages/QuotePage";
import AdminPickupChanges from "./pages/AdminPickupChanges";
import OperatorPositions from "./pages/OperatorPositions";
import OperatorDocuments from "./pages/OperatorDocuments";
import AdminAircraftPositions from "./pages/AdminAircraftPositions";
import AdminTrackingLinks from "./pages/AdminTrackingLinks";
import AdminPublicListings from "./pages/AdminPublicListings";
import AdminOperatorDocuments from "./pages/AdminOperatorDocuments";
import { RouteRobots } from "./public-pages/PublicSeo.jsx";
import content from "./public-pages/publicContent";
import "./public-pages/public-home-links.css";
import AdminFeasibility from "./pages/AdminFeasibility";
import OperatorFeasibility from "./pages/OperatorFeasibility";
import { useFlowStore } from "./state/flowStore";
import { useAuthStore } from "./state/authStore";
import ErrorBoundary from "./components/ErrorBoundary";
import NotificationsPage from "./pages/NotificationsPage";
import AdminNotifications from "./pages/AdminNotifications";
import "./pages/ConditionStep.css";
import "./auth.css";

const PublicAboutPage = lazy(() => import("./public-pages/AboutPage.jsx"));
const PublicServicesPage = lazy(() => import("./public-pages/ServicesPage.jsx"));
const PublicCoveragePage = lazy(() => import("./public-pages/CoveragePage.jsx"));
const PublicPartnersPage = lazy(() => import("./public-pages/PartnersPage.jsx"));

const routeFor = (role) =>
  ({ rider: "/", driver: "/driver", operator: "/operator", admin: "/admin", hospital: "/hospital" }[
    role
  ] || "/");
function returnRouteFor(role, returnTo) {
  if (returnTo === "/notifications") return returnTo;
  if (
    role === "rider" &&
    typeof returnTo === "string" &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//")
  )
    return returnTo;
  if (role === "driver" && returnTo === "/driver") return returnTo;
  if (role === "operator" && returnTo === "/operator") return returnTo;
  if (role === "admin" && returnTo === "/admin") return returnTo;
  if (role === "hospital" && returnTo === "/hospital") return returnTo;
  return routeFor(role);
}
function Flow() {
  const step = useFlowStore((state) => state.step);
  const goBack = useFlowStore((state) => state.goBack);
  if (step === "condition") return <ConditionStep />;
  if (step === "hospitals") return <HospitalsStepShell />;
  return (
    <div className="flow-journey-shell">
      <EmergencyPage />
      <div className="flow-journey-controls">
        <FlowStepIndicator active="journey" onBack={goBack} />
      </div>
    </div>
  );
}

function NativeBackButton() {
  const location = useLocation();
  const navigate = useNavigate();
  const [activeDuty, setActiveDuty] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const stateRef = useRef(null);
  useEffect(() => {
    stateRef.current = { activeDuty, confirmExit, location, navigate };
  }, [activeDuty, confirmExit, location, navigate]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: "#f8fbfd" }).catch(() => {});
    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    const handleNativeState = (event) =>
      setActiveDuty(Boolean(event.detail?.activeDuty));
    window.addEventListener("dispatch:native-exit-state", handleNativeState);
    let listener;
    let disposed = false;
    CapacitorApp.addListener("backButton", () => {
      const {
        activeDuty: dutyInProgress,
        confirmExit: exitDialogOpen,
        location: currentLocation,
        navigate: goTo,
      } = stateRef.current;
      if (exitDialogOpen) {
        setConfirmExit(false);
        return;
      }
      const flow = useFlowStore.getState();
      if (flow.nativeBackHandler?.()) return;

      const popupClose = document.querySelector(
        '.incoming-backdrop .incoming-close, .completion-modal-backdrop .completion-modal-close, .tracking-modal-backdrop .tracking-modal-close, .scheduled-cancel-overlay button[type="button"]',
      );
      if (popupClose) {
        popupClose.click();
        return;
      }

      if (
        window.history.state?.idx > 0 &&
        !["/", "/driver", "/operator", "/admin", "/hospital"].includes(
          currentLocation.pathname,
        )
      ) {
        goTo(-1);
        return;
      }
      if (currentLocation.pathname === "/" && flow.step !== "condition") {
        flow.goBack();
        return;
      }
      if (
        ["/driver", "/operator", "/admin", "/hospital", "/"].includes(
          currentLocation.pathname,
        )
      ) {
        if (dutyInProgress) setConfirmExit(true);
        else CapacitorApp.exitApp();
        return;
      }
      goTo("/", { replace: true });
    }).then((handle) => {
      if (disposed) handle.remove();
      else listener = handle;
    });
    return () => {
      disposed = true;
      window.removeEventListener(
        "dispatch:native-exit-state",
        handleNativeState,
      );
      listener?.remove();
    };
  }, []);

  return confirmExit ? (
    <div className="native-exit-backdrop" role="presentation">
      <section
        className="native-exit-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="native-exit-title"
      >
        <h2 id="native-exit-title">Duty in progress</h2>
        <p>
          You have an active duty. Exiting now may interrupt dispatch updates.
        </p>
        <div>
          <button type="button" onClick={() => setConfirmExit(false)}>
            Stay in app
          </button>
          <button type="button" onClick={() => CapacitorApp.exitApp()}>
            Exit app
          </button>
        </div>
      </section>
    </div>
  ) : null;
}

function Welcome() {
  const navigate = useNavigate();
  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand">
          AIRCARE <span>DISPATCH</span>
        </div>
        <p className="auth-kicker">MEDICAL TRANSPORT, COORDINATED</p>
        <h1>Continue as</h1>
        <p className="auth-copy">
          Choose how you’ll use AirCare. Riders can explore the service before
          signing in.
        </p>
        <div className="role-options">
          <button
            onClick={() => navigate("/login", { state: { role: "rider" } })}
          >
            <b>Rider</b>
            <small>Plan and request a medical journey</small>
          </button>
          <button
            onClick={() => navigate("/login", { state: { role: "driver" } })}
          >
            <b>Driver</b>
            <small>Manage ground ambulance duties</small>
          </button>
          <button
            onClick={() => navigate("/login", { state: { role: "operator" } })}
          >
            <b>Air Operator</b>
            <small>Coordinate aircraft and flight crews</small>
          </button>
          <button onClick={() => navigate("/login", { state: { role: "hospital" } })}>
            <b>Continue as Hospital</b>
            <small>Manage your profile and receiving availability</small>
          </button>
        </div>
        <button className="guest-button" onClick={() => navigate("/browse")}>
          Browse as a rider
        </button>
        <p className="auth-admin-link">
          Administrator?{" "}
          <Link to="/login" state={{ role: "admin" }}>
            Sign in here
          </Link>
        </p>
        <nav className="public-home-links" aria-label={content.shared.explore}>
          {content.navigation.map((item) => <Link key={item.href} to={item.href}>{item.label}</Link>)}
        </nav>
      </section>
    </main>
  );
}

function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const [role, setRole] = useState(location.state?.role || "rider");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsOperatorSetup, setNeedsOperatorSetup] = useState(false);
  const [airports, setAirports] = useState([]);
  const [companyName, setCompanyName] = useState("");
  const [baseAirportId, setBaseAirportId] = useState("");
  useEffect(() => {
    api
      .get("/airports")
      .then(({ data }) => setAirports(data.airports || []))
      .catch(() => setAirports([]));
  }, []);
  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!otpSent) {
        const { data } = await api.post("/auth/request-otp", { phone, role });
        setNeedsOperatorSetup(Boolean(data.needsOperatorSetup));
        setOtpSent(true);
      } else {
        const { data } = await api.post("/auth/verify-otp", {
          phone,
          otp,
          name,
          role,
          ...(role === "operator" && needsOperatorSetup
            ? { companyName, baseAirportId }
            : {}),
        });
        useAuthStore.getState().setAuth(data.token, data.user);
        navigate(returnRouteFor(data.user.role, location.state?.returnTo), {
          replace: true,
        });
      }
    } catch (requestError) {
      setError(
        requestError.userMessage ||
          requestError.response?.data?.message ||
          "Could not sign in. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="auth-shell">
      <section className="auth-card login-card">
        <Link className="auth-back" to="/">
          ← Choose a role
        </Link>
        <div className="auth-brand">
          AIRCARE <span>DISPATCH</span>
        </div>
        <p className="auth-kicker">SECURE DEMO ACCESS</p>
        <h1>{otpSent ? "Enter your code" : "Sign in or create an account"}</h1>
        <p className="auth-copy">
          {otpSent
            ? "Enter the one-time code to continue."
            : "Enter your phone number. New number? We will create your account."}{" "}
          Demo code: <b>123456</b>.
        </p>
        <form className="auth-form" onSubmit={submit}>
          <label>
            Continue as
            <select
              value={role}
              onChange={(event) => setRole(event.target.value)}
              disabled={otpSent}
            >
              <option value="rider">Rider</option>
              <option value="driver">Driver</option>
              <option value="operator">Air Operator</option>
              <option value="hospital">Hospital</option>
              <option value="admin">Administrator</option>
            </select>
          </label>
          <label>
            Phone number
            <input
              autoComplete="tel"
              inputMode="tel"
              required
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="e.g. 9000000001"
              disabled={otpSent}
            />
          </label>
          {otpSent && (
            <>
              <label>
                Your name (optional)
                <input
                  autoComplete="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Name"
                />
              </label>
              {role === "operator" && needsOperatorSetup && (
                <>
                  <label>
                    Company name
                    <input
                      required
                      maxLength={120}
                      value={companyName}
                      onChange={(event) => setCompanyName(event.target.value)}
                      placeholder="Your air ambulance company"
                    />
                  </label>
                  <label>
                    Base airport
                    <select
                      required
                      value={baseAirportId}
                      onChange={(event) => setBaseAirportId(event.target.value)}
                    >
                      <option value="">Choose your base airport</option>
                      {airports.map((airport) => (
                        <option key={airport._id} value={airport._id}>
                          {airport.city} - {airport.name} ({airport.code})
                        </option>
                      ))}
                    </select>
                  </label>
                  <small className="auth-signup-hint">
                    Your company profile includes two starter aircraft and two
                    pilots.
                  </small>
                </>
              )}
              <label>
                One-time code
                <input
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(event) => setOtp(event.target.value)}
                  placeholder="123456"
                />
              </label>
            </>
          )}
          <aside className="auth-demo-hint">
            <b>Demo accounts | OTP 123456</b>
            <span>Rider 9000000001 | Driver 9000000002</span>
            <span>Air Operator 9000000003 | Admin 9000000004 | Hospital 9000000005</span>
          </aside>
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <button className="auth-submit" disabled={busy}>
            {busy
              ? "Please wait…"
              : otpSent
              ? "Verify and continue"
              : "Send one-time code"}
          </button>
        </form>
      </section>
    </main>
  );
}

function ProtectedRole({ role, children }) {
  const location = useLocation();
  const token = useAuthStore((state) => state.token);
  const userRole = useAuthStore((state) => state.user?.role);
  if (!token)
    return (
      <Navigate
        to="/login"
        replace
        state={{ role, returnTo: location.pathname }}
      />
    );
  if (userRole !== role) return <Navigate to={routeFor(userRole)} replace />;
  return children;
}

function SignedIn({ children }) {
  const location = useLocation();
  const token = useAuthStore((state) => state.token);
  if (!token) return <Navigate to="/login" replace state={{ role: "rider", returnTo: location.pathname }} />;
  return children;
}

function AuthRedirectHandler() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    const handleExpired = () => {
      if (location.pathname === "/login") return;
      const role = location.pathname.startsWith("/driver")
        ? "driver"
        : location.pathname.startsWith("/operator")
        ? "operator"
        : location.pathname.startsWith("/admin")
        ? "admin"
        : location.pathname.startsWith("/hospital")
        ? "hospital"
        : "rider";
      navigate("/login", {
        replace: true,
        state: { role, returnTo: location.pathname },
      });
    };
    window.addEventListener("dispatch:auth-expired", handleExpired);
    return () =>
      window.removeEventListener("dispatch:auth-expired", handleExpired);
  }, [location.pathname, navigate]);
  return null;
}

export default function App() {
  const token = useAuthStore((state) => state.token);
  const role = useAuthStore((state) => state.user?.role);
  return (
    <>
      <NativeBackButton />
      <AuthRedirectHandler />
      <RouteRobots />
      <Routes>
        <Route path="/about" element={<Suspense fallback={<main className="public-page-loading"><p>{content.shared.pageLoading}</p></main>}><PublicAboutPage /></Suspense>} />
        <Route path="/services" element={<Suspense fallback={<main className="public-page-loading"><p>{content.shared.pageLoading}</p></main>}><PublicServicesPage /></Suspense>} />
        <Route path="/coverage" element={<Suspense fallback={<main className="public-page-loading"><p>{content.shared.pageLoading}</p></main>}><PublicCoveragePage /></Suspense>} />
        <Route path="/partners" element={<Suspense fallback={<main className="public-page-loading"><p>{content.shared.pageLoading}</p></main>}><PublicPartnersPage /></Suspense>} />
        <Route path="/notifications" element={<SignedIn><NotificationsPage /></SignedIn>} />
        <Route path="/admin/console/notifications" element={<ProtectedRole role="admin"><AdminNotifications /></ProtectedRole>} />
        <Route
          path="/"
          element={
            token ? (
              role && role !== "rider" ? (
                <Navigate to={routeFor(role)} replace />
              ) : (
                <Flow />
              )
            ) : (
              <Welcome />
            )
          }
        />
        <Route path="/browse" element={<Flow />} />
        <Route path="/login" element={<Login />} />
        <Route
          path="/my-bookings"
          element={
            <ProtectedRole role="rider">
              <MyBookingsPage />
            </ProtectedRole>
          }
        />
        <Route
          path="/quote/:id"
          element={
            <ProtectedRole role="rider">
              <QuotePage />
            </ProtectedRole>
          }
        />
        <Route
          path="/track/:bookingId"
          element={
            <ProtectedRole role="rider">
              <ErrorBoundary>
                <LiveTrackingPage />
              </ErrorBoundary>
            </ProtectedRole>
          }
        />
        <Route
          path="/driver"
          element={
            <ProtectedRole role="driver">
              <ErrorBoundary>
                <DriverDashboard />
              </ErrorBoundary>
            </ProtectedRole>
          }
        />
        <Route
          path="/operator"
          element={
            <ProtectedRole role="operator">
              <ErrorBoundary>
                <OperatorDashboard />
              </ErrorBoundary>
            </ProtectedRole>
          }
        />
        <Route path="/operator/positions" element={<ProtectedRole role="operator"><OperatorPositions /></ProtectedRole>} />
        <Route path="/operator/documents" element={<ProtectedRole role="operator"><OperatorDocuments /></ProtectedRole>} />
        <Route path="/operator/feasibility/:bookingId" element={<ProtectedRole role="operator"><OperatorFeasibility /></ProtectedRole>} />
        <Route
          path="/hospital"
          element={<ProtectedRole role="hospital"><ErrorBoundary><HospitalPortal /></ErrorBoundary></ProtectedRole>}
        />
        <Route path="/hospital/referrals" element={<ProtectedRole role="hospital"><HospitalReferrals /></ProtectedRole>} />
        <Route path="/hospital/referrals/:id" element={<ProtectedRole role="hospital"><HospitalReferrals /></ProtectedRole>} />
        <Route path="/admin/referrals" element={<ProtectedRole role="admin"><ReferralAdmin /></ProtectedRole>} />
        <Route path="/admin/console" element={<ProtectedRole role="admin"><AdminConsoleHome /></ProtectedRole>} />
        <Route path="/admin/console/pickup-changes" element={<ProtectedRole role="admin"><AdminPickupChanges /></ProtectedRole>} />
        <Route path="/admin/console/aircraft-positions" element={<ProtectedRole role="admin"><AdminAircraftPositions /></ProtectedRole>} />
        <Route path="/admin/console/tracking-links" element={<ProtectedRole role="admin"><AdminTrackingLinks /></ProtectedRole>} />
        <Route path="/admin/console/documents" element={<ProtectedRole role="admin"><AdminOperatorDocuments /></ProtectedRole>} />
        <Route path="/admin/console/feasibility" element={<ProtectedRole role="admin"><AdminFeasibility /></ProtectedRole>} />
        <Route path="/admin/console/users" element={<ProtectedRole role="admin"><AdminConsoleUsers /></ProtectedRole>} />
        <Route path="/admin/console/partners" element={<ProtectedRole role="admin"><AdminConsolePartners /></ProtectedRole>} />
        <Route path="/admin/console/public-listing" element={<ProtectedRole role="admin"><AdminPublicListings /></ProtectedRole>} />
        <Route path="/admin/console/settings" element={<ProtectedRole role="admin"><AdminConsoleBSettings /></ProtectedRole>} />
        <Route path="/admin/console/audit" element={<ProtectedRole role="admin"><AdminConsoleAudit /></ProtectedRole>} />
        <Route path="/admin/console/reports" element={<ProtectedRole role="admin"><AdminConsoleReports /></ProtectedRole>} />
        <Route path="/admin/console/consent" element={<ProtectedRole role="admin"><AdminConsent /></ProtectedRole>} />
        <Route path="/admin/console/data-inventory" element={<ProtectedRole role="admin"><AdminDataInventory /></ProtectedRole>} />
        <Route path="/admin/console/retention" element={<ProtectedRole role="admin"><AdminRetention /></ProtectedRole>} />
        <Route path="/admin/console/privacy-requests" element={<ProtectedRole role="admin"><AdminPrivacyRequests /></ProtectedRole>} />
        <Route path="/privacy-center" element={<ProtectedRole role="rider"><PrivacyCenter /></ProtectedRole>} />
        <Route path="/privacy" element={<PublicNoticePage />} />
        <Route path="/terms" element={<PublicNoticePage />} />
        <Route path="/disclaimer" element={<PublicNoticePage />} />
        <Route path="/admin/console/:section" element={<ProtectedRole role="admin"><AdminConsolePlaceholder /></ProtectedRole>} />
        <Route
          path="/admin/hospitals"
          element={<ProtectedRole role="admin"><AdminHospitals /></ProtectedRole>}
        />
        <Route
          path="/admin/pricing"
          element={
            <ProtectedRole role="admin">
              <AdminPricing />
            </ProtectedRole>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRole role="admin">
              <ErrorBoundary>
                <AdminDashboard />
              </ErrorBoundary>
            </ProtectedRole>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
