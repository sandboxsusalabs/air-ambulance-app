// App route pairs use [lat, lng]; MapLibre and GeoJSON pairs use [lng, lat].
export const toLngLatPair = (point) => Array.isArray(point)
  ? [Number(point[1]), Number(point[0])]
  : [Number(point?.lng), Number(point?.lat)]

export const fromLngLatPair = (point) => Array.isArray(point)
  ? { lng: Number(point[0]), lat: Number(point[1]) }
  : { lng: Number(point?.lng), lat: Number(point?.lat) }
