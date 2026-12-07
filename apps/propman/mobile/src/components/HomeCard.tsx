import {View, Text, Image, Pressable, StyleSheet} from 'react-native'
import {type Home, priceText, homeLine1, homeLine2, facts} from '../api'
import {C} from '../theme'

const BADGE: Record<string, [string, string]> = {'for-sale': ['For sale', C.sale], 'for-rent': ['For rent', C.rent], sold: ['Sold', C.sold], pending: ['Pending', C.warn], 'off-market': ['Off market', C.muted]}

export function HomeCard({home, onPress}: {home: Home; onPress: () => void}) {
  const [label, color] = BADGE[home.status] ?? ['', C.muted]
  const sub = home.status === 'sold' && home.soldOn ? `Sold ${home.soldOn}` : home.daysOnMarket != null ? `${home.daysOnMarket} day${home.daysOnMarket === 1 ? '' : 's'} on market` : ''
  return (
    <Pressable onPress={onPress} style={({pressed}) => [st.card, pressed && {opacity: .85}]} accessibilityRole="button" accessibilityLabel={`${priceText(home)}, ${facts(home)}, ${homeLine1(home)}`}>
      <View style={st.img}>
        {home.photos[0]
          ? <Image source={{uri: home.photos[0]}} style={StyleSheet.absoluteFill} resizeMode="cover" />
          : <View style={[StyleSheet.absoluteFill, st.noPhoto]}><Text style={{color: C.muted}}>No photos</Text></View>}
        <View style={[st.badge, {backgroundColor: color}]}><Text style={st.badgeText}>{label}</Text></View>
        {home.photos.length > 1 && <View style={st.count}><Text style={st.countText}>{home.photos.length} photos</Text></View>}
      </View>
      <View style={st.body}>
        <Text style={st.price}>{priceText(home)}</Text>
        {!!facts(home) && <Text style={st.facts}>{facts(home)}</Text>}
        <Text style={st.addr} numberOfLines={1}>{homeLine1(home)}</Text>
        <Text style={st.city} numberOfLines={1}>{homeLine2(home)}{home.type ? ' · ' + home.type : ''}</Text>
        {!!sub && <Text style={st.sub}>{sub}</Text>}
      </View>
    </Pressable>
  )
}

const st = StyleSheet.create({
  card: {backgroundColor: C.card, borderRadius: 12, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: C.line, marginBottom: 12},
  img: {height: 190, backgroundColor: '#e5e7e1'},
  noPhoto: {alignItems: 'center', justifyContent: 'center'},
  badge: {position: 'absolute', left: 10, top: 10, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3},
  badgeText: {color: '#fff', fontWeight: '700', fontSize: 12},
  count: {position: 'absolute', right: 10, bottom: 10, backgroundColor: 'rgba(0,0,0,.6)', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2},
  countText: {color: '#fff', fontSize: 12},
  body: {padding: 12, gap: 2},
  price: {fontSize: 20, fontWeight: '800', color: C.ink},
  facts: {fontSize: 14, color: C.ink},
  addr: {fontSize: 14, color: C.ink, marginTop: 2},
  city: {fontSize: 13, color: C.muted},
  sub: {fontSize: 12, color: C.muted, marginTop: 2},
})
