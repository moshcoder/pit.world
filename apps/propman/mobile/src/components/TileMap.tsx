// A native slippy map: OpenStreetMap tiles (served and cached by property.pit.world, as OSM's
// tile policy asks) drawn as Images, with price markers. Drag to pan, buttons to zoom.
// No map SDK and no API key, and nothing here is a web view.
import {useMemo, useRef, useState, useEffect} from 'react'
import {View, Image, Text, Pressable, PanResponder, StyleSheet, type LayoutChangeEvent} from 'react-native'
import {ORIGIN, type Home} from '../api'
import {C} from '../theme'

const T = 256
const world = (lat: number, lon: number, z: number) => {
  const n = T * 2 ** z, r = lat * Math.PI / 180
  return {x: (lon + 180) / 360 * n, y: (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n}
}
const short = (h: Home) => h.price == null ? '•' : h.price >= 1e6 ? '$' + (h.price / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : h.price >= 1e3 ? '$' + (h.price / 1e3).toFixed(h.price < 1e4 ? 1 : 0).replace(/\.0$/, '') + 'K' : '$' + h.price

/** The zoom and centre that fit every point in a w x h box. */
export function fit(points: {lat: number; lon: number}[], w: number, h: number) {
  if (!points.length) return {z: 4, x: world(39.5, -98.35, 4).x, y: world(39.5, -98.35, 4).y}
  for (let z = 16; z >= 2; z--) {
    const ps = points.map(p => world(p.lat, p.lon, z))
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y)
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys)
    if (maxX - minX <= w - 60 && maxY - minY <= h - 60) return {z, x: (minX + maxX) / 2, y: (minY + maxY) / 2}
  }
  const p = world(points[0].lat, points[0].lon, 2)
  return {z: 2, ...p}
}

export function TileMap({homes, onSelect, height = 360, selected}: {homes: Home[]; onSelect?: (h: Home) => void; height?: number; selected?: string}) {
  const [size, setSize] = useState({w: 0, h: height})
  const located = useMemo(() => homes.filter(h => h.lat != null && h.lon != null) as (Home & {lat: number; lon: number})[], [homes])
  const [view, setView] = useState<{z: number; x: number; y: number} | null>(null)
  const start = useRef({x: 0, y: 0})
  const viewRef = useRef(view)
  viewRef.current = view

  useEffect(() => { if (size.w) setView(fit(located, size.w, size.h)) }, [located, size.w, size.h])

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
    // Capture, so a drag on the map pans it instead of scrolling the list around it.
    onMoveShouldSetPanResponderCapture: (_e, g) => Math.abs(g.dx) + Math.abs(g.dy) > 6,
    onPanResponderGrant: () => { const v = viewRef.current; if (v) start.current = {x: v.x, y: v.y} },
    onPanResponderMove: (_e, g) => setView(v => v && {...v, x: start.current.x - g.dx, y: start.current.y - g.dy}),
    onPanResponderTerminationRequest: () => false,
  }), [])

  const zoom = (d: number) => setView(v => {
    if (!v) return v
    const z = Math.max(2, Math.min(18, v.z + d)), k = 2 ** (z - v.z)
    return {z, x: v.x * k, y: v.y * k}
  })

  const onLayout = (e: LayoutChangeEvent) => setSize({w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height})
  const tiles: {key: string; uri: string; left: number; top: number}[] = []
  if (view && size.w) {
    const left = view.x - size.w / 2, top = view.y - size.h / 2, n = 2 ** view.z
    for (let tx = Math.floor(left / T); tx <= Math.floor((left + size.w) / T); tx++)
      for (let ty = Math.floor(top / T); ty <= Math.floor((top + size.h) / T); ty++) {
        if (ty < 0 || ty >= n) continue
        const wx = ((tx % n) + n) % n
        tiles.push({key: `${view.z}/${tx}/${ty}`, uri: `${ORIGIN}/tiles/${view.z}/${wx}/${ty}.png`, left: tx * T - left, top: ty * T - top})
      }
  }

  return (
    <View style={[st.wrap, {height}]} onLayout={onLayout} {...pan.panHandlers} accessibilityLabel={`Map of ${located.length} homes`}>
      {tiles.map(t => <Image key={t.key} source={{uri: t.uri}} style={{position: 'absolute', left: t.left, top: t.top, width: T, height: T}} />)}
      {view && located.map(h => {
        const p = world(h.lat, h.lon, view.z), x = p.x - view.x + size.w / 2, y = p.y - view.y + size.h / 2
        if (x < -40 || y < -20 || x > size.w + 40 || y > size.h + 20) return null
        const on = h.id === selected
        return (
          <Pressable key={h.id} onPress={() => onSelect?.(h)} style={[st.pin, {left: x - 26, top: y - 13}, on && st.pinOn]} accessibilityRole="button" accessibilityLabel={`${short(h)} ${h.address ?? h.city ?? ''}`}>
            <Text style={[st.pinText, on && {color: '#fff'}]} numberOfLines={1}>{short(h)}</Text>
          </Pressable>
        )
      })}
      <View style={st.zoom}>
        <Pressable style={st.zbtn} onPress={() => zoom(1)} accessibilityLabel="Zoom in"><Text style={st.ztext}>+</Text></Pressable>
        <Pressable style={st.zbtn} onPress={() => zoom(-1)} accessibilityLabel="Zoom out"><Text style={st.ztext}>−</Text></Pressable>
      </View>
      <Text style={st.attr}>© OpenStreetMap contributors</Text>
      {!located.length && <View style={st.empty}><Text style={{color: C.muted}}>No homes with a map position here.</Text></View>}
    </View>
  )
}

const st = StyleSheet.create({
  wrap: {overflow: 'hidden', backgroundColor: '#e5e7e1', borderRadius: 12},
  pin: {position: 'absolute', width: 52, height: 26, borderRadius: 13, backgroundColor: '#fff', borderWidth: 1, borderColor: C.ink, alignItems: 'center', justifyContent: 'center', elevation: 2},
  pinOn: {backgroundColor: C.ink, zIndex: 10},
  pinText: {fontSize: 12, fontWeight: '700', color: C.ink},
  zoom: {position: 'absolute', right: 8, top: 8, gap: 6},
  zbtn: {width: 36, height: 36, borderRadius: 8, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.line},
  ztext: {fontSize: 20, color: C.ink, fontWeight: '700'},
  attr: {position: 'absolute', right: 4, bottom: 2, fontSize: 10, color: '#333', backgroundColor: 'rgba(255,255,255,.7)', paddingHorizontal: 3},
  empty: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center'},
})
