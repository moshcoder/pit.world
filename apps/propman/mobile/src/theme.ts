import {StyleSheet} from 'react-native'

export const C = {
  ink: '#16302b', bg: '#f4f6f3', card: '#ffffff', line: '#dfe5e1', muted: '#5d6f69', accent: '#49c5a4', accentDark: '#2f9c80',
  sale: '#c2410c', rent: '#1d4ed8', sold: '#57534e', bad: '#b91c1c', good: '#15803d', warn: '#b45309',
}

export const s = StyleSheet.create({
  screen: {flex: 1, backgroundColor: C.bg},
  h1: {fontSize: 22, fontWeight: '700', color: C.ink},
  h2: {fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 6},
  text: {fontSize: 15, color: C.ink},
  muted: {fontSize: 13, color: C.muted},
  card: {backgroundColor: C.card, borderRadius: 12, padding: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: C.line},
  input: {backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink},
  button: {backgroundColor: C.ink, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center'},
  buttonText: {color: '#fff', fontWeight: '700', fontSize: 15},
  quiet: {backgroundColor: 'transparent', borderWidth: 1, borderColor: C.ink},
  quietText: {color: C.ink, fontWeight: '600', fontSize: 15},
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  chip: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.card},
  chipOn: {backgroundColor: C.ink, borderColor: C.ink},
  chipText: {color: C.ink, fontSize: 14},
  chipTextOn: {color: '#fff', fontSize: 14, fontWeight: '600'},
  error: {color: C.bad, fontSize: 14},
})
