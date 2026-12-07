// One home: photo gallery, facts, payment calculator (for sale) or the HUD rent benchmark
// (for rent), recent sales nearby and similar homes. GET /api/v1/homes/<id>.
import {useEffect, useState} from 'react'
import {View, Text, Image, ScrollView, FlatList, Pressable, ActivityIndicator, Linking, Share, StyleSheet, useWindowDimensions} from 'react-native'
import {getHome, ORIGIN, priceText, homeLine1, homeLine2, facts, usd, type Home, type HomeDetail} from '../api'
import {Calculator} from '../components/Calculator'
import {TileMap} from '../components/TileMap'
import {C, s} from '../theme'

function Gallery({photos}: {photos: string[]}) {
  const {width} = useWindowDimensions()
  const [i, setI] = useState(0)
  if (!photos.length) return <View style={[st.photo, {width, alignItems: 'center', justifyContent: 'center'}]}><Text style={s.muted}>No photos for this home</Text></View>
  return (
    <View>
      <FlatList data={photos} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={(u, n) => n + u}
        onMomentumScrollEnd={e => setI(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({item}) => <Image source={{uri: item}} style={[st.photo, {width}]} resizeMode="cover" accessibilityLabel="Photo of the home" />} />
      <View style={st.counter}><Text style={st.counterText}>{i + 1} / {photos.length}</Text></View>
    </View>
  )
}

export function HomeDetailScreen({id, onClose, onOpen}: {id: string; onClose: () => void; onOpen: (h: Home) => void}) {
  const [d, setD] = useState<HomeDetail | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { setD(null); setError(''); getHome(id).then(setD, e => setError(e.message)) }, [id])

  const h = d?.home
  const url = h ? `${ORIGIN}/homes/${h.id}` : ''
  return (
    <View style={s.screen}>
      <View style={st.top}>
        <Pressable onPress={onClose} style={st.back} accessibilityRole="button" accessibilityLabel="Back to results"><Text style={st.backText}>‹ Back</Text></Pressable>
        {h && <Pressable onPress={() => Share.share({message: `${priceText(h)} · ${homeLine1(h)}, ${homeLine2(h)}\n${url}`})} accessibilityRole="button"><Text style={st.backText}>Share</Text></Pressable>}
      </View>
      {!d && !error && <ActivityIndicator style={{marginTop: 60}} color={C.ink} />}
      {!!error && <Text style={[s.error, {padding: 16}]}>{error}</Text>}
      {h && d && (
        <ScrollView contentContainerStyle={{paddingBottom: 40}}>
          <Gallery photos={h.photos} />
          <View style={{padding: 16, gap: 14}}>
            <View style={{gap: 2}}>
              <Text style={st.price}>{priceText(h)}</Text>
              {!!facts(h) && <Text style={s.text}>{facts(h)}</Text>}
              <Text style={[s.text, {marginTop: 4}]}>{homeLine1(h)}</Text>
              <Text style={s.muted}>{homeLine2(h)}</Text>
            </View>
            <View style={[s.card, st.factGrid]}>
              {([['Type', h.type], ['Built', h.yearBuilt], ['Lot', h.lotSqft ? h.lotSqft.toLocaleString('en-US') + ' sqft' : undefined], ['HOA', h.hoa ? usd(h.hoa) + '/mo' : undefined],
                ['On market', h.daysOnMarket != null ? h.daysOnMarket + ' days' : undefined], ['Sold', h.soldOn], ['Units', h.units && h.units > 1 ? h.units : undefined]] as [string, unknown][])
                .filter(([, v]) => v != null && v !== '').map(([k, v]) => <View key={k} style={st.fact}><Text style={s.muted}>{k}</Text><Text style={s.text}>{String(v)}</Text></View>)}
            </View>
            {h.openHouses.length > 0 && <View style={s.card}><Text style={s.h2}>Open houses</Text>{h.openHouses.map(o => <Text key={o.start} style={s.text}>{new Date(o.start).toLocaleString('en-US', {weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})}</Text>)}</View>}
            {!!h.description && <View style={s.card}><Text style={s.h2}>About this home</Text><Text style={[s.text, {lineHeight: 22}]}>{h.description}</Text></View>}
            {h.price != null && !h.per && h.status !== 'sold' && <Calculator price={h.price} rate={d.rate?.rate} hoa={h.hoa} />}
            {d.rate && h.status !== 'sold' && !h.per && <Text style={s.muted}>30-year fixed {d.rate.rate}% for the week of {d.rate.week} ({d.rate.source}).</Text>}
            {d.rent?.for_bedrooms != null && h.status === 'for-rent' && (
              <View style={s.card}>
                <Text style={s.h2}>Area rent benchmark</Text>
                <Text style={s.text}>HUD Fair Market Rent {d.rent.year} for {h.beds === 0 ? 'a studio' : `${h.beds} bedrooms`}: <Text style={{fontWeight: '700'}}>{usd(d.rent.for_bedrooms)}/mo</Text></Text>
                {h.price != null && <Text style={s.muted}>This home asks {Math.round(Math.abs(h.price / d.rent.for_bedrooms - 1) * 100)}% {h.price >= d.rent.for_bedrooms ? 'above' : 'below'} it. {d.rent.area}; rent plus utilities, 40th percentile.</Text>}
              </View>
            )}
            {h.lat != null && h.lon != null && <TileMap homes={[h, ...d.similar]} height={240} selected={h.id} onSelect={x => x.id !== h.id && onOpen(x)} />}
            {d.sold.length > 0 && <View style={s.card}><Text style={s.h2}>Recently sold nearby</Text>{d.sold.slice(0, 6).map(x => <Pressable key={x.id} onPress={() => onOpen(x)} style={st.line}><Text style={[s.text, {flex: 1}]} numberOfLines={1}>{homeLine1(x)}</Text><Text style={s.text}>{usd(x.price)}</Text></Pressable>)}</View>}
            {d.similar.length > 0 && <View style={s.card}><Text style={s.h2}>Similar homes</Text>{d.similar.map(x => <Pressable key={x.id} onPress={() => onOpen(x)} style={st.line}><Text style={[s.text, {flex: 1}]} numberOfLines={1}>{homeLine1(x)} · {facts(x)}</Text><Text style={s.text}>{priceText(x)}</Text></Pressable>)}</View>}
            <View style={s.row}>
              {!!h.sourceUrl && <Pressable style={[s.button, {flex: 1}]} onPress={() => Linking.openURL(h.sourceUrl!)}><Text style={s.buttonText}>Contact or see listing</Text></Pressable>}
              <Pressable style={[s.button, s.quiet, {flex: 1}]} onPress={() => Linking.openURL(url)}><Text style={s.quietText}>Open on the web</Text></Pressable>
            </View>
            <Text style={s.muted}>{h.attribution ?? `Source: ${h.source}`}{h.note ? '. ' + h.note : ''}</Text>
          </View>
        </ScrollView>
      )}
    </View>
  )
}

const st = StyleSheet.create({
  top: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10, backgroundColor: C.bg},
  back: {paddingVertical: 4},
  backText: {fontSize: 17, color: C.ink, fontWeight: '600'},
  photo: {height: 280, backgroundColor: '#e5e7e1'},
  counter: {position: 'absolute', right: 12, bottom: 12, backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3},
  counterText: {color: '#fff', fontSize: 13},
  price: {fontSize: 28, fontWeight: '800', color: C.ink},
  factGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 12},
  fact: {width: '45%'},
  line: {flexDirection: 'row', gap: 10, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line},
})
