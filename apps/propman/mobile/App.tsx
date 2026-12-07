// Property Manager for phones. Native screens over the property.pit.world API:
// home search (Buy, Rent, Sold) with a map, home pages with a payment calculator, and the
// landlord's summary, rent roll, payments and repairs, with rent reminders.
import {useEffect, useState} from 'react'
import {View, Text, Pressable, BackHandler, StyleSheet, Linking} from 'react-native'
import {StatusBar} from 'expo-status-bar'
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context'
import {SearchScreen} from './src/screens/Search'
import {HomeDetailScreen} from './src/screens/HomeDetail'
import {LandlordScreen} from './src/screens/Landlord'
import {C} from './src/theme'

type Tab = 'search' | 'landlord'

/** propman://homes/<id> opens a home; propman://money or propman://maintenance opens the landlord tabs. */
function route(url: string | null | undefined): {tab?: Tab; home?: string} {
  if (!url) return {}
  const m = url.match(/^propman:\/\/homes\/([\w-]+)/i)
  if (m) return {tab: 'search', home: m[1]}
  if (/^propman:\/\/(money|maintenance|overview|leases)/i.test(url)) return {tab: 'landlord'}
  return {}
}

export default function App() {
  const [tab, setTab] = useState<Tab>('search')
  const [stack, setStack] = useState<string[]>([])

  useEffect(() => {
    const go = (url: string | null | undefined) => { const r = route(url); if (r.tab) setTab(r.tab); if (r.home) setStack(st => [...st, r.home!]) }
    Linking.getInitialURL().then(go)
    const sub = Linking.addEventListener('url', e => go(e.url))
    return () => sub.remove()
  }, [])

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length) { setStack(st => st.slice(0, -1)); return true }
      if (tab !== 'search') { setTab('search'); return true }
      return false
    })
    return () => sub.remove()
  }, [stack.length, tab])

  const top = stack[stack.length - 1]
  return (
    <SafeAreaProvider>
      <SafeAreaView style={st.root} edges={['top', 'left', 'right']}>
        <StatusBar style="light" />
        <View style={st.bar}><Text style={st.brand}>Property Manager</Text></View>
        <View style={{flex: 1}}>
          <View style={[{flex: 1}, (tab !== 'search' || top) && st.hidden]}>
            <SearchScreen onOpen={h => setStack(st => [...st, h.id])} />
          </View>
          {tab === 'search' && top && <View style={StyleSheet.absoluteFill}><HomeDetailScreen key={top} id={top} onClose={() => setStack(st => st.slice(0, -1))} onOpen={h => setStack(st => [...st, h.id])} /></View>}
          {tab === 'landlord' && <LandlordScreen />}
        </View>
        <SafeAreaView edges={['bottom']} style={st.tabs}>
          {([['search', 'Find a home'], ['landlord', 'My rentals']] as [Tab, string][]).map(([v, l]) => (
            <Pressable key={v} onPress={() => { if (v === tab && v === 'search') setStack([]); setTab(v) }} style={st.tab} accessibilityRole="tab" accessibilityState={{selected: tab === v}}>
              <View style={[st.tabMark, tab === v && {backgroundColor: C.accent}]} />
              <Text style={[st.tabText, tab === v && {color: C.ink, fontWeight: '800'}]}>{l}</Text>
            </Pressable>
          ))}
        </SafeAreaView>
      </SafeAreaView>
    </SafeAreaProvider>
  )
}

const st = StyleSheet.create({
  root: {flex: 1, backgroundColor: C.ink},
  bar: {backgroundColor: C.ink, paddingHorizontal: 16, paddingVertical: 12},
  brand: {color: '#fff', fontSize: 18, fontWeight: '800'},
  hidden: {display: 'none'},
  tabs: {flexDirection: 'row', backgroundColor: C.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line},
  tab: {flex: 1, alignItems: 'center', paddingTop: 6, paddingBottom: 10, gap: 4},
  tabMark: {width: 28, height: 4, borderRadius: 2, backgroundColor: 'transparent'},
  tabText: {fontSize: 14, color: C.muted, fontWeight: '600'},
})
