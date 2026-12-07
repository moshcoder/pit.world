// Home search: Buy, Rent or Sold, with filters, cards and a map. Native screens over
// GET /api/v1/homes (the same search as property.pit.world/homes-for-sale and /rentals).
import {useCallback, useEffect, useRef, useState} from 'react'
import {View, Text, TextInput, Pressable, FlatList, ActivityIndicator, ScrollView, StyleSheet, RefreshControl} from 'react-native'
import {searchHomes, type Home, type Status, type SearchQuery} from '../api'
import {HomeCard} from '../components/HomeCard'
import {TileMap} from '../components/TileMap'
import {C, s} from '../theme'

const TABS: [Status, string][] = [['for-sale', 'Buy'], ['for-rent', 'Rent'], ['sold', 'Sold']]
const SALE = [100e3, 250e3, 500e3, 750e3, 1e6, 2e6]
const RENT = [1000, 1500, 2000, 3000, 4000, 6000]
const TYPES = ['house', 'condo', 'townhouse', 'multi-family', 'apartment', 'land']
const short = (v: number) => v >= 1e6 ? '$' + v / 1e6 + 'M' : v >= 1e3 ? '$' + v / 1e3 + 'K' : '$' + v

function Chip({label, on, onPress}: {label: string; on: boolean; onPress: () => void}) {
  return <Pressable onPress={onPress} style={[s.chip, on && s.chipOn]} accessibilityRole="button" accessibilityState={{selected: on}}><Text style={on ? s.chipTextOn : s.chipText}>{label}</Text></Pressable>
}

