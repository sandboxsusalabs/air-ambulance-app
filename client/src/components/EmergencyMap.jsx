import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Layer, Marker, Popup, Source, useMap } from "react-map-gl/maplibre";
import { Ambulance, Plane } from "lucide-react";
import AppMap from "./AppMap";
import {
  toMapCoordinate,
  toLngLatSmart,
  isValidLngLat,
  fitToCoords,
  warnIfOutsideIndia,
  bearing,
} from "./mapUtils";

const india = { longitude: 78.9629, latitude: 22.5937 };
const PREVIEW_MS = 13000;
const HANDOVER_PAUSE_MS = 400;
const routeGeoJSON = (stages) => ({
  type: "FeatureCollection",
  features: stages.flatMap((stage, index) => {
    if (!stage.geometry?.length)
      console.warn(`Journey leg ${index + 1} has no coordinates`);
    if (stage.geometry?.length < 2) return [];
    return [
      {
        type: "Feature",
        properties: {
          index,
          color: stage.color || (stage.type === "air" ? "#8057c3" : "#2789cb"),
          air: stage.type === "air",
        },
        geometry: {
          type: "LineString",
          coordinates: stage.geometry.map(toLngLatSmart),
        },
      },
    ];
  }),
});

function MapViewport({
  origin,
  stages,
  highlightedLeg,
  panelSnap,
  fleetDrawerOpen,
}) {
  const { current: map } = useMap();
  const routePoints = useMemo(
    () =>
      highlightedLeg === null
        ? stages.flatMap((stage) => stage.geometry || [])
        : stages[highlightedLeg]?.geometry || [],
    [stages, highlightedLeg],
  );
  useEffect(() => {
    map.resize();
    if (routePoints.length > 1) {
      const mobile = window.innerWidth <= 1023;
      const height = Math.round(
        window.visualViewport?.height ||
          document.documentElement.clientHeight ||
          window.innerHeight,
      );
      const snap = fleetDrawerOpen
        ? 0.85
        : { peek: 0.28, half: 0.55, full: 0.9 }[panelSnap] || 0.55;
      const bottom = fleetDrawerOpen
        ? Math.min(Math.round(height * snap), 780)
        : Math.round(height * snap);
      const top = Math.min(170, Math.max(0, height - bottom - 48));
      const coords = routePoints.map(toLngLatSmart).filter(isValidLngLat);
      warnIfOutsideIndia(coords, "journey");
      fitToCoords(
        map,
        coords,
        mobile
          ? { top, bottom, left: 16, right: 16 }
          : {
              top: 95,
              bottom: 35,
              left: 440,
              right: fleetDrawerOpen ? 390 : 35,
            },
        { maxZoom: 11 },
      );
    } else if (
      origin &&
      Number.isFinite(origin.lat) &&
      Number.isFinite(origin.lng)
    )
      map.flyTo({ center: toMapCoordinate(origin), zoom: 11, duration: 800 });
  }, [map, origin, routePoints, panelSnap, fleetDrawerOpen]);
  return null;
}

const AirportMarker = memo(function AirportMarker({
  airport,
  routeLabel,
  onSelect,
}) {
  const available = airport.summary?.available || 0;
  const tone = available >= 6 ? "many" : available > 0 ? "few" : "none";
  return (
    <Marker
      longitude={airport.lng}
      latitude={airport.lat}
      anchor="center"
      onClick={(event) => {
        event.originalEvent.stopPropagation();
        onSelect?.(airport);
      }}
    >
      <span
        className={`fleet-map-marker ${tone}`}
        title={`${airport.name} · ${available} available`}
      >
        <i>✈</i>
        <b>{available}</b>
        <small>{routeLabel || airport.code}</small>
      </span>
    </Marker>
  );
});

