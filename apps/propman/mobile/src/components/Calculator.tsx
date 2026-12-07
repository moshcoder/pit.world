// Monthly payment calculator: principal and interest, tax, insurance and HOA, at this week's
// Freddie Mac rate by default. Same formula as the web home page.
import {useState} from 'react'
import {View, Text, TextInput, Pressable, StyleSheet} from 'react-native'
import {payment, usd} from '../api'
import {C, s} from '../theme'

const num = (t: string) => { const n = Number(t.replace(/[^0-9.]/g, '')); return Number.isFinite(n) ? n : 0 }

export function Calculator({price, rate, hoa}: {price: number; rate?: number; hoa?: number}) {
  const [p, setP] = useState(String(Math.round(price)))
  const [down, setDown] = useState('20')
  const [r, setR] = useState(rate ? String(rate) : '6.5')
  const [years, setYears] = useState(30)
  const [tax, setTax] = useState('1.1')
  const [h, setH] = useState(hoa ? String(hoa) : '0')
  const m = payment(num(p), num(r), {down: Math.min(num(down), 100) / 100, years, taxRate: num(tax) / 100, hoa: num(h)})
  const field = (label: string, value: string, set: (v: string) => void, suffix = '') => (
    <View style={st.field}>
      <Text style={s.muted}>{label}</Text>
      <View style={s.row}><TextInput style={[s.input, {flex: 1, paddingVertical: 8}]} value={value} onChangeText={set} keyboardType="decimal-pad" accessibilityLabel={label} />{!!suffix && <Text style={s.muted}>{suffix}</Text>}</View>
    </View>
  )
  const parts: [string, number, string][] = [['Principal and interest', m.principalInterest, C.ink], ['Property tax', m.tax, C.accentDark], ['Insurance', m.insurance, C.accent], ['HOA', m.hoa, C.warn]]
  return (
    <View style={[s.card, {gap: 10}]}>
      <Text style={s.h2}>Monthly payment</Text>
      <Text style={st.total}>{usd(m.total)}<Text style={s.muted}>/mo</Text></Text>
      <View style={st.bar}>{parts.filter(([, v]) => v > 0).map(([l, v, c]) => <View key={l} style={{flex: v, backgroundColor: c}} />)}</View>
      {parts.map(([l, v, c]) => <View key={l} style={s.row}><View style={[st.dot, {backgroundColor: c}]} /><Text style={[s.text, {flex: 1}]}>{l}</Text><Text style={s.text}>{usd(v)}</Text></View>)}
      <View style={st.grid}>
        {field('Home price', p, setP, '$')}
        {field('Down payment', down, setDown, '%')}
        {field('Interest rate', r, setR, '%')}
        {field('Property tax', tax, setTax, '%/yr')}
        {field('HOA', h, setH, '$/mo')}
        <View style={st.field}>
          <Text style={s.muted}>Loan term</Text>
          <View style={s.row}>{[15, 30].map(y => <Pressable key={y} onPress={() => setYears(y)} style={[s.chip, years === y && s.chipOn]}><Text style={years === y ? s.chipTextOn : s.chipText}>{y} yr</Text></Pressable>)}</View>
        </View>
      </View>
      <Text style={s.muted}>Loan {usd(m.loan)}, down {usd(m.down)}. Insurance estimated at 0.35% of the price a year. An estimate, not a quote.</Text>
    </View>
  )
}

const st = StyleSheet.create({
  total: {fontSize: 28, fontWeight: '800', color: C.ink},
  bar: {flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: C.line},
  dot: {width: 10, height: 10, borderRadius: 5},
  grid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  field: {width: '47%', gap: 4},
})
