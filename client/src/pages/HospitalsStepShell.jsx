import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Marker, Popup, useMap } from "react-map-gl/maplibre";
import AppMap from "../components/AppMap";
import { toMapCoordinate, fitToCoords } from "../components/mapUtils";
import {
  ArrowRight,
  BedDouble,
  Check,
  ChevronRight,
  Cross,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Star,
} from "lucide-react";
import { searchHospitals } from "../services/hospitalService";
import { mapConditionToSpecialities } from "../data/conditionSpecialities";
import { useFlowStore } from "../state/flowStore";
import FlowStepIndicator from "../components/FlowStepIndicator";
import "./HospitalsStep.css";
import "./HospitalsMap.css";

const sortOptions = [
  { id: "best", label: "Best match" },
  { id: "nearest", label: "Nearest" },
  { id: "cost", label: "Lowest cost" },
  { id: "rating", label: "Top rated" },
];

const HospitalRankMarker = memo(function HospitalRankMarker({
  hospital,
  rank,
  active,
  onMarkerClick,
}) {
  return (
    <Marker
      longitude={hospital.lng}
      latitude={hospital.lat}
      anchor="bottom"
      onClick={(event) => {
        event.originalEvent.stopPropagation();
        onMarkerClick(hospital._id);
      }}
    >
      <span className={`hospital-rank-marker${active ? " active" : ""}`}>
        <b>{rank}</b>
      </span>
    </Marker>
  );
});

function formatMoney(value) {
  return `₹${Math.round(value || 0).toLocaleString("en-IN")}`;
}

function formatDuration(minutes) {
  if (!Number.isFinite(minutes)) return "—";
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

function ResultsMap({ hospitals, pickup, activeId, onMarkerClick }) {
  const { current: map } = useMap();
  const activeHospital = hospitals.find(
    (hospital) => hospital._id === activeId,
  );
  const [pickupPopup, setPickupPopup] = useState(false);
  const pickupLat = pickup?.lat;
  const pickupLng = pickup?.lng;
  useEffect(() => {
    const points = [pickup, ...hospitals]
      .filter(
        (point) =>
          point && Number.isFinite(point.lat) && Number.isFinite(point.lng),
      )
      .map(toMapCoordinate);
    if (points.length > 1)
      fitToCoords(map, points, 30, { maxZoom: 7, duration: 0 });
    else if (points.length === 1) map.jumpTo({ center: points[0], zoom: 7 });
  }, [map, hospitals, pickup, pickupLat, pickupLng]);
  return (
    <>
      {hospitals.map((hospital, index) => (
        <HospitalRankMarker
          key={hospital._id}
          hospital={hospital}
          rank={index + 1}
          active={activeId === hospital._id}
          onMarkerClick={onMarkerClick}
        />
      ))}
      {activeHospital && (
        <Popup
          longitude={activeHospital.lng}
          latitude={activeHospital.lat}
          closeButton={false}
          closeOnClick={false}
          maxWidth="min(280px, calc(100vw - 32px))"
          offset={28}
        >
          <b>{activeHospital.name}</b>
          <br />
          {activeHospital.city} · {activeHospital.distanceKm} km away
        </Popup>
      )}
      {pickup && Number.isFinite(pickup.lat) && Number.isFinite(pickup.lng) && (
        <Marker
          longitude={pickup.lng}
          latitude={pickup.lat}
          anchor="center"
          onClick={(event) => {
            event.originalEvent.stopPropagation();
            setPickupPopup(true);
          }}
        >
          <span className="hospital-pickup-dot" />
        </Marker>
      )}
      {pickupPopup && pickup && (
        <Popup
          longitude={pickup.lng}
          latitude={pickup.lat}
          closeOnClick={false}
          maxWidth="min(280px, calc(100vw - 32px))"
          onClose={() => setPickupPopup(false)}
        >
          <b>Pickup</b>
          <br />
          {pickup.label || "Patient location"}
        </Popup>
      )}
    </>
  );
}
function HospitalCard({
  hospital,
  rank,
  bestMatch,
  active,
  cardRef,
  onHover,
  onSelect,
}) {
  const range = hospital.treatmentCostRange || { min: 0, max: 0 };
  const air = hospital.estimatedAirAmbulance;
  return (
    <article
      ref={cardRef}
      className={`best-hospital-card ${active ? "active" : ""}`}
      onMouseEnter={onHover}
      onFocus={onHover}
    >
      <div className="best-hospital-card-top">
        <div className="best-hospital-image-wrap">
          {hospital.image ? (
            <img src={hospital.image} alt="" loading="lazy" />
          ) : (
            <span>
              <Cross size={24} />
            </span>
          )}
          <i>{rank}</i>
        </div>
        <div className="best-hospital-main">
          <div className="best-hospital-title-row">
            <h2>{hospital.name}</h2>
            {bestMatch && (
              <span className="best-match-badge">
                <Check size={11} /> Best match
              </span>
            )}
          </div>
          <div className="best-hospital-rating">
            <span className="best-hospital-stars">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  size={9}
                  fill={
                    star <= Math.round(hospital.rating || 0)
                      ? "currentColor"
                      : "none"
                  }
                />
              ))}
            </span>
            <b>{Number(hospital.rating || 0).toFixed(1)}</b>
            <span>·</span>
            <span>{hospital.speciality || "Multispeciality"}</span>
          </div>
          <div className="best-hospital-location">
            <MapPin size={13} />
            <span>{hospital.distanceKm} km</span>
            <i />
            {hospital.city}
          </div>
        </div>
        <ChevronRight className="best-hospital-chevron" size={17} />
      </div>
      <div className="best-hospital-cost-row">
        <div>
          <small>ESTIMATED TREATMENT COST</small>
          <b>
            {formatMoney(range.min)} – {formatMoney(range.max)}
          </b>
        </div>
        <div className="best-hospital-air">
          <small>EST. AIR TRANSFER</small>
          <b>
            {air
              ? `${formatDuration(air.timeMinutes)} · ${formatMoney(air.cost)}`
              : "Estimate unavailable"}
          </b>
        </div>
      </div>
      <div className="best-hospital-meta-row">
        <span>
          <BedDouble size={14} />{" "}
          {Number(hospital.beds || 0).toLocaleString("en-IN")} beds
        </span>
        <span>
          <ShieldCheck size={14} />{" "}
          {hospital.accreditation?.length
            ? hospital.accreditation.join(" · ")
            : "Accreditation not listed"}
        </span>
      </div>
      <div className="best-hospital-bottom">
        <span className="best-hospital-address">
          {hospital.address || hospital.city}
        </span>
        {hospital.phone && (
          <a
            href={`tel:${hospital.phone.replace(/[^+\d]/g, "")}`}
            onClick={(event) => event.stopPropagation()}
            aria-label={`Call ${hospital.name}`}
          >
            <Phone size={14} /> Call
          </a>
        )}
        <button type="button" onClick={() => onSelect(hospital)}>
          Choose this hospital <ArrowRight size={15} />
        </button>
      </div>
    </article>
  );
}