function AnimatedVehicle({ stages, running, previewSpeed, onComplete }) {
  const { current: map } = useMap();
  const speedRef = useRef(previewSpeed);
  const legs = useMemo(
    () => stages.map((stage) => {
      const coordinates = (stage.geometry || []).map(toLngLatSmart);
      const cumulative = [0];
      for (let i = 1; i < coordinates.length; i += 1) {
        const [lngA, latA] = coordinates[i - 1];
        const [lngB, latB] = coordinates[i];
        const scale = Math.cos((((latA + latB) / 2) * Math.PI) / 180);
        cumulative.push(cumulative[i - 1] + Math.hypot((lngB - lngA) * scale, latB - latA));
      }
      const pathDistance = cumulative[cumulative.length - 1] || 0;
      const distance = Number(stage.distance) > 0 ? Number(stage.distance) : pathDistance;
      return {
        coordinates,
        cumulative,
        pathDistance,
        air: stage.type === "air",
        weight: distance * (stage.type === "air" ? 1.5 : 1),
      };
    }).filter((leg) => leg.coordinates.length > 1),
    [stages],
  );
  const [position, setPosition] = useState(null);
  useEffect(() => { speedRef.current = previewSpeed; }, [previewSpeed]);

  useEffect(() => {
    if (!running || !legs.length) return undefined;
    const totalWeight = legs.reduce((sum, leg) => sum + leg.weight, 0) || legs.length;
    let cursor = 0;
    const schedule = legs.map((leg, index) => {
      const duration = PREVIEW_MS * (leg.weight || 1) / totalWeight;
      const entry = { ...leg, start: cursor, end: cursor + duration, pauseEnd: cursor + duration };
      cursor = entry.end + (index < legs.length - 1 ? HANDOVER_PAUSE_MS : 0);
      entry.pauseEnd = cursor;
      return entry;
    });
    const totalDuration = cursor;
    const start = performance.now();
    let raf;

    // MapViewport already frames the whole route; ease within that framing once
    // and leave the camera steady while the vehicle travels the full route.
    map.easeTo({ center: map.getCenter(), zoom: map.getZoom(), duration: 180 });

    const tick = () => {
      const elapsed = Math.min((performance.now() - start) * speedRef.current, totalDuration);
      const leg = schedule.find((item) => elapsed <= item.pauseEnd) || schedule[schedule.length - 1];
      const paused = elapsed > leg.end;
      const progress = paused ? 1 : Math.max(0, Math.min(1, (elapsed - leg.start) / (leg.end - leg.start)));
      const targetDistance = leg.pathDistance * progress;
      let segment = leg.cumulative.findIndex((distance) => distance >= targetDistance);
      if (segment <= 0) segment = 1;
      if (segment >= leg.coordinates.length) segment = leg.coordinates.length - 1;
      const before = leg.cumulative[segment - 1];
      const after = leg.cumulative[segment];
      const fraction = after === before ? 1 : Math.max(0, Math.min(1, (targetDistance - before) / (after - before)));
      const a = leg.coordinates[segment - 1];
      const b = leg.coordinates[segment];
      const coordinate = [a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction];
      setPosition({ coordinate, air: leg.air, rotation: bearing(a, b) - 45 });

      if (elapsed < totalDuration) raf = requestAnimationFrame(tick);
      else {
        setPosition(null);
        onComplete?.();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [legs, map, onComplete, running]);

  if (!running || !position) return null;
  const [longitude, latitude] = position.coordinate;
  const Icon = position.air ? Plane : Ambulance;
  return (
    <Marker longitude={longitude} latitude={latitude} anchor="center">
      <span className={`journey-vehicle-pin${position.air ? " plane" : " ground"}`}>
        <Icon size={20} color="#fff" strokeWidth={2.25} style={{ display: "block", transform: position.air ? `rotate(${position.rotation}deg)` : undefined }} />
      </span>
    </Marker>
  );
}

function flightPose(geometry) {
  const coordinates = geometry.map(toLngLatSmart);
  const middle = Math.floor(coordinates.length / 2);
  const before = coordinates[Math.max(0, middle - 1)];
  const after = coordinates[Math.min(coordinates.length - 1, middle + 1)];
  return { coordinate: coordinates[middle], rotation: bearing(before, after) - 45 };
}

export default function EmergencyMap({
  origin,
  destination,
  airports,
  stages = [],
  selectedLeg,
  onSelectLeg,
  onSelectHospital,
  hospitals = [],
  previewing,
  previewSpeed = 1,
  onPreviewComplete,
  panelSnap,
  fleetAirports = [],
  fleetDrawerOpen = false,
  onSelectAirport,
}) {
  const [popup, setPopup] = useState(null);
  const routeIsActive = stages.length > 0;
  const geojson = useMemo(() => routeGeoJSON(stages), [stages]);
  const [roadLayer, airLayer] = useMemo(() => {
    const selectedOpacity = [
      "case",
      ["==", ["get", "index"], selectedLeg ?? -1],
      0.95,
      selectedLeg === null ? 0.9 : 0.22,
    ];
    const commonLayout = { "line-cap": "round", "line-join": "round" };
    return [
      {
        id: "journey-routes-road",
        type: "line",
        filter: ["==", ["get", "air"], false],
        layout: commonLayout,
        paint: {
          "line-color": ["get", "color"],
          "line-width": [
            "case",
            ["==", ["get", "index"], selectedLeg ?? -1],
            5,
            4,
          ],
          "line-opacity": selectedOpacity,
        },
      },
      {
        id: "journey-routes-air",
        type: "line",
        filter: ["==", ["get", "air"], true],
        layout: commonLayout,
        paint: {
          "line-color": ["get", "color"],
          "line-width": [
            "case",
            ["==", ["get", "index"], selectedLeg ?? -1],
            5,
            4,
          ],
          "line-opacity": selectedOpacity,
          "line-dasharray": [2, 2],
        },
      },
    ];
  }, [selectedLeg]);
  const onMapClick = useCallback(
    (event) => {
      const feature = event.features?.find((item) =>
        item.layer.id.startsWith("journey-routes-"),
      );
      if (feature) onSelectLeg?.(feature.properties.index);
    },
    [onSelectLeg],
  );

  return (
    <AppMap
      initialViewState={{ ...india, zoom: origin ? 7 : 5 }}
      className="emergency-map journey-map"
      scrollZoom
      interactiveLayerIds={["journey-routes-road", "journey-routes-air"]}
      onClick={onMapClick}
    >
      {geojson.features.length > 0 && (
        <Source id="journey-routes" type="geojson" data={geojson}>
          <Layer {...roadLayer} />
          <Layer {...airLayer} />
        </Source>
      )}
      {fleetAirports
        .filter(
          (airport) =>
            !(airports || []).some((item) => item?._id === airport._id),
        )
        .map((airport) => (
          <AirportMarker
            key={`fleet-${airport._id}`}
            airport={airport}
            onSelect={onSelectAirport}
          />
        ))}
      {(airports || []).map((airport, index) => (
        <AirportMarker
          key={`route-fleet-${airport._id}`}
          airport={airport}
          routeLabel={`${airport.code} · ${index === 0 ? "DEPART" : "ARRIVE"}`}
          onSelect={onSelectAirport}
        />
      ))}
      {stages.map(
        (stage, index) =>
          stage.type === "air" &&
          stage.geometry?.length > 1 && (
            <Marker
              key={`flight-plane-${index}`}
              longitude={flightPose(stage.geometry).coordinate[0]}
              latitude={flightPose(stage.geometry).coordinate[1]}
              anchor="center"
            >
              <span className="journey-vehicle-pin plane">
                <Plane
                  size={20}
                  color="#fff"
                  strokeWidth={2.25}
                  style={{ display: "block", transform: `rotate(${flightPose(stage.geometry).rotation}deg)` }}
                />
              </span>
            </Marker>
          ),
      )}
      {origin && (
        <Marker
          longitude={origin.lng}
          latitude={origin.lat}
          anchor="center"
          onClick={(event) => {
            event.originalEvent.stopPropagation();
            setPopup({ type: "pickup", point: origin });
          }}
        >
          <span className="map-marker-touch-target">
            <span className="pickup-pin">
              <i />
            </span>
          </span>
        </Marker>
      )}
      {destination && (
        <Marker
          longitude={destination.lng}
          latitude={destination.lat}
          anchor="bottom"
          onClick={() => setPopup({ type: "hospital", point: destination })}
        >
          <span className="journey-hospital-pin">★</span>
        </Marker>
      )}
      {!routeIsActive &&
        hospitals.map((hospital) => (
          <Marker
            key={hospital._id}
            longitude={hospital.lng}
            latitude={hospital.lat}
            anchor="bottom"
            onClick={(event) => {
              event.originalEvent.stopPropagation();
              onSelectHospital?.(hospital);
              setPopup({ type: "hospital", point: hospital });
            }}
          >
            <span className="journey-hospital-pin">★</span>
          </Marker>
        ))}
      {popup && (
        <Popup
          longitude={popup.point.lng}
          latitude={popup.point.lat}
          onClose={() => setPopup(null)}
          closeOnClick={false}
          maxWidth="min(280px, calc(100vw - 32px))"
        >
          <b>{popup.type === "pickup" ? "Patient pickup" : popup.point.name}</b>
          <br />
          {popup.type === "pickup"
            ? popup.point.label || "Selected pickup location"
            : `${popup.point.city || ""}${popup.point.speciality ? ` · ${popup.point.speciality}` : ""}`}
        </Popup>
      )}
      <AnimatedVehicle
        stages={stages}
        running={previewing}
        previewSpeed={previewSpeed}
        onComplete={onPreviewComplete}
      />
      <MapViewport
        origin={origin}
        stages={stages}
        highlightedLeg={selectedLeg}
        panelSnap={panelSnap}
        fleetDrawerOpen={fleetDrawerOpen}
      />
    </AppMap>
  );
}