export function SearchScreen({onOpen}: {onOpen: (h: Home) => void}) {
  const [query, setQuery] = useState<SearchQuery>({status: 'for-sale', q: ''})
  const [text, setText] = useState('')
  const [homes, setHomes] = useState<Home[]>([])
  const [count, setCount] = useState(0)
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'list' | 'map'>('list')
  const [filters, setFilters] = useState(false)
  const [picked, setPicked] = useState<Home | null>(null)
  const seq = useRef(0)

  const load = useCallback(async (q: SearchQuery, p = 1) => {
    const mine = ++seq.current
    setBusy(true); setError('')
    try {
      const r = await searchHomes({...q, page: p})
      if (mine !== seq.current) return
      setHomes(prev => p === 1 ? r.homes : [...prev, ...r.homes.filter(h => !prev.some(x => x.id === h.id))])
      setCount(r.count); setPages(r.pages || 1); setPage(p)
    } catch (e: any) { if (mine === seq.current) setError(e.message) }
    finally { if (mine === seq.current) setBusy(false) }
  }, [])

  useEffect(() => { setPicked(null); load(query, 1) }, [query, load])
  const set = (patch: Partial<SearchQuery>) => setQuery(q => ({...q, ...patch}))
  const prices = query.status === 'for-rent' ? RENT : SALE

  const header = (
    <View style={{gap: 10, paddingBottom: 10}}>
      <View style={st.seg} accessibilityRole="tablist">
        {TABS.map(([v, l]) => (
          <Pressable key={v} onPress={() => set({status: v, min: undefined, max: undefined})} style={[st.segItem, query.status === v && st.segOn]} accessibilityRole="tab" accessibilityState={{selected: query.status === v}}>
            <Text style={[st.segText, query.status === v && {color: '#fff'}]}>{l}</Text>
          </Pressable>
        ))}
      </View>
      <View style={s.row}>
        <TextInput style={[s.input, {flex: 1}]} value={text} onChangeText={setText} placeholder="City, ZIP or address" returnKeyType="search" autoCorrect={false}
          onSubmitEditing={() => set({q: text.trim()})} accessibilityLabel="City, ZIP or address" />
        <Pressable style={[s.button, {paddingHorizontal: 14}]} onPress={() => set({q: text.trim()})} accessibilityRole="button"><Text style={s.buttonText}>Search</Text></Pressable>
      </View>
      <View style={s.row}>
        <Chip label={filters ? 'Hide filters' : 'Filters'} on={filters} onPress={() => setFilters(f => !f)} />
        <Chip label="List" on={mode === 'list'} onPress={() => setMode('list')} />
        <Chip label="Map" on={mode === 'map'} onPress={() => setMode('map')} />
        <Text style={[s.muted, {marginLeft: 'auto'}]}>{busy && page === 1 ? 'Searching…' : `${count.toLocaleString('en-US')} homes`}</Text>
      </View>
      {filters && (
        <View style={[s.card, {gap: 8}]}>
          <Text style={s.muted}>Lowest price</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6}}>
            <Chip label="Any" on={!query.min} onPress={() => set({min: undefined})} />
            {prices.map(p => <Chip key={p} label={short(p)} on={query.min === p} onPress={() => set({min: p})} />)}
          </ScrollView>
          <Text style={s.muted}>Highest price</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap: 6}}>
            <Chip label="Any" on={!query.max} onPress={() => set({max: undefined})} />
            {prices.map(p => <Chip key={p} label={short(p)} on={query.max === p} onPress={() => set({max: p})} />)}
          </ScrollView>
          <Text style={s.muted}>Bedrooms</Text>
          <View style={[s.row, {flexWrap: 'wrap'}]}>
            <Chip label="Any" on={!query.beds} onPress={() => set({beds: undefined})} />
            {[1, 2, 3, 4, 5].map(b => <Chip key={b} label={b + '+'} on={query.beds === b} onPress={() => set({beds: b})} />)}
          </View>
          <Text style={s.muted}>Home type</Text>
          <View style={[s.row, {flexWrap: 'wrap'}]}>
            <Chip label="Any" on={!query.type} onPress={() => set({type: undefined})} />
            {TYPES.map(t => <Chip key={t} label={t} on={query.type === t} onPress={() => set({type: t})} />)}
          </View>
          <Text style={s.muted}>Sort</Text>
          <View style={[s.row, {flexWrap: 'wrap'}]}>
            {[['newest', 'Newest'], ['price-low', 'Price, low'], ['price-high', 'Price, high'], ['sqft', 'Largest']].map(([v, l]) => <Chip key={v} label={l} on={(query.sort ?? 'newest') === v} onPress={() => set({sort: v})} />)}
          </View>
        </View>
      )}
      {!!error && <Text style={s.error}>{error}</Text>}
      {mode === 'map' && (
        <View style={{gap: 10}}>
          <TileMap homes={homes} height={380} selected={picked?.id} onSelect={setPicked} />
          {picked ? <HomeCard home={picked} onPress={() => onOpen(picked)} /> : <Text style={s.muted}>Tap a price on the map to see the home.</Text>}
        </View>
      )}
    </View>
  )

  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={{padding: 14}}
      data={mode === 'list' ? homes : []}
      keyExtractor={h => h.id}
      ListHeaderComponent={header}
      renderItem={({item}) => <HomeCard home={item} onPress={() => onOpen(item)} />}
      onEndReachedThreshold={0.6}
      onEndReached={() => { if (!busy && page < pages && mode === 'list') load(query, page + 1) }}
      refreshControl={<RefreshControl refreshing={busy && page === 1 && homes.length > 0} onRefresh={() => load(query, 1)} />}
      ListEmptyComponent={mode === 'list' && !busy && !error ? <Text style={[s.muted, {textAlign: 'center', marginTop: 30}]}>No homes match. Try a nearby city or fewer filters.</Text> : undefined}
      ListFooterComponent={busy ? <ActivityIndicator style={{margin: homes.length ? 20 : 40}} color={C.ink} /> : undefined}
      keyboardShouldPersistTaps="handled"
    />
  )
}

const st = StyleSheet.create({
  seg: {flexDirection: 'row', backgroundColor: '#e3e8e4', borderRadius: 10, padding: 3},
  segItem: {flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center'},
  segOn: {backgroundColor: C.ink},
  segText: {fontWeight: '700', color: C.ink, fontSize: 15},
})