function HospitalSkeleton() {
  return (
    <div className="best-hospital-skeleton">
      <i className="skeleton-image" />
      <div>
        <i className="skeleton-line long" />
        <i className="skeleton-line medium" />
        <i className="skeleton-line short" />
      </div>
      <i className="skeleton-block" />
      <i className="skeleton-button" />
    </div>
  );
}

export default function HospitalsStepShell() {
  const condition = useFlowStore((state) => state.condition);
  const pickupLocation = useFlowStore((state) => state.pickupLocation);
  const setSelectedHospital = useFlowStore(
    (state) => state.setSelectedHospital,
  );
  const setStep = useFlowStore((state) => state.setStep);
  const specialities = useMemo(
    () => mapConditionToSpecialities(condition),
    [condition],
  );
  const [hospitals, setHospitals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sortBy, setSortBy] = useState("best");
  const [activeId, setActiveId] = useState("");
  const [retryKey, setRetryKey] = useState(0);
  const cardRefs = useRef(new Map());
  const listRef = useRef(null);
  const patientPoint =
    pickupLocation &&
    Number.isFinite(pickupLocation.lat) &&
    Number.isFinite(pickupLocation.lng)
      ? pickupLocation
      : null;
  const searchReady = Boolean(patientPoint && specialities.length);

  useEffect(() => {
    if (!searchReady) return undefined;
    let active = true;
    searchHospitals({
      speciality: specialities.join(","),
      treatment: condition,
      lat: patientPoint.lat,
      lng: patientPoint.lng,
    })
      .then((results) => {
        if (!active) return;
        setHospitals(results.slice(0, 10));
        setActiveId(results[0]?._id || "");
        setError("");
      })
      .catch((requestError) => {
        if (active)
          setError(
            requestError.userMessage ||
              "Hospital search is unavailable. Please try again.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    condition,
    patientPoint?.lat,
    patientPoint?.lng,
    retryKey,
    specialities,
    patientPoint,
    searchReady,
  ]);

  const sortedHospitals = useMemo(() => {
    const items = [...hospitals];
    if (sortBy === "nearest")
      return items.sort((a, b) => a.distanceKm - b.distanceKm);
    if (sortBy === "cost")
      return items.sort(
        (a, b) => a.treatmentCostRange.min - b.treatmentCostRange.min,
      );
    if (sortBy === "rating")
      return items.sort(
        (a, b) => b.rating - a.rating || a.distanceKm - b.distanceKm,
      );
    return items.sort((a, b) => b.matchScore - a.matchScore);
  }, [hospitals, sortBy]);
  const bestMatchId = useMemo(
    () => [...hospitals].sort((a, b) => b.matchScore - a.matchScore)[0]?._id,
    [hospitals],
  );

  const chooseHospital = (hospital) => {
    setSelectedHospital({
      ...hospital,
      displayName: hospital.name,
      source: "seeded-hospital",
    });
    setStep("journey");
  };
  const focusHospital = useCallback((id) => {
    setActiveId(id);
    cardRefs.current
      .get(id)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, []);
  const retry = () => {
    setLoading(true);
    setError("");
    setRetryKey((value) => value + 1);
  };

  return (
    <main className="hospitals-step-screen">
      <header className="hospitals-step-header">
        <FlowStepIndicator active="hospitals" />
        <div className="hospitals-summary-chip">
          <span>
            <MapPin size={14} />
          </span>
          <b>{condition || "Care needed"}</b>
          <i />{" "}
          <small>from {pickupLocation?.label || "selected location"}</small>
          <button type="button" onClick={() => setStep("condition")}>
            Edit
          </button>
        </div>
        <div className="hospitals-heading-row">
          <div>
            <span>STEP 2 · BEST HOSPITALS</span>
            <h1>Choose the right care team</h1>
          </div>
          <small>
            {searchReady && loading
              ? "Finding matches…"
              : `${hospitals.length} matched hospitals`}
          </small>
        </div>
      </header>
      <div className="hospitals-results-layout">
        <section
          className="hospitals-list-panel"
          ref={listRef}
          aria-label="Hospital results"
        >
          <div
            className="hospitals-sort-tabs"
            role="tablist"
            aria-label="Sort hospitals"
          >
            {sortOptions.map((option) => (
              <button
                role="tab"
                aria-selected={sortBy === option.id}
                type="button"
                key={option.id}
                className={sortBy === option.id ? "active" : ""}
                onClick={() => setSortBy(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
          {searchReady && loading ? (
            <div className="hospitals-card-list">
              {[0, 1, 2, 3].map((item) => (
                <HospitalSkeleton key={item} />
              ))}
            </div>
          ) : error ? (
            <div className="hospitals-state-card error">
              <span>
                <RefreshCw size={20} />
              </span>
              <h2>Couldn’t load hospitals</h2>
              <p>{error}</p>
              <button type="button" onClick={retry}>
                Try again
              </button>
            </div>
          ) : !sortedHospitals.length ? (
            <div className="hospitals-state-card">
              <span>
                <MapPin size={20} />
              </span>
              <h2>No hospitals found for this treatment</h2>
              <p>
                Try editing the care need or pickup location and search again.
              </p>
              <button type="button" onClick={() => setStep("condition")}>
                Edit search
              </button>
            </div>
          ) : (
            <div className="hospitals-card-list">
              {sortedHospitals.map((hospital, index) => (
                <HospitalCard
                  key={hospital._id}
                  hospital={hospital}
                  rank={index + 1}
                  bestMatch={hospital._id === bestMatchId}
                  active={activeId === hospital._id}
                  cardRef={(node) => {
                    if (node) cardRefs.current.set(hospital._id, node);
                    else cardRefs.current.delete(hospital._id);
                  }}
                  onHover={() => setActiveId(hospital._id)}
                  onSelect={chooseHospital}
                />
              ))}
            </div>
          )}
        </section>
        <section
          className="hospitals-map-panel"
          aria-label="Hospital locations on map"
        >
          <AppMap
            initialViewState={{
              longitude: patientPoint?.lng ?? 78.9629,
              latitude: patientPoint?.lat ?? 22.5937,
              zoom: 5,
            }}
            className="hospitals-results-map"
            scrollZoom
          >
            {searchReady && !loading && !error && (
              <ResultsMap
                hospitals={sortedHospitals}
                pickup={patientPoint}
                activeId={activeId}
                onMarkerClick={focusHospital}
              />
            )}
          </AppMap>
          <div className="hospitals-map-caption">
            <MapPin size={14} /> Ranked hospital locations <span>·</span> pickup
            point shown in blue
          </div>
        </section>
      </div>
    </main>
  );
}
