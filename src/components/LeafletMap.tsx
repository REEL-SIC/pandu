"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Coords, MapProvider } from "@/types/pandu";

export type MapMode = "beranda" | "preview" | "rute" | "rekap" | "sos";

interface LeafletMapProps {
  mode: MapMode;
  coords: Coords;
  showMarker?: boolean;
  trail?: [number, number][];
  routePoints?: [number, number][];
  alternativeRoutes?: [number, number][][];
  destination?: { lat: number; lng: number; name: string } | null;
  sosActive?: boolean;
  darkMode: boolean;
  mapProvider?: MapProvider;
  mapApiKey?: string;
  customTileUrl?: string;
  visible: boolean;
  recenterTrigger?: number;
  label?: string;
  className?: string;
}

declare global {
  interface Window {
    map?: L.Map;
    marker?: L.Marker;
  }
}

function getTileLayerConfig(
  provider: MapProvider,
  darkMode: boolean,
  apiKey: string,
  customTileUrl: string
): { url: string; opt: L.TileLayerOptions } {
  let url = "";
  const opt: L.TileLayerOptions = {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors",
  };

  switch (provider) {
    case "osm":
      url = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
      break;
    case "carto":
      url = darkMode
        ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
      opt.subdomains = "abcd";
      opt.attribution = "&copy; OSM &copy; CARTO";
      break;
    case "mapbox": {
      const mbKey = apiKey || "pk.placeholder";
      const mbStyle = darkMode ? "dark-v11" : "streets-v11";
      url = `https://api.mapbox.com/styles/v1/mapbox/${mbStyle}/tiles/{z}/{x}/{y}?access_token=${mbKey}`;
      opt.tileSize = 512;
      opt.zoomOffset = -1;
      opt.attribution = "&copy; Mapbox &copy; OSM";
      break;
    }
    case "stadia": {
      const stKey = apiKey ? `?api_key=${apiKey}` : "";
      const stStyle = darkMode ? "alidade_smooth_dark" : "alidade_smooth";
      url = `https://tiles.stadiamaps.com/tiles/${stStyle}/{z}/{x}/{y}{r}.png${stKey}`;
      opt.attribution = "&copy; Stadia Maps &copy; OSM";
      break;
    }
    case "custom":
      url = customTileUrl || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
      if (apiKey) {
        url = url.replace("{key}", apiKey).replace("{apiKey}", apiKey);
      }
      break;
    default:
      url = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
      break;
  }

  return { url, opt };
}

