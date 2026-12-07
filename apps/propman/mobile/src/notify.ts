// Rent reminders as local notifications: one a month per active lease on its due day at 9:00,
// and a "rent is late" notice once a month for a lease five days past due with a balance.
// Rescheduled from the rent roll each time the landlord tabs refresh. No push server needed.
import {Platform} from 'react-native'
import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import {usd} from './api'

export type Lease = {lease_id: string; tenant: string; property: string; unit: string; rent: number; due_day: number; balance: number; status: string}

Notifications.setNotificationHandler({
  handleNotification: async () => ({shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true}),
})

const CHANNEL = 'rent'
const TAG = 'propman-rent'

export async function allowed(ask: boolean) {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync(CHANNEL, {name: 'Rent reminders', importance: Notifications.AndroidImportance.HIGH})
  const now = await Notifications.getPermissionsAsync()
  if (now.granted || !ask) return now.granted
  return (await Notifications.requestPermissionsAsync()).granted
}

/** Replace the scheduled rent reminders with ones for these leases. Returns how many are scheduled. */
export async function scheduleRent(roll: Lease[], ask = false) {
  if (!(await allowed(ask))) return 0
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  await Promise.all(scheduled.filter(n => n.content.data?.tag === TAG).map(n => Notifications.cancelScheduledNotificationAsync(n.identifier)))
  const active = roll.filter(l => l.status === 'active').slice(0, 60)
  for (const l of active) {
    await Notifications.scheduleNotificationAsync({
      content: {title: 'Rent due today', body: `${l.tenant}, ${l.property} · ${l.unit}: ${usd(l.rent)}`, data: {tag: TAG, lease: l.lease_id}},
      trigger: {type: Notifications.SchedulableTriggerInputTypes.MONTHLY, day: Math.min(Math.max(l.due_day || 1, 1), 28), hour: 9, minute: 0, channelId: CHANNEL},
    })
  }
  // Late rent: tell once per month, now.
  const d = new Date(), period = `${d.getFullYear()}-${d.getMonth() + 1}`
  const late = active.filter(l => l.balance > 0 && d.getDate() >= (l.due_day || 1) + 5)
  if (late.length && (await SecureStore.getItemAsync('late-notified')) !== period) {
    await Notifications.scheduleNotificationAsync({
      content: {title: late.length === 1 ? 'Rent is late' : `${late.length} tenants are behind`, body: late.slice(0, 3).map(l => `${l.tenant} owes ${usd(l.balance)}`).join(', '), data: {tag: 'propman-late'}},
      trigger: null,
    })
    await SecureStore.setItemAsync('late-notified', period)
  }
  return active.length
}

export async function clearRent() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  await Promise.all(scheduled.filter(n => n.content.data?.tag === TAG).map(n => Notifications.cancelScheduledNotificationAsync(n.identifier)))
}
