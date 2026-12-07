// The landlord side: summary, rent roll, record a payment, maintenance tickets. Every action is
// a tool on POST /api/v1/tools/<name> with the workspace key (kept in SecureStore) as Bearer.
import {useCallback, useEffect, useRef, useState} from 'react'
import {View, Text, TextInput, Pressable, ScrollView, RefreshControl, ActivityIndicator, Alert, StyleSheet, Linking} from 'react-native'
import * as SecureStore from 'expo-secure-store'
import {tool, createWorkspace, isKey, usd, ORIGIN, ApiError} from '../api'
import {scheduleRent, clearRent, type Lease} from '../notify'
import {C, s} from '../theme'

const KEY = 'propman-workspace-key'
type Tab = 'summary' | 'rent' | 'pay' | 'tickets'
type Ticket = {id: string; property_id: string; unit_id?: string; title: string; detail?: string; priority: string; status: string; vendor?: string; created_at?: string}
type Property = {id: string; name: string}

export function LandlordScreen() {
  const [key, setKey] = useState<string | null>(null)
  useEffect(() => { SecureStore.getItemAsync(KEY).then(k => setKey(k ?? '')) }, [])
  if (key === null) return <ActivityIndicator style={{marginTop: 80}} color={C.ink} />
  if (!key) return <SignIn onKey={async k => { await SecureStore.setItemAsync(KEY, k); setKey(k) }} />
  return <Workspace k={key} onSignOut={async () => { await SecureStore.deleteItemAsync(KEY); await clearRent().catch(() => {}); setKey('') }} />
}

