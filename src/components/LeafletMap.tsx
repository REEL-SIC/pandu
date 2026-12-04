"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Coords, MapProvider } from "@/types/teman-jalan";

export type MapMode = "beranda" | "preview" | "rute" | "rekap" | "sos";

interface LeafletMapProps {
  mode: MapMode;
  coords: Coords;
  trail?: [number, number][];
  routePoints?: [number, number][];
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
    iconSize: [20, 20],
    iconAnchor: [10, 10],
  });
}

function createDestinationIcon(title: string) {
  const safeTitle = title.length > 26 ? `${title.slice(0, 26)}…` : title;
  return L.divIcon({
    className: "custom-person-marker",
    html: `
      <div style="background: #1b2028; color: #e7dec8; border: 2px solid #e7dec8; border-radius: 9999px; padding: 4px 10px; box-shadow: 0 3px 10px rgba(0,0,0,0.22); display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 700; transform: translate(-50%, -100%); margin-top: -8px; white-space: nowrap;">
        <i class="fas fa-flag-checkered"></i> ${safeTitle}
      </div>
      <div style="width: 12px; height: 12px; border-radius: 50%; background: #dc2626; border: 3px solid #ffffff; box-shadow: 0 2px 6px rgba(0,0,0,0.3); transform: translate(-50%, -50%);"></div>
    `,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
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
  trail = [],
  routePoints = [],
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
    }).setView([coords.lat, coords.lng], zoom);

    tileRef.current = addTileLayerWithFallback(
      map,
      mapProvider,
      darkMode,
      mapApiKey,
      customTileUrl
    );

    if (mode === "beranda" || mode === "rute") {
      L.control.zoom({ position: "bottomright" }).addTo(map);
    }

    const isSosMarker = (mode === "beranda" || mode === "sos") && sosActive;
    const personMarker = L.marker([coords.lat, coords.lng], {
      icon: createPersonIcon(label, isSosMarker),
    }).addTo(map);

    markerRef.current = personMarker;

    if (mode === "beranda") {
      polylineRef.current = L.polyline(trail, {
        color: darkMode ? "#e7dec8" : "#1b2028",
        weight: 4,
        opacity: 0.85,
        lineJoin: "round",
      }).addTo(map);
      window.map = map;
      window.marker = personMarker;
    }

    if (mode === "rute") {
      routePolylineRef.current = L.polyline(routePoints, {
        color: darkMode ? "#e7dec8" : "#1b2028",
        weight: 5,
        opacity: 0.9,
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

    const lineColor = darkMode ? "#e7dec8" : "#1b2028";
    if (polylineRef.current) {
      polylineRef.current.setStyle({ color: lineColor });
    }
    if (routePolylineRef.current) {
      routePolylineRef.current.setStyle({ color: lineColor });
    }
  }, [mapProvider, darkMode, mapApiKey, customTileUrl]);

  // Update marker position & camera pan when coords change
  useEffect(() => {
    if (mode === "rekap" || mode === "preview") return;
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker) return;

    const posisiBaru: [number, number] = [coords.lat, coords.lng];
    marker.setLatLng(posisiBaru);

    if (mode === "beranda" || (mode === "sos" && sosActive)) {
      map.panTo(posisiBaru, { animate: true, duration: 0.8 });
    }
  }, [coords.lat, coords.lng, mode, sosActive]);

  // Update trail polyline on beranda map
  useEffect(() => {
    if (mode === "beranda" && polylineRef.current) {
      polylineRef.current.setLatLngs(trail);
    }
  }, [trail, mode]);

  // Update real route polyline & destination marker on rute map
  useEffect(() => {
    if (mode !== "rute") return;
    const map = mapRef.current;
    if (!map) return;

    if (routePolylineRef.current) {
      routePolylineRef.current.setLatLngs(routePoints);
    }

    if (destMarkerRef.current) {
      map.removeLayer(destMarkerRef.current);
      destMarkerRef.current = null;
    }

    if (destination) {
      destMarkerRef.current = L.marker([destination.lat, destination.lng], {
        icon: createDestinationIcon(destination.name),
      }).addTo(map);

      if (routePoints.length >= 2) {
        const bounds = L.latLngBounds(routePoints);
        map.fitBounds(bounds, { padding: [48, 48] });
      } else {
        const bounds = L.latLngBounds([
          [coords.lat, coords.lng],
          [destination.lat, destination.lng],
        ]);
        map.fitBounds(bounds, { padding: [48, 48] });
      }
    }
  }, [mode, routePoints, destination, coords.lat, coords.lng]);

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

  // Invalidate map size & recenter when tab becomes visible
  useEffect(() => {
    if (!visible || !mapRef.current) return;
    const t = setTimeout(() => {
      const map = mapRef.current;
      if (!map) return;
      map.invalidateSize(true);
      if (mode === "rute" && routePoints.length >= 2) {
        map.fitBounds(L.latLngBounds(routePoints), { padding: [48, 48] });
      } else if (mode !== "rekap") {
        const zoom = mode === "sos" ? 17 : mode === "preview" ? 15 : 16;
        map.setView([coords.lat, coords.lng], zoom, { animate: false });
      }
    }, 150);
    return () => clearTimeout(t);
  }, [visible, mode, coords.lat, coords.lng, routePoints]);

  // Recenter map on explicit trigger
  useEffect(() => {
    if (recenterTrigger === 0 || !mapRef.current) return;
    mapRef.current.setView([coords.lat, coords.lng], 16, { animate: true });
  }, [recenterTrigger, coords.lat, coords.lng]);

  return (
    <div
      ref={containerRef}
      style={{
        height: mode === "preview" ? "170px" : "360px",
        width: "100%",
      }}
      className={
        className ||
        (mode === "preview" ? "tj-map-preview" : "tj-map-container")
      }
    />
  );
}