function createPersonIcon(label: string, isSos: boolean) {
  return L.divIcon({
    className: "custom-person-marker",
    html: `
      <div class="person-pin ${isSos ? "sos" : ""}">${label}</div>
      <div class="pin-dot ${isSos ? "sos" : ""}"></div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function createDestinationIcon(title: string) {
  const safeTitle = title.length > 26 ? `${title.slice(0, 26)}…` : title;
  return L.divIcon({
    className: "custom-person-marker",
    html: `
      <div style="position: absolute; left: 0; top: 0; background: #1b2028; color: #e7dec8; border: 2px solid #e7dec8; border-radius: 9999px; padding: 4px 10px; box-shadow: 0 3px 10px rgba(0,0,0,0.22); display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; transform: translate(-50%, calc(-100% - 12px)); white-space: nowrap;">
        <i class="fas fa-flag-checkered"></i> ${safeTitle}
      </div>
      <div style="position: absolute; left: 0; top: 0; width: 14px; height: 14px; border-radius: 50%; background: #dc2626; border: 3px solid #ffffff; box-shadow: 0 0 0 5px rgba(220,38,38,0.28); transform: translate(-50%, -50%);"></div>
    `,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function addTileLayerWithFallback(
  map: L.Map,
  provider: MapProvider,
  darkMode: boolean,
  apiKey: string,
  customTileUrl: string
): L.TileLayer {
  const { url, opt } = getTileLayerConfig(
    provider,
    darkMode,
    apiKey,
    customTileUrl
  );
  const layer = L.tileLayer(url, opt).addTo(map);
  let switchedToFallback = false;

  layer.on("tileerror", () => {
    if (switchedToFallback || provider !== "osm" || darkMode) return;
    switchedToFallback = true;
    layer.setUrl(
      "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
    );
  });

  return layer;
}

export default function LeafletMap({
  mode,
  coords,
  showMarker = true,
  trail = [],
  routePoints = [],
  alternativeRoutes = [],
  destination = null,
  sosActive = false,
  darkMode,
  mapProvider = "osm",
  mapApiKey = "",
  customTileUrl = "",
  visible,
  recenterTrigger = 0,
  label = "Budi",
  className,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const routePolylineRef = useRef<L.Polyline | null>(null);
  const alternativePolylinesRef = useRef<L.Polyline[]>([]);

  const prevCoordsRef = useRef<Coords>(coords);
  const prevVisibleRef = useRef<boolean>(visible);
  const lastFittedRouteKeyRef = useRef<string>("");

  // Initialize Leaflet map synchronously on client
  useEffect(() => {
    const container = containerRef.current as
      | (HTMLDivElement & { _leaflet_id?: number })
      | null;
    if (!container) return;

    if (container._leaflet_id) {
      delete container._leaflet_id;
    }

    const isPreview = mode === "preview";
    const zoom = mode === "sos" ? 17 : isPreview ? 15 : 16;

    const map = L.map(container, {
      zoomControl: false,
      attributionControl: !isPreview,
      dragging: !isPreview,
      scrollWheelZoom: !isPreview,
      doubleClickZoom: !isPreview,
      maxZoom: 19,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
    }).setView([coords.lat, coords.lng], zoom);

    tileRef.current = addTileLayerWithFallback(
      map,
      mapProvider,
      darkMode,
      mapApiKey,
      customTileUrl
    );

    if (showMarker) {
      const isSosMarker = (mode === "beranda" || mode === "sos") && sosActive;
      const personMarker = L.marker([coords.lat, coords.lng], {
        icon: createPersonIcon(label, isSosMarker),
      }).addTo(map);
      markerRef.current = personMarker;
      if (mode === "beranda") {
        window.marker = personMarker;
      }
    }

    if (mode === "beranda") {
      polylineRef.current = L.polyline(showMarker ? trail : [], {
        color: "#1a23ff",
        weight: 6,
        opacity: 0.9,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);
      window.map = map;
    }

    if (mode === "beranda" || mode === "rute") {
      routePolylineRef.current = L.polyline(routePoints, {
        color: "#10b981",
        weight: 6,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);
    }

    mapRef.current = map;

    const rafId = requestAnimationFrame(() => {
      map.invalidateSize(true);
    });
    const timerId = setTimeout(() => {
      map.invalidateSize(true);
    }, 250);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(timerId);
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      markerRef.current = null;
      destMarkerRef.current = null;
      polylineRef.current = null;
      routePolylineRef.current = null;
      alternativePolylinesRef.current = [];
      lastFittedRouteKeyRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Update tiles when provider changes (OSM dark mode is handled instantly via CSS filter)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (mapProvider !== "osm") {
      if (tileRef.current) {
        map.removeLayer(tileRef.current);
      }
      tileRef.current = addTileLayerWithFallback(
        map,
        mapProvider,
        darkMode,
        mapApiKey,
        customTileUrl
      );
    }
  }, [mapProvider, darkMode, mapApiKey, customTileUrl]);

  // Add/remove or update marker position & pan ONLY when showMarker/coords change (preserves user zoom!)
  useEffect(() => {
    if (mode === "rekap" || mode === "preview") return;
    const map = mapRef.current;
    if (!map) return;

    if (!showMarker) {
      if (markerRef.current) {
        map.removeLayer(markerRef.current);
        markerRef.current = null;
      }
      return;
    }

    const isSosMarker = (mode === "beranda" || mode === "sos") && sosActive;
    const posisiBaru: [number, number] = [coords.lat, coords.lng];

    if (!markerRef.current) {
      const m = L.marker(posisiBaru, {
        icon: createPersonIcon(label, isSosMarker),
      }).addTo(map);
      markerRef.current = m;
      if (mode === "beranda") {
        window.marker = m;
      }
      prevCoordsRef.current = coords;
      map.panTo(posisiBaru, { animate: true, duration: 0.8 });
      return;
    }

    const prev = prevCoordsRef.current;
    const moved =
      Math.abs(coords.lat - prev.lat) > 0.000001 ||
      Math.abs(coords.lng - prev.lng) > 0.000001;
    prevCoordsRef.current = coords;

    markerRef.current.setLatLng(posisiBaru);

    if (moved && (mode === "beranda" || (mode === "sos" && sosActive))) {
      map.panTo(posisiBaru, { animate: true, duration: 0.8 });
    }
  }, [coords, mode, sosActive, showMarker, label]);

  // Update trail polyline on beranda map (hidden when not connected / no trail)
  useEffect(() => {
    if (mode === "beranda" && polylineRef.current) {
      polylineRef.current.setLatLngs(showMarker && trail.length >= 2 ? trail : []);
    }
  }, [trail, mode, showMarker]);

  // Update real route polyline & alternatives on beranda/rute map; fitBounds ONLY ONCE per new route
  const destLat = destination?.lat ?? null;
  const destLng = destination?.lng ?? null;
  const destName = destination?.name ?? "";
  const routeKey =
    destLat !== null && destLng !== null
      ? `${destLat.toFixed(5)},${destLng.toFixed(5)},${routePoints.length},${alternativeRoutes.length}`
      : "";

  useEffect(() => {
    if (mode !== "beranda" && mode !== "rute") return;
    const map = mapRef.current;
    if (!map) return;

    // Draw alternative routes FIRST in gray dashed underneath the emerald winner route
    for (const oldAlt of alternativePolylinesRef.current) {
      map.removeLayer(oldAlt);
    }
    alternativePolylinesRef.current = [];

    for (const altCoords of alternativeRoutes) {
      if (!Array.isArray(altCoords) || altCoords.length < 2) continue;
      const altPoly = L.polyline(altCoords, {
        color: "#9ca3af",
        weight: 4,
        opacity: 0.85,
        dashArray: "8, 8",
        lineCap: "round",
        lineJoin: "round",
      }).addTo(map);
      alternativePolylinesRef.current.push(altPoly);
    }

    if (routePolylineRef.current) {
      routePolylineRef.current.setLatLngs(routePoints);
      if (routePoints.length >= 2) {
        routePolylineRef.current.bringToFront();
      }
    }

    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }

    if (destLat !== null && destLng !== null) {
      destMarkerRef.current = L.marker([destLat, destLng], {
        icon: createDestinationIcon(destName),
      }).addTo(map);

      // Fit bounds ONLY once when a new route is selected so user zoom is NEVER reset!
      if (routeKey && routeKey !== lastFittedRouteKeyRef.current) {
        lastFittedRouteKeyRef.current = routeKey;
        const allPts: [number, number][] = [
          ...routePoints,
          ...alternativeRoutes.flat(),
        ];
        if (allPts.length >= 2) {
          map.fitBounds(L.latLngBounds(allPts), { padding: [48, 48] });
        } else {
          map.fitBounds(
            L.latLngBounds([
              [coords.lat, coords.lng],
              [destLat, destLng],
            ]),
            { padding: [48, 48] }
          );
        }
      }
    } else {
      lastFittedRouteKeyRef.current = "";
    }
  }, [
    mode,
    routePoints,
    alternativeRoutes,
    destLat,
    destLng,
    destName,
    routeKey,
    coords.lat,
    coords.lng,
  ]);

  // Update SOS / label marker styling
  useEffect(() => {
    if (mode !== "beranda" && mode !== "sos" && mode !== "rute") return;
    const marker = markerRef.current;
    if (!marker) return;

    marker.setIcon(createPersonIcon(label, sosActive));
  }, [sosActive, mode, label]);

  // Observe container resize so Leaflet never renders grey/offset tiles
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (mapRef.current && el.clientWidth > 0 && el.clientHeight > 0) {
        mapRef.current.invalidateSize(false);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Only invalidateSize when tab transitions from hidden -> visible (NEVER reset user zoom!)
  useEffect(() => {
    const becameVisible = visible && !prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (!becameVisible || !mapRef.current) return;

    const t = setTimeout(() => {
      mapRef.current?.invalidateSize(true);
    }, 120);
    return () => clearTimeout(t);
  }, [visible]);

  // Recenter map only on explicit user click
  useEffect(() => {
    if (recenterTrigger === 0 || !mapRef.current) return;
    mapRef.current.setView([coords.lat, coords.lng], 16, { animate: true });
  }, [recenterTrigger, coords.lat, coords.lng]);

  return (
    <div
      ref={containerRef}
      className={
        className ||
        (mode === "preview" ? "tj-map-preview" : "tj-map-container")
      }
    />
  );
}