function SignIn({onKey}: {onKey: (k: string) => Promise<void>}) {
  const [k, setK] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState('')
  const open = async () => {
    const v = k.trim()
    if (!isKey(v)) return setError('A workspace key starts with pm_ and is 46 characters.')
    setBusy(true); setError('')
    try { await tool('workspace', {}, v); await onKey(v) } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  const create = async () => {
    if (!name.trim()) return setError('Give the workspace a name: yours or your company\'s.')
    setBusy(true); setError('')
    try { const w = await createWorkspace(name.trim()); setMade(w.key) } catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  if (made) return (
    <ScrollView style={s.screen} contentContainerStyle={{padding: 16, gap: 12}}>
      <Text style={s.h1}>Save your workspace key</Text>
      <Text style={s.text}>This key is the only way into the workspace. There is no password reset, so put it in your password manager now. It is stored on this phone in the secure keychain.</Text>
      <View style={s.card}><Text selectable style={st.key}>{made}</Text></View>
      <Pressable style={s.button} onPress={() => onKey(made)}><Text style={s.buttonText}>I saved it, open the workspace</Text></Pressable>
    </ScrollView>
  )
  return (
    <ScrollView style={s.screen} contentContainerStyle={{padding: 16, gap: 14}} keyboardShouldPersistTaps="handled">
      <Text style={s.h1}>Your rentals, in one place</Text>
      <Text style={s.text}>Properties, units, tenants, leases, rent and repairs, for houses and commercial space. Free, and there is no account to make: a workspace has one key.</Text>
      <View style={[s.card, {gap: 10}]}>
        <Text style={s.h2}>I have a key</Text>
        <TextInput style={s.input} value={k} onChangeText={setK} placeholder="pm_…" autoCapitalize="none" autoCorrect={false} secureTextEntry accessibilityLabel="Workspace key" />
        <Pressable style={s.button} onPress={open} disabled={busy}><Text style={s.buttonText}>Open workspace</Text></Pressable>
      </View>
      <View style={[s.card, {gap: 10}]}>
        <Text style={s.h2}>Start a workspace</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} placeholder="Felton Rentals" maxLength={80} accessibilityLabel="Your name or company" />
        <Pressable style={[s.button, s.quiet]} onPress={create} disabled={busy}><Text style={s.quietText}>Create workspace</Text></Pressable>
      </View>
      {busy && <ActivityIndicator color={C.ink} />}
      {!!error && <Text style={s.error}>{error}</Text>}
      <Text style={s.muted}>The same key works on property.pit.world, in the desktop app, the propman command line tool and for AI agents over MCP.</Text>
    </ScrollView>
  )
}

function Workspace({k, onSignOut}: {k: string; onSignOut: () => void}) {
  const [tab, setTab] = useState<Tab>('summary')
  const [ws, setWs] = useState<{name: string} | null>(null)
  const [summary, setSummary] = useState<any>(null)
  const [roll, setRoll] = useState<Lease[]>([])
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [props, setProps] = useState<Property[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [payFor, setPayFor] = useState<Lease | null>(null)
  const [reminders, setReminders] = useState<number | null>(null)
  const signOut = useRef(onSignOut)
  signOut.current = onSignOut

  const load = useCallback(async () => {
    setBusy(true); setError('')
    try {
      const [w, sm, rr, tk, pp] = await Promise.all([tool('workspace', {}, k), tool('summary', {}, k), tool<Lease[]>('rent_roll', {}, k), tool<Ticket[]>('list_tickets', {}, k), tool<Property[]>('list_properties', {}, k)])
      setWs(w); setSummary(sm); setRoll(rr); setTickets(tk); setProps(pp)
      scheduleRent(rr).then(setReminders, () => {})
    } catch (e: any) {
      if (e instanceof ApiError && e.status === 401) { Alert.alert('Key not accepted', e.message); signOut.current() }
      else setError(e.message)
    } finally { setBusy(false) }
  }, [k])
  useEffect(() => { load() }, [load])

  const tabs: [Tab, string][] = [['summary', 'Summary'], ['rent', 'Rent roll'], ['pay', 'Payment'], ['tickets', 'Repairs']]
  return (
    <View style={s.screen}>
      <View style={st.tabs} accessibilityRole="tablist">
        {tabs.map(([v, l]) => <Pressable key={v} onPress={() => setTab(v)} style={[st.tab, tab === v && st.tabOn]} accessibilityRole="tab" accessibilityState={{selected: tab === v}}><Text style={[st.tabText, tab === v && {color: C.ink, fontWeight: '800'}]}>{l}</Text></Pressable>)}
      </View>
      <ScrollView contentContainerStyle={{padding: 16, gap: 12}} refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />} keyboardShouldPersistTaps="handled">
        {!!error && <Text style={s.error}>{error}</Text>}
        {tab === 'summary' && <Summary ws={ws} sm={summary} reminders={reminders} onSignOut={onSignOut} onReminders={async () => setReminders(await scheduleRent(roll, true))} />}
        {tab === 'rent' && <RentRoll roll={roll} k={k} onPay={l => { setPayFor(l); setTab('pay') }} onChanged={load} />}
        {tab === 'pay' && <Payment roll={roll} k={k} lease={payFor} onLease={setPayFor} onDone={() => { setPayFor(null); load(); setTab('rent') }} />}
        {tab === 'tickets' && <Tickets tickets={tickets} props={props} k={k} onChanged={load} />}
      </ScrollView>
    </View>
  )
}

function Stat({label, value, tone}: {label: string; value: string; tone?: string}) {
  return <View style={[s.card, st.stat]}><Text style={s.muted}>{label}</Text><Text style={[st.statValue, tone ? {color: tone} : null]}>{value}</Text></View>
}

function Summary({ws, sm, reminders, onSignOut, onReminders}: {ws: {name: string} | null; sm: any; reminders: number | null; onSignOut: () => void; onReminders: () => void}) {
  if (!sm) return <ActivityIndicator color={C.ink} style={{marginTop: 30}} />
  return (
    <View style={{gap: 12}}>
      <Text style={s.h1}>{ws?.name ?? 'Workspace'}</Text>
      <View style={st.stats}>
        <Stat label="Monthly rent" value={usd(sm.monthly_rent)} />
        <Stat label="Owed to you" value={usd(sm.owed_to_you)} tone={sm.owed_to_you > 0 ? C.bad : C.good} />
        <Stat label="Collected this month" value={usd(sm.collected_this_month)} />
        <Stat label="Net this year" value={usd(sm.net_this_year)} />
        <Stat label="Occupancy" value={sm.occupancy == null ? '—' : sm.occupancy + '%'} />
        <Stat label="Open repairs" value={`${sm.open_tickets}${sm.urgent_tickets ? ` (${sm.urgent_tickets} urgent)` : ''}`} tone={sm.urgent_tickets ? C.bad : undefined} />
      </View>
      <View style={s.card}>
        <Text style={s.text}>{sm.properties} properties · {sm.units} units · {sm.active_leases} active leases · {sm.vacant} vacant</Text>
        {sm.leases_ending_60_days > 0 && <Text style={[s.text, {color: C.warn, marginTop: 4}]}>{sm.leases_ending_60_days} lease{sm.leases_ending_60_days > 1 ? 's end' : ' ends'} in the next 60 days.</Text>}
      </View>
      <View style={[s.card, {gap: 8}]}>
        <Text style={s.h2}>Rent reminders</Text>
        <Text style={s.text}>{reminders ? `A reminder is set for each of ${reminders} lease${reminders > 1 ? 's' : ''} on its due day at 9:00, and you hear once a month if rent is late.` : 'Get a notification on each lease\'s due day, and when rent is late.'}</Text>
        {!reminders && <Pressable style={s.button} onPress={onReminders}><Text style={s.buttonText}>Turn on rent reminders</Text></Pressable>}
      </View>
      <Pressable onPress={() => Linking.openURL(ORIGIN + '/')}><Text style={[s.text, {color: C.accentDark}]}>Add properties, units and leases on property.pit.world ›</Text></Pressable>
      <Pressable onPress={() => Alert.alert('Sign out?', 'You need the key to get back in.', [{text: 'Cancel', style: 'cancel'}, {text: 'Sign out', style: 'destructive', onPress: onSignOut}])}><Text style={[s.text, {color: C.bad}]}>Sign out on this phone</Text></Pressable>
    </View>
  )
}

function RentRoll({roll, k, onPay, onChanged}: {roll: Lease[]; k: string; onPay: (l: Lease) => void; onChanged: () => void}) {
  const [msg, setMsg] = useState('')
  const post = async () => { try { const r = await tool('post_rent', {}, k); setMsg(r.charged ? `Charged ${r.charged} lease${r.charged > 1 ? 's' : ''} ${usd(r.total)} for ${r.period}.` : r.note); onChanged() } catch (e: any) { setMsg(e.message) } }
  return (
    <View style={{gap: 10}}>
      <View style={s.row}>
        <Text style={[s.h2, {flex: 1, marginBottom: 0}]}>{roll.length} active lease{roll.length === 1 ? '' : 's'}</Text>
        <Pressable style={[s.button, {paddingVertical: 8}]} onPress={post}><Text style={s.buttonText}>Post this month's rent</Text></Pressable>
      </View>
      {!!msg && <Text style={s.muted}>{msg}</Text>}
      {!roll.length && <Text style={s.muted}>No active leases yet. Add properties, units, tenants and leases on property.pit.world or with the propman CLI.</Text>}
      {roll.map(l => (
        <View key={l.lease_id} style={[s.card, {gap: 4}]}>
          <View style={s.row}><Text style={[s.text, {flex: 1, fontWeight: '700'}]}>{l.tenant}</Text><Text style={s.text}>{usd(l.rent)}/mo</Text></View>
          <Text style={s.muted}>{l.property} · {l.unit} · due on day {l.due_day}</Text>
          <View style={s.row}>
            <Text style={[s.text, {flex: 1, color: l.balance > 0 ? C.bad : C.good}]}>{l.balance > 0 ? `Owes ${usd(l.balance)}` : 'Paid up'}</Text>
            <Pressable style={[s.button, s.quiet, {paddingVertical: 6}]} onPress={() => onPay(l)}><Text style={s.quietText}>Record payment</Text></Pressable>
          </View>
        </View>
      ))}
    </View>
  )
}

function Payment({roll, k, lease, onLease, onDone}: {roll: Lease[]; k: string; lease: Lease | null; onLease: (l: Lease) => void; onDone: () => void}) {
  const today = new Date().toISOString().slice(0, 10)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (lease) setAmount(String(lease.balance > 0 ? lease.balance : lease.rent)) }, [lease])
  const save = async () => {
    const n = Number(amount)
    if (!lease) return setError('Choose the lease the money is for.')
    if (!Number.isFinite(n) || n <= 0) return setError('Enter the amount received.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError('Date as YYYY-MM-DD.')
    setBusy(true); setError('')
    try { await tool('record_payment', {lease_id: lease.lease_id, amount: n, date, ...(memo.trim() ? {memo: memo.trim()} : {})}, k); Alert.alert('Payment recorded', `${usd(n)} from ${lease.tenant}.`); setMemo(''); onDone() }
    catch (e: any) { setError(e.message) } finally { setBusy(false) }
  }
  return (
    <View style={{gap: 10}}>
      <Text style={s.h2}>Record a payment</Text>
      <Text style={s.muted}>Lease</Text>
      {roll.length ? roll.map(l => (
        <Pressable key={l.lease_id} onPress={() => onLease(l)} style={[s.card, st.pick, lease?.lease_id === l.lease_id && {borderColor: C.ink, borderWidth: 2}]} accessibilityRole="radio" accessibilityState={{checked: lease?.lease_id === l.lease_id}}>
          <Text style={[s.text, {flex: 1}]}>{l.tenant} · {l.unit}</Text><Text style={s.muted}>{l.balance > 0 ? 'owes ' + usd(l.balance) : 'paid up'}</Text>
        </Pressable>
      )) : <Text style={s.muted}>No active leases.</Text>}
      <Text style={s.muted}>Amount</Text>
      <TextInput style={s.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="3200" accessibilityLabel="Amount" />
      <Text style={s.muted}>Date received</Text>
      <TextInput style={s.input} value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" autoCorrect={false} accessibilityLabel="Date received" />
      <Text style={s.muted}>Note</Text>
      <TextInput style={s.input} value={memo} onChangeText={setMemo} placeholder='e.g. "check 1042"' maxLength={200} accessibilityLabel="Note" />
      {!!error && <Text style={s.error}>{error}</Text>}
      <Pressable style={s.button} onPress={save} disabled={busy}><Text style={s.buttonText}>{busy ? 'Saving…' : 'Record payment'}</Text></Pressable>
    </View>
  )
}

function Tickets({tickets, props, k, onChanged}: {tickets: Ticket[]; props: Property[]; k: string; onChanged: () => void}) {
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [prop, setProp] = useState<string>('')
  const [priority, setPriority] = useState('normal')
  const [error, setError] = useState('')
  const [showDone, setShowDone] = useState(false)
  const name = (id: string) => props.find(p => p.id === id)?.name ?? ''
  const add = async () => {
    if (!title.trim()) return setError('Say what is wrong, in a line.')
    if (!prop) return setError('Choose the property.')
    setError('')
    try { await tool('add_ticket', {property_id: prop, title: title.trim(), priority}, k); setTitle(''); setAdding(false); onChanged() } catch (e: any) { setError(e.message) }
  }
  const move = async (t: Ticket, status: string) => { try { await tool('update_ticket', {id: t.id, status}, k); onChanged() } catch (e: any) { Alert.alert('Could not update', e.message) } }
  const shown = tickets.filter(t => showDone || t.status !== 'done').sort((a, b) => (a.priority === 'urgent' ? 0 : 1) - (b.priority === 'urgent' ? 0 : 1))
  return (
    <View style={{gap: 10}}>
      <View style={s.row}>
        <Text style={[s.h2, {flex: 1, marginBottom: 0}]}>{tickets.filter(t => t.status !== 'done').length} open</Text>
        <Pressable style={[s.button, {paddingVertical: 8}]} onPress={() => { setAdding(a => !a); setProp(p => p || props[0]?.id || '') }}><Text style={s.buttonText}>{adding ? 'Cancel' : 'New ticket'}</Text></Pressable>
      </View>
      {adding && (
        <View style={[s.card, {gap: 8}]}>
          <TextInput style={s.input} value={title} onChangeText={setTitle} placeholder="What is wrong, e.g. no hot water" maxLength={160} accessibilityLabel="What is wrong" />
          <Text style={s.muted}>Property</Text>
          <View style={[s.row, {flexWrap: 'wrap'}]}>{props.map(p => <Pressable key={p.id} onPress={() => setProp(p.id)} style={[s.chip, prop === p.id && s.chipOn]}><Text style={prop === p.id ? s.chipTextOn : s.chipText}>{p.name}</Text></Pressable>)}</View>
          {!props.length && <Text style={s.muted}>Add a property first, on the web or with the CLI.</Text>}
          <Text style={s.muted}>Priority</Text>
          <View style={s.row}>{['low', 'normal', 'urgent'].map(p => <Pressable key={p} onPress={() => setPriority(p)} style={[s.chip, priority === p && s.chipOn]}><Text style={priority === p ? s.chipTextOn : s.chipText}>{p}</Text></Pressable>)}</View>
          {!!error && <Text style={s.error}>{error}</Text>}
          <Pressable style={s.button} onPress={add}><Text style={s.buttonText}>Add ticket</Text></Pressable>
        </View>
      )}
      {shown.map(t => (
        <View key={t.id} style={[s.card, {gap: 4}, t.priority === 'urgent' && t.status !== 'done' && {borderColor: C.bad, borderWidth: 1.5}]}>
          <View style={s.row}><Text style={[s.text, {flex: 1, fontWeight: '700'}]}>{t.title}</Text><Text style={[s.muted, t.priority === 'urgent' && {color: C.bad, fontWeight: '700'}]}>{t.priority}</Text></View>
          <Text style={s.muted}>{name(t.property_id)} · {t.status.replace('_', ' ')}{t.vendor ? ' · ' + t.vendor : ''}</Text>
          {t.status !== 'done' && <View style={s.row}>
            {t.status === 'open' && <Pressable style={[s.button, s.quiet, {paddingVertical: 6}]} onPress={() => move(t, 'in_progress')}><Text style={s.quietText}>Start</Text></Pressable>}
            <Pressable style={[s.button, {paddingVertical: 6}]} onPress={() => move(t, 'done')}><Text style={s.buttonText}>Mark done</Text></Pressable>
          </View>}
        </View>
      ))}
      {!shown.length && <Text style={s.muted}>Nothing open. Tenants' repair requests you log appear here.</Text>}
      <Pressable onPress={() => setShowDone(v => !v)}><Text style={[s.text, {color: C.accentDark}]}>{showDone ? 'Hide finished tickets' : 'Show finished tickets'}</Text></Pressable>
    </View>
  )
}

const st = StyleSheet.create({
  key: {fontFamily: 'monospace', fontSize: 15, color: C.ink},
  tabs: {flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line, backgroundColor: C.card},
  tab: {flex: 1, alignItems: 'center', paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: 'transparent'},
  tabOn: {borderBottomColor: C.accent},
  tabText: {color: C.muted, fontWeight: '600', fontSize: 14},
  stats: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  stat: {width: '48%', gap: 2},
  statValue: {fontSize: 20, fontWeight: '800', color: C.ink},
  pick: {flexDirection: 'row', alignItems: 'center', paddingVertical: 10},
})
